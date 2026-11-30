// Ported from OpenMausBot@3aec210054cdbafec0701100796335f0de1a5b8e (Apache-2.0).
// Original source and changes: third_party/OpenMausBot/SUBSCRIPTION-SOURCES.json.
import type { BrokerTriggerType } from "./app-trigger-broker.js";
export function triggerConfig(type: BrokerTriggerType, config: Record<string, unknown>): Record<string, unknown> {
  const properties = (type.config.properties ?? {}) as Record<string, { default?: unknown }>;
  const known = Object.keys(properties);
  const unknown = Object.keys(config).filter((key) => known.length > 0 && !known.includes(key));
  if (unknown.length) throw new Error(`${type.name} has no setting ${unknown.join(", ")}. Its settings are: ${known.join(", ") || "none"}.`);
  const next: Record<string, unknown> = { ...config };
  const required = Array.isArray(type.config.required) ? type.config.required.filter((key): key is string => typeof key === "string") : [];
  const missing = required.filter((key) => next[key] === undefined && properties[key]?.default === undefined);
  if (missing.length) throw new Error(`${type.name} needs ${missing.join(", ")} in its settings (event_config).`);
  return next;
}

