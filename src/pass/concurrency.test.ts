import { assert, assertEquals } from "@std/assert";
import { mapWithConcurrency } from "./concurrency.ts";

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
};

Deno.test("mapWithConcurrency: runs up to `limit` workers in parallel (not serial)", async () => {
  let active = 0;
  let peak = 0;
  const gate = deferred();
  let started = 0;

  const run = mapWithConcurrency([1, 2, 3, 4], 2, async () => {
    active++;
    peak = Math.max(peak, active);
    started++;
    if (started === 2) gate.resolve();
    await gate.promise;
    active--;
  });

  await gate.promise;
  assertEquals(peak, 2);
  await run;
});

Deno.test("mapWithConcurrency: processes every item exactly once", async () => {
  const seen: number[] = [];
  await mapWithConcurrency([1, 2, 3, 4, 5], 3, (n) => {
    seen.push(n);
    return Promise.resolve();
  });
  assertEquals(seen.sort((a, b) => a - b), [1, 2, 3, 4, 5]);
});

Deno.test("mapWithConcurrency: a pre-aborted signal dispatches no work", async () => {
  const ac = new AbortController();
  ac.abort();
  let calls = 0;
  await mapWithConcurrency([1, 2, 3], 2, () => {
    calls++;
    return Promise.resolve();
  }, ac.signal);
  assertEquals(calls, 0);
});

Deno.test("mapWithConcurrency: abort mid-run stops dispatching further items", async () => {
  const ac = new AbortController();
  let calls = 0;
  await mapWithConcurrency([1, 2, 3, 4, 5, 6], 1, (n) => {
    calls++;
    if (n === 2) ac.abort();
    return Promise.resolve();
  }, ac.signal);
  assert(calls < 6);
});
