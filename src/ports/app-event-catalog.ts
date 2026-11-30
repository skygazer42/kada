// Extracted from OpenMausBot@3aec210054cdbafec0701100796335f0de1a5b8e server/app-event-catalog.ts (Apache-2.0).
// Kada changes: export the pure descriptor and infer its return type; no donor bot/connection registry.
// Original source/license: third_party/OpenMausBot/SUBSCRIPTION-SOURCES.json.
import type { BrokerTriggerType } from './app-trigger-broker.js';

const DESCRIPTION_MAX = 200;
export function eventType(type: BrokerTriggerType) {
  const properties = (type.config.properties ?? {}) as Record<string, { type?: unknown; description?: unknown; default?: unknown }>;
  const required = new Set(Array.isArray(type.config.required) ? type.config.required : []);
  const payload = (type.payload.properties ?? {}) as Record<string, { type?: unknown }>;
  return {
    event: type.slug,
    name: type.name,
    description: type.description.replace(/\s+/g, ' ').trim().slice(0, DESCRIPTION_MAX),
    delivery: type.type === 'poll' ? 'poll' : 'instant',
    configFields: Object.entries(properties).map(([name, field]) => ({
      name,
      type: typeof field.type === 'string' ? field.type : 'string',
      required: required.has(name) && field.default === undefined,
      ...(typeof field.description === 'string' ? { description: field.description.replace(/\s+/g, ' ').slice(0, 160) } : {}),
      ...(field.default !== undefined ? { default: field.default } : {}),
    })),
    filterFields: Object.entries(payload).filter(([, field]) => field.type === 'string' || field.type === 'array').map(([name]) => name).slice(0, 20),
  };
}
