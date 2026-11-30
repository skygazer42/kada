// Adapted from OpenMausBot@3aec210054cdbafec0701100796335f0de1a5b8e package-import.ts member/room/dependency mapping (Apache-2.0).
// Approval transport stays native Kada; original source/license: third_party/OpenMausBot/SHARE-SOURCES.json.
import { z } from 'zod';
import type { PackageDefinition } from './package-format.js';
import { ShareError } from './folder-disk.js';
import type { TemplateInstallPlan } from '../../template-install.js';

const key = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/);
const keys = (maximum: number) => z.array(key).max(maximum).default([]);
export const templateSelectionSchema = z.object({
  agents: keys(32), skills: keys(32), playbooks: keys(32), rooms: keys(30), routines: keys(50), connections: keys(50), presets: keys(32),
}).strict();
export type TemplateSelection = z.output<typeof templateSelectionSchema>;

/** Preserve source member/Skill/playbook references rather than silently importing incomplete teams. */
export function resolveTemplateSelection(pkg: PackageDefinition, input: unknown): TemplateSelection {
  const parsed = templateSelectionSchema.safeParse(input);
  if (!parsed.success) throw new ShareError('Select source template components by their original keys.');
  const selected = parsed.data, agents = new Map(pkg.agents.map(row => [row.key, row])),
    rooms = new Map((pkg.rooms ?? []).map(row => [row.key, row])), routines = new Map((pkg.routines ?? []).map(row => [row.key, row])),
    presets = new Map((pkg.presets ?? []).map(row => [row.key, row]));
  const available = { agents: new Set(agents.keys()), rooms: new Set(rooms.keys()), routines: new Set(routines.keys()), presets: new Set(presets.keys()),
    skills: new Set(pkg.skills?.entries.map(row => row.name) ?? []), playbooks: new Set((pkg.playbooks ?? []).map(row => row.key)),
    connections: new Set((pkg.connections ?? []).map(row => row.key)) };
  for (const kind of Object.keys(selected) as (keyof TemplateSelection)[]) {
    if (new Set(selected[kind]).size !== selected[kind].length || selected[kind].some(key => !available[kind].has(key))) throw new ShareError('Choose each original ' + kind + ' component once.');
  }
  const chosen = { agents: new Set(selected.agents), rooms: new Set(selected.rooms), routines: new Set(selected.routines),
    presets: new Set(selected.presets), skills: new Set(selected.skills), playbooks: new Set(selected.playbooks), connections: new Set(selected.connections) };
  for (const key of chosen.routines) { const routine = routines.get(key)!; chosen.agents.add(routine.agent); if (routine.room) chosen.rooms.add(routine.room); }
  for (const key of chosen.rooms) {
    const room = rooms.get(key)!;
    if (room.members.length < 2 || room.members.length > 8) throw new ShareError('This source team exceeds the native two-to-eight member range.');
    room.members.forEach(key => chosen.agents.add(key));
  }
  for (const key of chosen.agents) {
    const agent = agents.get(key)!;
    agent.skills?.forEach(name => chosen.skills.add(name)); agent.playbooks?.forEach(key => chosen.playbooks.add(key));
    agent.connections?.forEach(key => chosen.connections.add(key));
  }
  for (const key of chosen.presets) {
    const preset = presets.get(key)!;
    preset.skills?.forEach(name => chosen.skills.add(name)); preset.playbooks?.forEach(key => chosen.playbooks.add(key));
  }
  const resolved = templateSelectionSchema.safeParse(Object.fromEntries((Object.keys(selected) as (keyof TemplateSelection)[]).map(kind => [kind, [...chosen[kind]].sort()])));
  if (!resolved.success) throw new ShareError('The source dependencies exceed one native installation; split the source selection.');
  if (!Object.values(resolved.data).some(rows => rows.length)) throw new ShareError('Select at least one source component.');
  return resolved.data;
}

export function templatePlanSelection(plan: TemplateInstallPlan): TemplateSelection {
  return { agents: plan.agents.map(row => row.key).sort(), skills: plan.skills.map(row => row.name).sort(),
    playbooks: (plan.playbooks ?? []).map(row => row.key).sort(), rooms: (plan.rooms ?? []).map(row => row.key).sort(),
    routines: (plan.routines ?? []).map(row => row.key).sort(), connections: (plan.connections ?? []).map(row => row.key).sort(),
    presets: (plan.presets ?? []).map(row => row.key).sort() };
}
