import { createHash } from "node:crypto";
import { join } from "node:path";
import { z } from "zod";
import { usageDay } from "./daily-budget.js";
import { atomicJson, readJson, redactCredentials, SerialQueue } from "./util.js";

// OpenMaus createBrief: one card per day, update in place, signature dedup and return-after-away.
// Fixed source/license: third_party/OpenMausBot/DAILY-BRIEF-SOURCES.json.
export type BriefRow = {
  key: string;
  kind: "needs_you" | "completed" | "work_item" | "meeting" | "mail";
  title: string;
  detail: string;
  taskId?: string;
  at?: number;
};

type BriefCard = {
  day: string;
  updatedAt: number;
  rows: BriefRow[];
  unavailable: string[];
};

type BriefState = {
  settings: { enabled: boolean; timeZone: string; morning: string };
  lastActiveAt?: number;
  recapAfter?: number;
  seenOn?: string;
  dismissed: string[];
  card?: BriefCard;
  notified?: string;
};

const configuration = z.object({
  enabled: z.boolean(),
  timeZone: z.string().min(1).max(128).refine(zone => {
    try {
      usageDay(new Date(), zone);
      return true;
    } catch {
      return false;
    }
  }),
  morning: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
}).strict();

export class DailyBrief {
  private readonly changes = new SerialQueue();
  private readonly path: string;

  constructor(
    dataDir: string,
    private collect: (project: string, after: number) => Promise<{ rows: BriefRow[]; unavailable: string[] }>,
    private notify: (key: string, message: string, project: string) => Promise<void>,
  ) {
    this.path = join(dataDir, "daily-briefs.json");
  }

  private async load() {
    try {
      return await readJson<Record<string, BriefState>>(this.path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
      throw error;
    }
  }

  async settings(project: string, input?: unknown) {
    return this.changes.run(async () => {
      const saved = await this.load();
      const state = saved[project] ??= {
        settings: {
          enabled: false,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          morning: "08:00",
        },
        dismissed: [],
      };

      if (input !== undefined) {
        state.settings = configuration.parse(input);
        await atomicJson(this.path, saved);
      }
      return state.settings;
    });
  }

  async refresh(project: string, presence = false) {
    return this.changes.run(async () => {
      const saved = await this.load();
      const state = saved[project];
      if (!state) return { enabled: false, card: null, returned: false };

      const now = Date.now();
      const day = usageDay(new Date(now), state.settings.timeZone);
      const returned = presence && now - (state.lastActiveAt ?? 0) >= 3 * 3600_000;
      if (!state.settings.enabled) {
        return { enabled: false, card: null, returned: false, settings: state.settings };
      }
      if (!presence && state.card?.day === day && now - state.card.updatedAt < 60_000) {
        return {
          enabled: true,
          settings: state.settings,
          card: state.card,
          returned: false,
          unread: state.seenOn !== day,
        };
      }

      if (state.card?.day !== day || returned) {
        state.recapAfter = Math.max(state.lastActiveAt ?? now - 16 * 3600_000, now - 16 * 3600_000);
      }
      const result = await this.collect(project, state.recapAfter ?? now - 16 * 3600_000);
      if (state.card?.day !== day) state.dismissed = [];

      const rows = result.rows
        .filter(row => !state.dismissed.includes(row.key))
        .slice(0, 60)
        .map(row => ({
          ...row,
          title: redactCredentials(row.title),
          detail: redactCredentials(row.detail),
        }));
      state.card = { day, updatedAt: now, rows, unavailable: result.unavailable };

      const clock = new Intl.DateTimeFormat("en-GB", {
        timeZone: state.settings.timeZone,
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).format(new Date(now));
      if (clock >= state.settings.morning && rows.length && state.notified !== day) {
        const key = "brief:" + createHash("sha256").update(project + day).digest("hex");
        await this.notify(key, `今日简报：${rows.length} 项原任务、会议或待处理内容。打开工作台收件箱查看。`, project);
        state.notified = day;
      }

      const unread = state.seenOn !== day;
      if (presence) {
        state.lastActiveAt = now;
        state.seenOn = day;
      }
      await atomicJson(this.path, saved);
      return { enabled: true, settings: state.settings, card: state.card, returned, unread };
    });
  }

  async dismiss(project: string, key: string) {
    return this.changes.run(async () => {
      const saved = await this.load();
      const state = saved[project];
      if (!state?.card?.rows.some(row => row.key === key)) {
        throw new Error("The original briefing item changed. Refresh first.");
      }

      state.dismissed = [...new Set([...state.dismissed, key])].slice(-200);
      state.card.rows = state.card.rows.filter(row => row.key !== key);
      await atomicJson(this.path, saved);
      return { dismissed: true };
    });
  }

  async tick() {
    const saved = await this.load();
    for (const [project, state] of Object.entries(saved)) {
      if (state.settings.enabled) await this.refresh(project);
    }
  }
}
