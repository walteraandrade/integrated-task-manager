import { assertEquals } from "@std/assert";
import { createJob } from "./tracker.ts";

const deferred = () => {
  let resolve!: () => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

Deno.test("job: idle until triggered", () => {
  const job = createJob();
  assertEquals(job.status().state, "idle");
});

Deno.test("job: trigger marks running and reports started", () => {
  const job = createJob();
  const gate = deferred();
  const { started, status } = job.trigger(() => gate.promise);
  assertEquals(started, true);
  assertEquals(status.state, "running");
  assertEquals(job.status().state, "running");
  gate.resolve();
});

Deno.test("job: single-flight — a second trigger while running does not double-run", async () => {
  const job = createJob();
  const gate = deferred();
  let runs = 0;
  const work = () => {
    runs++;
    return gate.promise;
  };

  const first = job.trigger(work);
  const second = job.trigger(work);

  assertEquals(first.started, true);
  assertEquals(second.started, false);
  assertEquals(second.status.state, "running");
  assertEquals(runs, 1);

  gate.resolve();
  await gate.promise;
  await new Promise((r) => setTimeout(r, 0));
  assertEquals(job.status().state, "idle");
});

Deno.test("job: completion returns to idle with finishedAt set", async () => {
  const job = createJob();
  const gate = deferred();
  job.trigger(() => gate.promise);
  gate.resolve();
  await gate.promise;
  await new Promise((r) => setTimeout(r, 0));
  const status = job.status();
  assertEquals(status.state, "idle");
  assertEquals(status.lastError, null);
  assertEquals(typeof status.finishedAt, "string");
});

Deno.test("job: failure is caught and recorded as error, never rethrown", async () => {
  const job = createJob();
  const { started } = job.trigger(() => Promise.reject(new Error("boom")));
  assertEquals(started, true);
  await new Promise((r) => setTimeout(r, 0));
  const status = job.status();
  assertEquals(status.state, "error");
  assertEquals(status.lastError, "boom");
});

Deno.test("job: a finished job can be re-triggered", async () => {
  const job = createJob();
  job.trigger(() => Promise.resolve());
  await new Promise((r) => setTimeout(r, 0));
  assertEquals(job.status().state, "idle");

  const gate = deferred();
  const { started } = job.trigger(() => gate.promise);
  assertEquals(started, true);
  assertEquals(job.status().state, "running");
  gate.resolve();
});
