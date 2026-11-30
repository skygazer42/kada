// Copyright 2026 Milind Soni and OpenMausBot contributors. SPDX-License-Identifier: Apache-2.0
// Extracted from OpenMausBot@3aec210054cd server/webhooks.ts:227-259.
// Kada changes: export cleaner, local error, strict indexed-path typing; matcher behavior preserved.
// Attribution and license: ../third_party/OpenMausBot/NOTICE and LICENSE.

export const PAYLOAD_FILTER_MAX_FIELDS = 10;

export function cleanPayloadFilter(filter: Record<string, string> | null | undefined): Record<string, string> | undefined {
  if (!filter) return undefined;
  const entries = Object.entries(filter)
    .map(([field, value]) => [field.trim().slice(0, 200), String(value).trim().slice(0, 200)] as const)
    .filter(([field, value]) => field && value);
  if (entries.length > PAYLOAD_FILTER_MAX_FIELDS) throw new Error(`A payload filter takes at most ${PAYLOAD_FILTER_MAX_FIELDS} fields`);
  return entries.length ? Object.fromEntries(entries) : undefined;
}

/** Every value at a dotted path; a list along the way is searched item by item unless the step is its index. */
function valuesAt(node: unknown, path: readonly string[]): unknown[] {
  if (!path.length) return Array.isArray(node) ? node : [node];
  const step = path[0]!, rest = path.slice(1);
  if (Array.isArray(node)) {
    return /^\d+$/.test(step) ? valuesAt(node[Number(step)], rest) : node.flatMap((item) => valuesAt(item, path));
  }
  if (node && typeof node === "object" && Object.prototype.hasOwnProperty.call(node, step)) {
    return valuesAt((node as Record<string, unknown>)[step], rest);
  }
  return [];
}

/** The first filter field the payload does not match, or null when every field matches (or there is no filter). */
export function unmatchedPayloadField(filter: Record<string, string> | undefined, payload: unknown): string | null {
  for (const [field, expected] of Object.entries(filter ?? {})) {
    const want = expected.trim().toLowerCase();
    const found = valuesAt(payload, field.split(".")).some((value) =>
      (typeof value === "string" || typeof value === "number" || typeof value === "boolean" || value === null)
        && String(value).trim().toLowerCase() === want);
    if (!found) return field;
  }
  return null;
}
