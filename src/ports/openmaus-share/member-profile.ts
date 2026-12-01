// Extracted from OpenMausBot@3aec210054cdbafec0701100796335f0de1a5b8e server/package-import.ts (Apache-2.0).
// Source and changes: third_party/OpenMausBot/SHARE-SOURCES.json.
import type {PackageAgent} from "./package-format.js";
export function memberFromAgent(agent: PackageAgent) {
  return {
    key: agent.key,
    name: agent.name,
    title: agent.title ?? "",
    description: agent.description ?? "",
    ...(agent.soul !== undefined ? { soul: agent.soul } : {}),
    appearance: {
      color: agent.appearance.color,
      ...(agent.appearance.mascotExpression ? { mascotExpression: agent.appearance.mascotExpression } : {}),
      ...(agent.appearance.mascotBody ? { mascotBody: agent.appearance.mascotBody } : {}),
      ...(agent.appearance.avatar?{avatar:structuredClone(agent.appearance.avatar)}:{}),
    },
  };
}

