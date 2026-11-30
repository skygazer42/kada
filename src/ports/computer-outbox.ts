// Adapted from Codync@9dae3e2bec9b91a4a42f85a943eb3983f95d0503 host/crates/network/src/node/outbox.rs (Apache-2.0).
// Original source/license: third_party/Codync/OUTBOX-SOURCES.json. Existing Kada maintenance/Pi owns execution.
export const COMPUTER_LETTER_KEEP_MS = 24 * 60 * 60_000;
export const COMPUTER_LETTER_RETRY_MS = 30_000;
export const COMPUTER_LETTER_MAX_WAITING = 200;

/** Like the original per-computer flush: a waiting head keeps later envelopes behind it. */
export function computerOutboxHeads<T extends { computerId: string; delivery?: { enabled: boolean; acknowledged: boolean } }>(jobs: readonly T[]): T[] {
  const heads = new Map<string, T>();
  for (const job of jobs) if (job.delivery?.enabled && !job.delivery.acknowledged && !heads.has(job.computerId)) heads.set(job.computerId, job);
  return [...heads.values()];
}
