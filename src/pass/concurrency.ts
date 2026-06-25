// S16: bounded-concurrency map. Runs at most `limit` `worker` invocations in
// flight at once, draining a shared cursor — a fixed pool, not one promise per
// item. An aborted signal stops dispatching new work; in-flight workers are
// expected to observe the same signal and reject promptly (the `claude -p`
// adapter SIGTERMs its subprocess on abort).
export const mapWithConcurrency = async <T>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<void>,
  signal?: AbortSignal,
): Promise<void> => {
  const cap = Math.max(1, Math.floor(limit));
  let cursor = 0;
  const pull = async (): Promise<void> => {
    while (cursor < items.length) {
      if (signal?.aborted) return;
      const item = items[cursor++];
      await worker(item);
    }
  };
  const workers = Array.from({ length: Math.min(cap, items.length) }, () => pull());
  await Promise.all(workers);
};
