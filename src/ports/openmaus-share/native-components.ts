// Adapted from OpenMausBot@3aec210054cdbafec0701100796335f0de1a5b8e server/package-import.ts, presets.ts and routes/bots-create.ts (Apache-2.0).
// Original source and license: third_party/OpenMausBot/SHARE-SOURCES.json.
import type { PackageConnection, PackagePlaybook, PackagePreset, PackageRoutineSchedule } from './package-format.js';
import { normalizeRoutineSchedule, type RoutineSchedule } from '../../routine-schedule.js';
import type { TemplateMcpDefinition } from '../../mcp-tools.js';

// OpenMaus server/presets.ts and routes/bots-create.ts: only the portable persona reaches a new assistant.
export function presetPersona(preset: PackagePreset) {
  return { name: preset.bot.name ?? preset.name, description: preset.bot.description ?? preset.description ?? '', soul: preset.bot.soul,
    skills: preset.skills ?? [], playbooks: preset.playbooks ?? [],appearance:preset.bot.appearance??null };
}

// Original package-import.ts connection branch registers a disabled slot, without credential values.
export function nativeTemplateConnection(connection: PackageConnection, id: string, headers: Record<string, string>): TemplateMcpDefinition {
  const refs = new Map(Object.entries(headers).map(([name, ref]) => [name.toLowerCase(), ref]));
  if (refs.size !== Object.keys(headers).length || refs.size !== connection.mcp.valueNames.length || connection.mcp.valueNames.some(name => !refs.has(name.toLowerCase()))) {
    throw new Error('Map each original connection header exactly once to an environment variable name, without adding headers.');
  }
  return { id, transport: connection.mcp.transport, url: connection.mcp.url,
    ...(refs.size ? { headers: Object.fromEntries(connection.mcp.valueNames.map(name => [name, refs.get(name.toLowerCase())!])) } : {}),
  };
}

/** Keep source playbooks as native Pi Skills, including instructions larger than SKILL.md permits. */
export function playbookSkillFiles(playbook: PackagePlaybook, name: string): Record<string, string> {
  const parts: string[] = [];
  let part = '', bytes = 0;
  for (const character of playbook.instructions) {
    const size = Buffer.byteLength(character);
    if (bytes + size > 30_000) { parts.push(part); part = ''; bytes = 0; }
    part += character; bytes += size;
  }
  if (part) parts.push(part);
  const files = Object.fromEntries(parts.map((text, index) => ['instructions-' + (index + 1) + '.md', text]));
  return { ...files,
    'TRIGGERS.md': playbook.triggers.map(trigger => '- ' + trigger).join('\n') + '\n',
    'SKILL.md': '---\nname: ' + JSON.stringify(name) + '\ndescription: ' + JSON.stringify(playbook.summary) + '\n---\n\n# ' + playbook.name +
      '\n\nRead TRIGGERS.md for the original applicability rules, then read all instruction files in order before following this playbook.\n\n' +
      Object.keys(files).map(file => '- ' + file).join('\n') + '\n',
  };
}

/** The source daily/interval shapes omit a zone; the owner supplies it instead of inheriting the host zone. */
export function nativeRoutineSchedule(schedule: PackageRoutineSchedule, timeZone?: string): RoutineSchedule {
  if (schedule.type === 'cron') return normalizeRoutineSchedule({ kind: 'cron', expression: schedule.expression, timeZone: schedule.timeZone });
  if (schedule.type === 'once') return normalizeRoutineSchedule({ kind: 'once', at: new Date(schedule.at).toISOString() });
  if (!timeZone) throw new Error('Select an explicit IANA time zone for this imported daily or interval routine.');
  if (schedule.type === 'daily') {
    const [hour, minute] = schedule.time.split(':');
    return normalizeRoutineSchedule({ kind: 'cron', expression: minute + ' ' + hour + ' * * ' + [...schedule.weekdays].sort().join(','), timeZone });
  }
  return normalizeRoutineSchedule({ kind: 'interval', anchorAt: new Date(schedule.anchorAt).toISOString(), everyMinutes: schedule.everyMinutes, timeZone,
    ...(schedule.endsAt === undefined ? {} : { endsAt: new Date(schedule.endsAt).toISOString() }),
    ...(schedule.weekdays ? { weekdays: schedule.weekdays } : {}), ...(schedule.window ? { window: schedule.window } : {}),
  });
}
