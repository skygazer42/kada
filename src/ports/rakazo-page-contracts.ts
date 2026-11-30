// Extracted from Rakazo e64d73292179 packages/contracts/src/artifacts/pages.ts, Apache-2.0.
// Only these runtime source-size definitions are needed by the original validator.
// Original license and attribution: third_party/Rakazo/NOTICE and LICENSE.
export const PAGE_SOURCE_MAX_BYTES = 256 * 1024;

export function pageSourceBytes(source: string): number {
  return new TextEncoder().encode(source).byteLength;
}
