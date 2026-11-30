// Extracted from OpenMausBot@3aec210054cdbafec0701100796335f0de1a5b8e server/org-library-releases.ts (Apache-2.0).
// Original source/license: third_party/OpenMausBot/SHARE-SOURCES.json.
import { partHash, type PartPair } from './package-parts.js';

/** Whether a part should take the new release's value: the publisher changed it and the person did not. */
export function takesRelease(stamp: PartPair | undefined, released: unknown, now: unknown): stamp is PartPair {
  return Boolean(stamp) && partHash(released) !== stamp!.r && partHash(now) === stamp!.w;
}
