import { createHash } from "node:crypto";
import { join } from "node:path";
import { z } from "zod";
import type { Api, AssistantMessage, Model, Models, Usage } from "@earendil-works/pi-ai";
import { AssistantMessageEventStream } from "@earendil-works/pi-ai";
import { lazyStream } from "@earendil-works/pi-ai/api/lazy";
import { defineDoc } from "@earendil-works/pi-durable";
import { atomicJson, readJson, SerialQueue } from "./util.js";

// Amuse usageDay/nextLocalMidnight and daily admission policy, using original Pi usage as authority.
// Fixed source/license: third_party/Amuse/DAILY-BUDGET-SOURCES.json.
export function usageDay(now: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  return ["year", "month", "day"]
    .map(name => parts.find(part => part.type === name)!.value)
    .join("-");
}

export function nextLocalMidnight(now: Date, timeZone: string) {
  const day = usageDay(now, timeZone);
  let low = now.getTime();
  let high = low + 36 * 3600_000;

  while (high - low > 1) {
    const middle = Math.floor((high + low) / 2);
    if (usageDay(new Date(middle), timeZone) === day) low = middle;
    else high = middle;
  }

  return new Date(high);
}

const settings = z.object({
  limitUsd: z.number().finite().positive().nullable(),
  timeZone: z.string().max(128).refine(value => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: value });
      return true;
    } catch {
      return false;
    }
  }),
}).strict();

export type DatedModelUsage = {
  provider: string;
  model: string;
  timestamp: number;
  responseId?: string;
  usage?: Usage;
};

export const DailyUsageDoc = defineDoc<{
  requests: Record<string, {
    at: number;
    provider: string;
    model: string;
    cost: number;
    tokens: number;
  }>;
}>({
  scope: "session",
  kind: "local.dated_pi_usage",
  version: 1,
  initial: () => ({ requests: {} }),
  checkpointWhen: () => true,
});

export class DailyBudgetError extends Error {
  readonly status = 429;

  constructor(readonly resetsAt: string) {
    super(`Daily assistant budget reached. New model work is paused until ${resetsAt}. Original tasks and reminders remain.`);
  }
}

export class DailyBudget {
  private readonly path: string;
  private readonly meterPath: string;
  private readonly changes = new SerialQueue();
  private readonly meterChanges = new SerialQueue();
  private exhaustedUntil?: string;

  constructor(
    dataDir: string,
    private totals: (day: string, zone: string) => Promise<{ cost: number; tokens: number; unknownPrice: boolean }>,
    private notify: (day: string, message: string) => Promise<void>,
  ) {
    this.path = join(dataDir, "daily-budget.json");
    this.meterPath = join(dataDir, "daily-model-usage.json");
  }

  blockedUntil() {
    return this.exhaustedUntil && Date.parse(this.exhaustedUntil) > Date.now()
      ? this.exhaustedUntil
      : undefined;
  }

  async configuration() {
    try {
      const saved = await readJson<{ settings: z.output<typeof settings>; notified?: string }>(this.path);
      return { ...saved, settings: settings.parse(saved.settings) };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return {
          settings: { limitUsd: null, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone },
          notified: undefined,
        };
      }
      throw error;
    }
  }

  async save(input: unknown) {
    const value = settings.parse(input);
    return this.changes.run(async () => {
      const previous = await this.configuration();
      await atomicJson(this.path, { ...previous, settings: value });
      const state = await this.state();
      this.exhaustedUntil = state.blocked ? state.resetsAt : undefined;
      return state;
    });
  }

  private async meter() {
    try {
      return await readJson<{
        rows: Record<string, {
          day: string;
          zone: string;
          cost: number;
          tokens: number;
          unknownPrice: boolean;
          seen: string[];
        }>;
      }>(this.meterPath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return { rows: {} };
      throw error;
    }
  }

  async record(message: AssistantMessage, knownPrice: boolean) {
    if (!message.usage) return;

    await this.meterChanges.run(async () => {
      const config = (await this.configuration()).settings;
      const day = usageDay(new Date(message.timestamp), config.timeZone);
      const id = JSON.stringify([day, config.timeZone]);
      const saved = await this.meter();
      const row = saved.rows[id] ??= {
        day,
        zone: config.timeZone,
        cost: 0,
        tokens: 0,
        unknownPrice: false,
        seen: [],
      };
      const fingerprint = createHash("sha256")
        .update(JSON.stringify([
          message.provider,
          message.model,
          message.timestamp,
          message.responseId ?? null,
          message.usage,
        ]))
        .digest("hex");

      if (row.seen.includes(fingerprint)) return;
      row.cost += message.usage.cost.total;
      row.tokens += message.usage.totalTokens;
      row.unknownPrice ||= !knownPrice;
      row.seen.push(fingerprint);
      await atomicJson(this.meterPath, saved);
    });
  }

  async state() {
    const { settings: value } = await this.configuration();
    const now = new Date();
    const day = usageDay(now, value.timeZone);
    const saved = await this.meter();
    const meter = saved.rows[JSON.stringify([day, value.timeZone])] ?? {
      cost: 0,
      tokens: 0,
      unknownPrice: false,
    };
    const extra = await this.totals(day, value.timeZone);
    const used = meter.cost + extra.cost;
    const unknown = meter.unknownPrice || extra.unknownPrice;

    return {
      ...value,
      day,
      usedUsd: used,
      tokens: meter.tokens + extra.tokens,
      priceKnown: !unknown,
      remainingUsd: value.limitUsd === null ? null : Math.max(0, value.limitUsd - used),
      resetsAt: nextLocalMidnight(now, value.timeZone).toISOString(),
      blocked: value.limitUsd !== null && used >= value.limitUsd,
      notice: "Estimated Pi usage; concurrent in-flight requests and unpriced models are not an invoice or hard provider billing cap.",
    };
  }

  async require() {
    const { settings: value } = await this.configuration();
    if (value.limitUsd === null) {
      this.exhaustedUntil = undefined;
      return;
    }

    const state = await this.state();
    if (!state.blocked) {
      this.exhaustedUntil = undefined;
      return;
    }

    this.exhaustedUntil = state.resetsAt;
    await this.changes.run(async () => {
      const config = await this.configuration();
      if (config.notified === state.day) return;
      await this.notify(state.day, `Daily assistant budget reached; new model work is paused until ${state.resetsAt}`);
      await atomicJson(this.path, { ...config, notified: state.day });
    });
    throw new DailyBudgetError(state.resetsAt);
  }
}

/** One admission adapter around Pi; transcript usage remains the only accounting authority. */
export function dailyBudgetModels(
  models: Models,
  budget: DailyBudget,
  known: (model: Pick<Model<Api>, "provider" | "id">) => boolean,
): Models {
  return new Proxy(models, {
    get(target, property) {
      const value = Reflect.get(target, property, target);
      if (typeof value !== "function") return value;

      if (["stream", "streamSimple", "streamDeferred", "fetchDeferred"].includes(String(property))) {
        return (model: Model<Api>, ...args: unknown[]) => {
          const output = new AssistantMessageEventStream();
          void (async () => {
            let source: AssistantMessageEventStream | undefined;
            try {
              await budget.require();
              source = value.call(target, model, ...args) as AssistantMessageEventStream;
              for await (const event of source) {
                if (event.type === "done") await budget.record(event.message, known(model));
                output.push(event);
              }
              output.end(await source.result());
            } catch (error) {
              if (source) {
                try {
                  output.end(await source.result());
                  return;
                } catch {
                  // The stream failed before it could return a result.
                }
              }

              const fallback = lazyStream(model, async () => {
                throw error;
              });
              for await (const event of fallback) output.push(event);
              output.end(await fallback.result());
            }
          })();
          return output;
        };
      }

      if (["complete", "completeSimple", "generateImages", "classify"].includes(String(property))) {
        return async (...args: unknown[]) => {
          await budget.require();
          const result = await value.apply(target, args);
          if (
            result && typeof result === "object" &&
            "usage" in result && "provider" in result && "model" in result
          ) {
            await budget.record(
              result as AssistantMessage,
              known({ provider: result.provider, id: result.model }),
            );
          }
          return result;
        };
      }

      return value.bind(target);
    },
  });
}
