import { z } from 'zod';
import { appearanceSchema } from './ports/openmaus-share/package-format.js';
import { releaseLook } from './ports/openmaus-share/package-parts.js';

// Original OpenMaus package look/64-KiB avatar contract; native assistant revisions own writes.
// Fixed sources and changes: third_party/OpenMausBot/APPEARANCE-SOURCES.json.
export const assistantAppearanceSchema=appearanceSchema.extend({avatar:appearanceSchema.shape.avatar.unwrap().strict().optional()}).strict();
export type AssistantAppearance=z.output<typeof assistantAppearanceSchema>;
export const assistantAppearanceValue=(value:AssistantAppearance|null|undefined)=>value?releaseLook(value):null;
export function assistantAppearance(value:unknown):AssistantAppearance|null{
  if(value===null)return null;
  const parsed=assistantAppearanceSchema.safeParse(value);
  if(!parsed.success)throw new Error('Choose an original appearance color and a PNG, JPEG or WebP avatar up to 64 KiB with circle, rounded or square crop.');
  return parsed.data;
}
