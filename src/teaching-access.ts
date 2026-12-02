import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Teaching } from "./teaching.js";
import { createLocalBrowserSessions } from "./local-browser-sessions.js";
import { Workspace } from "./workspace.js";
import { teachingPage } from "./teaching-page.js";

export function createTeachingAccess(
  teaching: Teaching,
  origin: string,
  readBody: (req: IncomingMessage) => Promise<Record<string, unknown>>,
) {
  const sessions = createLocalBrowserSessions();
  const host = new URL(origin).host;
  const link = async (project: string) => ({
    url: origin + "/teaching#" + sessions.ticket((await Workspace.open(project, { create: false })).root),
  });

  async function handle(req: IncomingMessage, res: ServerResponse, url: URL) {
    if (url.pathname !== "/teaching" && !url.pathname.startsWith("/teaching/")) return false;

    const send = (status: number, value: unknown) => {
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(JSON.stringify(value));
      return true;
    };

    if (req.headers.host !== host || req.headers.origin && req.headers.origin !== origin) {
      return send(403, { error: "Use the original owner teaching page." });
    }
    if (req.method === "GET" && url.pathname === "/teaching") {
      const nonce = randomBytes(18).toString("base64url");
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src data:; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'`,
      });
      res.end(teachingPage(nonce));
      return true;
    }
    if (req.method === "POST" && url.pathname === "/teaching/session") {
      const token = sessions.exchange((await readBody(req)).ticket);
      return token ? send(200, { token }) : send(401, { error: "Reopen the original teaching page." });
    }

    const project = sessions.scope(req.headers.authorization);
    if (!project) return send(401, { error: "Reopen the original teaching page." });
    if ((await Workspace.open(project, { create: false })).root !== project) {
      return send(409, { error: "The original teaching project changed." });
    }
    if (req.method === "GET" && url.pathname === "/teaching/state") {
      return send(200, await teaching.state(project));
    }
    if (req.method === "POST" && url.pathname === "/teaching/start") {
      return send(200, await teaching.start(project, await readBody(req)));
    }

    const match = /^\/teaching\/(teach-[a-f0-9-]{36})\/(frame|input|stop|save)$/.exec(url.pathname);
    if (!match || req.method !== "POST") {
      return send(405, { error: "Use the original finite teaching action." });
    }

    const input = await readBody(req);
    switch (match[2]) {
      case "frame":
        if (Object.keys(input).length) throw new Error("Read only the original frame.");
        return send(200, await teaching.frame(project, match[1]!));
      case "input":
        return send(200, await teaching.input(project, match[1]!, input));
      case "stop":
        if (Object.keys(input).length) throw new Error("Stop only the original recording.");
        return send(200, await teaching.stop(project, match[1]!));
      default:
        return send(200, await teaching.save(project, match[1]!, input));
    }
  }

  return { link, handle };
}
