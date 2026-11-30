// Extracted from Rakazo@e64d73292179c16b29e4282b4ce6255e6e05d8be (Apache-2.0).
// Original: third_party/Rakazo/SAVED-PAGE-SOURCES.json.
import * as z from "zod";
export const PageVersionNumber = z.number().int().positive();
export const PageSection = z.string().trim().min(1).max(200);
export const PageSectionOccurrence = z.number().int().min(0).max(79);
export type PageSectionAnchor = { section: string; sectionOccurrence?: number };
export const PageCommentBody = z.string().trim().min(1).max(4000);
