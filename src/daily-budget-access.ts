import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { DailyBudget } from "./daily-budget.js";
import { createLocalBrowserSessions } from "./local-browser-sessions.js";
import { kadaWebTheme } from "./web-theme.js";

/** Owner-only account-wide budget; project workbench tickets never inherit this permission. */
export function createDailyBudgetAccess(
  budget: DailyBudget,
  origin: string,
  readBody: (req: IncomingMessage) => Promise<Record<string, unknown>>,
) {
  const sessions = createLocalBrowserSessions();
  const host = new URL(origin).host;
  const link = () => ({ url: origin + "/daily-budget#" + sessions.ticket("owner") });

  async function handle(req: IncomingMessage, res: ServerResponse, url: URL) {
    if (url.pathname !== "/daily-budget" && !url.pathname.startsWith("/daily-budget/")) return false;

    const send = (status: number, data: unknown) => {
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(JSON.stringify(data));
      return true;
    };

    if (req.headers.host !== host || req.headers.origin && req.headers.origin !== origin) {
      return send(403, { error: "Use the original owner budget page." });
    }
    if (req.method === "GET" && url.pathname === "/daily-budget") {
      const nonce = randomBytes(18).toString("base64url");
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'`,
      });
      res.end(`<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>每日总预算 · Kada</title>
    <style>
      ${kadaWebTheme}
      main { max-width: 640px; margin: auto; padding: 20px; }
      label, input { display: block; margin: 12px 0; }
      pre { white-space: pre-wrap; }
    </style>
  </head>
  <body class="kada-controls">
    <main>
      <h1>每日总预算</h1>
      <p>所有助手与例行任务共享本机 Pi 使用量。已有每任务预算仍生效。此处为估算，不能限制供应商最终账单或已在途费用。</p>
      <pre id="state"></pre>
      <form id="form">
        <label>每日 USD 上限（空白表示关闭）<input id="limit" type="number" min="0.000001" step="any"></label>
        <label>IANA 时区<input id="zone" required></label>
        <button>保存本机总预算</button>
      </form>
      <p id="status" role="status"></p>
    </main>
    <script nonce="${nonce}">
      const el = id => document.getElementById(id);
      let token = sessionStorage.getItem("kada-daily-budget");
      const ticket = location.hash.slice(1);
      history.replaceState(null, "", location.pathname);

      async function api(path, input) {
        const response = await fetch("/daily-budget/" + path, {
          method: input ? "POST" : "GET",
          headers: {
            ...(token ? { Authorization: "Bearer " + token } : {}),
            ...(input ? { "Content-Type": "application/json" } : {}),
          },
          ...(input ? { body: JSON.stringify(input) } : {}),
        });
        const value = await response.json();
        if (!response.ok) throw new Error(value.error || "预算操作失败");
        return value;
      }

      async function load() {
        const state = await api("state");
        el("state").textContent = JSON.stringify(state, null, 2);
        el("limit").value = state.limitUsd ?? "";
        el("zone").value = state.timeZone;
      }

      el("form").onsubmit = async event => {
        event.preventDefault();
        try {
          await api("save", {
            limitUsd: el("limit").value ? Number(el("limit").value) : null,
            timeZone: el("zone").value,
          });
          await load();
          el("status").textContent = "已保存；原任务仍保留。";
        } catch (error) {
          el("status").textContent = error.message;
        }
      };

      (async () => {
        if (ticket) {
          token = (await api("session", { ticket })).token;
          sessionStorage.setItem("kada-daily-budget", token);
        }
        await load();
      })().catch(error => el("status").textContent = error.message);
    </script>
  </body>
</html>`);
      return true;
    }
    if (req.method === "POST" && url.pathname === "/daily-budget/session") {
      const token = sessions.exchange((await readBody(req)).ticket);
      return token ? send(200, { token }) : send(401, { error: "Reopen the owner budget page." });
    }
    if (sessions.scope(req.headers.authorization) !== "owner") {
      return send(401, { error: "Reopen the owner budget page." });
    }
    if (req.method === "GET" && url.pathname === "/daily-budget/state") {
      return send(200, await budget.state());
    }
    if (req.method === "POST" && url.pathname === "/daily-budget/save") {
      return send(200, await budget.save(await readBody(req)));
    }
    return send(405, { error: "This original budget action is unavailable." });
  }

  return { link, handle };
}
