// Extracted from OpenMausBot@3aec210054cdbafec0701100796335f0de1a5b8e shared/logins.ts (Apache-2.0).
// Exact source and changes: third_party/OpenMausBot/LOGIN-SOURCES.json.
export const LOGIN_FIELD_MAX = 512;
function isLoopbackHost(host: string): boolean {
  return host === "localhost" || host.endsWith(".localhost") || host === "127.0.0.1" || host === "[::1]";
}

/** A host as pages report it: lower case, without the root's trailing dot. */
export function plainHost(host: string): string {
  return host.toLowerCase().replace(/\.$/u, "");
}

export function loginPageCheck(pageUrl: string): { ok: true; pageHost: string } | { ok: false; pageHost: string | null; reason: "address" | "insecure" } {
  let url: URL;
  try { url = new URL(pageUrl); } catch { return { ok: false, pageHost: null, reason: "address" }; }
  if (url.protocol !== "https:" && url.protocol !== "http:") return { ok: false, pageHost: null, reason: "address" };
  const pageHost = plainHost(url.hostname);
  if (url.protocol === "http:" && !isLoopbackHost(pageHost)) return { ok: false, pageHost, reason: "insecure" };
  return { ok: true, pageHost };
}

