import { createHash } from "node:crypto";
import { join, relative } from "node:path";
import { z } from "zod";
import { atomicJson, readJson, SerialQueue } from "./util.js";
import { Workspace } from "./workspace.js";
import { windowsHumanInputSchema, type WindowsHumanInput } from "./ports/windows-human-frame.js";
import {
  buildPlaybookFromRecording,
  sanitizeTeachRecordingEvent,
  type SkillPlaybook,
  type TeachRecordingEvent,
} from "./ports/rakazo-teaching/teach-playbook.js";

// Rakazo teaching recording -> draft -> explicit Skill save, on original Kada computer holds and Skills.
// Fixed source/license: third_party/Rakazo/TEACHING-SOURCES.json.
type Recording = {
  id: string;
  project: string;
  profile: string | null;
  driver: string;
  name: string;
  goal: string;
  status: "recording" | "draft" | "saved";
  expiresAt: number;
  events: TeachRecordingEvent[];
  operations: Record<string, {
    state: "unknown" | "recorded";
    event: TeachRecordingEvent;
    fingerprint: string;
  }>;
  releasePending?: true;
  playbook?: SkillPlaybook;
  savedPath?: string;
  savedVersion?: string;
};

type Bridge = {
  take: (profile: string | null, driver: string, id: string) => Promise<unknown>;
  release: (profile: string | null, driver: string, id: string) => Promise<unknown>;
  frame: (profile: string | null, driver: string, id: string) => Promise<{
    id: string;
    mimeType: string;
    data: string;
    width: number;
    height: number;
  }>;
  input: (profile: string | null, driver: string, id: string, frameId: string, input: unknown) => Promise<unknown>;
  profiles: (project: string) => { profile: string | null; driver: string; title: string }[];
  save: (project: string, path: string) => Promise<{ name: string; version: string }>;
};

const startSchema = z.object({
  name: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(64),
  goal: z.string().trim().min(1).max(300),
  profile: z.string().nullable(),
  driver: z.string().regex(/^[a-f0-9]{64}$/),
  requestId: z.string().uuid(),
}).strict();

const inputSchema = z.object({
  requestId: z.string().uuid(),
  frameId: z.string().regex(/^[a-f0-9]{64}$/),
  input: windowsHumanInputSchema,
  sensitive: z.boolean(),
}).strict();

export class Teaching {
  private readonly path: string;
  private readonly changes = new SerialQueue();

  constructor(dataDir: string, private bridge: Bridge) {
    this.path = join(dataDir, "teaching", "drafts.json");
  }

  private async load() {
    try {
      return await readJson<Record<string, Recording>>(this.path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
      throw error;
    }
  }

  private original(values: Record<string, Recording>, project: string, id: string) {
    const row = values[id];
    if (!row || row.project !== project) throw new Error("Original teaching recording not found in this project.");
    return row;
  }

  private public(row: Recording) {
    const { operations: _operations, ...value } = row;
    return value;
  }

  async tick() {
    return this.changes.run(async () => {
      const values = await this.load();
      for (const row of Object.values(values)) {
        if (row.status === "recording" && row.expiresAt <= Date.now()) {
          row.status = "draft";
          row.playbook = buildPlaybookFromRecording(row.goal, row.events);
          row.releasePending = true;
          await atomicJson(this.path, values);
        }
        if (row.releasePending) {
          await this.bridge.release(row.profile, row.driver, row.id);
          delete row.releasePending;
          await atomicJson(this.path, values);
        }
      }
    });
  }

  async close() {
    const values = await this.load();
    for (const row of Object.values(values)) {
      if (row.status === "recording") await this.stop(row.project, row.id);
    }
  }

  async state(project: string) {
    await this.tick();
    const values = await this.load();
    return {
      profiles: this.bridge.profiles(project),
      items: Object.values(values)
        .filter(row => row.project === project)
        .map(row => this.public(row)),
    };
  }

  async start(project: string, raw: unknown) {
    const value = startSchema.parse(raw);
    return this.changes.run(async () => {
      const values = await this.load();
      const id = "teach-" + value.requestId;
      const prior = values[id];
      if (prior) {
        if (
          prior.project !== project || prior.name !== value.name || prior.goal !== value.goal ||
          prior.profile !== value.profile || prior.driver !== value.driver
        ) {
          throw new Error("This original teaching request already has different fields.");
        }
        return this.public(prior);
      }
      if (Object.values(values).some(row =>
        row.status === "recording" && row.expiresAt > Date.now() && row.profile === value.profile
      )) {
        throw new Error("Stop the original recording on this computer before starting another.");
      }
      if (!this.bridge.profiles(project).some(row => row.profile === value.profile && row.driver === value.driver)) {
        throw new Error("Choose an existing original human-input desktop profile.");
      }

      const row: Recording = {
        id,
        project,
        profile: value.profile,
        driver: value.driver,
        name: value.name,
        goal: value.goal,
        status: "recording",
        expiresAt: Date.now() + 10 * 60_000,
        events: [],
        operations: {},
      };
      values[id] = row;
      await atomicJson(this.path, values);
      try {
        await this.bridge.take(row.profile, row.driver, id);
      } catch {
        row.status = "draft";
        row.playbook = buildPlaybookFromRecording(row.goal, []);
        await atomicJson(this.path, values);
        throw new Error("The original desktop did not confirm human control. The draft was retained; no recording input was sent.");
      }
      return this.public(row);
    });
  }

  async frame(project: string, id: string) {
    const row = this.original(await this.load(), project, id);
    if (row.status !== "recording" || Date.now() >= row.expiresAt) {
      throw new Error("Stop or recover the expired original teaching draft.");
    }
    return this.bridge.frame(row.profile, row.driver, row.id);
  }

  private event(input: WindowsHumanInput, sensitive: boolean): TeachRecordingEvent {
    const at = new Date().toISOString();
    if (input.kind === "type") {
      return sanitizeTeachRecordingEvent({ at, kind: "clipboard", text: input.text, sensitive });
    }
    if (input.kind === "shortcut") {
      return sanitizeTeachRecordingEvent({ at, kind: "key", key: input.keys, sensitive });
    }
    if (input.kind === "scroll") {
      return { at, kind: "scroll", type: input.direction, text: String(input.amount), x: input.x, y: input.y };
    }
    return {
      at,
      kind: "pointer",
      type: "click",
      button: input.kind === "click" ? input.button : "left",
      x: input.x,
      y: input.y,
      summary: input.kind === "drag" ? `Drag to (${input.toX}, ${input.toY})` : undefined,
    };
  }

  async input(project: string, id: string, raw: unknown) {
    const value = inputSchema.parse(raw);
    return this.changes.run(async () => {
      const values = await this.load();
      const row = this.original(values, project, id);
      const prior = row.operations[value.requestId];
      const fingerprint = createHash("sha256")
        .update(JSON.stringify(
          [id, value.frameId, this.event(value.input, value.sensitive), value.sensitive],
          (key, value) => key === "at" ? undefined : value,
        ))
        .digest("hex");

      if (prior) {
        if (prior.fingerprint !== fingerprint) {
          throw new Error("This original teaching input request already has different fields.");
        }
        return {
          recorded: prior.state === "recorded",
          unknown: prior.state === "unknown",
          requestId: value.requestId,
        };
      }
      if (row.status !== "recording" || Date.now() >= row.expiresAt || row.events.length >= 500) {
        throw new Error("The original teaching recording ended or reached its event limit.");
      }

      const event = this.event(value.input, value.sensitive);
      row.operations[value.requestId] = { state: "unknown", event, fingerprint };
      await atomicJson(this.path, values);
      await this.bridge.input(row.profile, row.driver, row.id, value.frameId, value.input);

      if (value.input.kind === "drag") {
        row.events.push(
          { at: event.at, kind: "pointer", type: "down", button: "left", x: value.input.x, y: value.input.y },
          { at: event.at, kind: "pointer", type: "move", button: "left", x: value.input.toX, y: value.input.toY },
          { at: event.at, kind: "pointer", type: "up", button: "left", x: value.input.toX, y: value.input.toY },
        );
      } else {
        row.events.push(event);
      }

      row.operations[value.requestId].state = "recorded";
      await atomicJson(this.path, values);
      return { recorded: true, requestId: value.requestId };
    });
  }

  async stop(project: string, id: string) {
    return this.changes.run(async () => {
      const values = await this.load();
      const row = this.original(values, project, id);
      if (row.status === "recording") {
        row.status = "draft";
        row.playbook = buildPlaybookFromRecording(row.goal, row.events);
        row.releasePending = true;
        await atomicJson(this.path, values);
      }
      if (row.releasePending) {
        await this.bridge.release(row.profile, row.driver, row.id);
        delete row.releasePending;
        await atomicJson(this.path, values);
      }
      return this.public(row);
    });
  }

  async save(project: string, id: string, raw: unknown) {
    const value = z.object({ requestId: z.string().uuid(), confirmed: z.literal(true) }).strict().parse(raw);
    return this.changes.run(async () => {
      const values = await this.load();
      const row = this.original(values, project, id);
      if (row.status === "saved") return this.public(row);
      if (row.status !== "draft" || !row.playbook) {
        throw new Error("Stop and review the original teaching draft before saving it.");
      }

      const workspace = await Workspace.open(project, { create: false });
      const path = ".kada/taught-skills/" + row.id;
      const body = `---
name: ${row.name}
description: ${JSON.stringify(row.playbook.whenToUse)}
---

# ${row.name}

This Skill is a human-reviewed demonstration, not evidence of a verified run. Coordinates are fractions of the recorded viewport; observe and map to the current display before acting. Never replay hidden inputs.

## Steps
${row.playbook.steps.map((step, index) => `${index + 1}. ${step}`).join("\n")}

## Check
${row.playbook.howToCheck}

## Return
${row.playbook.whatToReturn}

## Approval boundaries
${row.playbook.approvalBoundaries}

## Failure handling
${row.playbook.failureHandling}
`;
      const target = path + "/SKILL.md";
      let prior: string | undefined;
      try {
        prior = await workspace.read(target);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
      if (prior !== undefined && prior !== body) {
        throw new Error("The original draft Skill file changed; it was not overwritten.");
      }
      if (prior === undefined) await workspace.write(target, body);

      const saved = await this.bridge.save(project, path);
      row.status = "saved";
      row.savedPath = relative(project, await workspace.path(path));
      row.savedVersion = saved.version;
      await atomicJson(this.path, values);
      return { ...this.public(row), requestId: value.requestId };
    });
  }
}
