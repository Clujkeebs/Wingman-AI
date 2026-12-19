// Sign in to remote MCP servers with OAuth instead of pasting keys. The brain registers itself with the
// server (dynamic client registration), sends the owner to the server's sign-in page once, and keeps the
// tokens in its database, refreshing them before they expire. Tokens are never logged or sent to the app.
import { randomBytes } from "node:crypto";
import { auth, type OAuthClientProvider } from "@modelcontextprotocol/sdk/client/auth.js";
import type { OAuthClientInformationMixed, OAuthClientMetadata, OAuthTokens } from "@modelcontextprotocol/sdk/shared/auth.js";
import { DB, kvGet, kvSet } from "./db.js";

interface Saved { url: string; client?: OAuthClientInformationMixed; tokens?: OAuthTokens; expiresAt?: number; verifier?: string; state?: string }

const key = (name: string) => `oauth:${name}`;
const load = (db: DB, name: string): Saved | undefined => { try { return JSON.parse(kvGet(db, key(name)) ?? ""); } catch { return undefined; } };
const store = (db: DB, name: string, s: Saved) => kvSet(db, key(name), JSON.stringify(s));

class Provider implements OAuthClientProvider {
  authUrl?: URL;
  constructor(private db: DB, private name: string, private url: string, private redirect: string) {}
  private get s(): Saved { return load(this.db, this.name) ?? { url: this.url }; }
  private set(p: Partial<Saved>) { store(this.db, this.name, { ...this.s, url: this.url, ...p }); }
  get redirectUrl() { return this.redirect; }
  get clientMetadata(): OAuthClientMetadata {
    return { client_name: "Wingman", redirect_uris: [this.redirect], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" };
  }
  state() { const st = randomBytes(24).toString("base64url"); this.set({ state: st }); return st; }
  clientInformation() { return this.s.client; }
  saveClientInformation(client: OAuthClientInformationMixed) { this.set({ client }); }
  tokens() { return this.s.tokens; }
  saveTokens(tokens: OAuthTokens) { this.set({ tokens, expiresAt: tokens.expires_in ? Date.now() + tokens.expires_in * 1000 : undefined }); }
  redirectToAuthorization(u: URL) { this.authUrl = u; }
  saveCodeVerifier(verifier: string) { this.set({ verifier }); }
  codeVerifier() { const v = this.s.verifier; if (!v) throw new Error("sign-in expired: start again"); return v; }
  invalidateCredentials(scope: "all" | "client" | "tokens" | "verifier" | "discovery") {
    if (scope === "all") this.set({ client: undefined, tokens: undefined, verifier: undefined });
    else if (scope === "client") this.set({ client: undefined });
    else if (scope === "tokens") this.set({ tokens: undefined, expiresAt: undefined });
    else if (scope === "verifier") this.set({ verifier: undefined });
  }
}

/** Begin sign-in. Returns the page the owner opens, or null when the server already let us in. */
export async function startSignIn(db: DB, name: string, url: string, redirect: string): Promise<string | null> {
  const prev = load(db, name);
  store(db, name, { url, client: prev?.url === url ? prev.client : undefined });
  const p = new Provider(db, name, url, redirect);
  const r = await auth(p, { serverUrl: url });
  return r === "REDIRECT" ? String(p.authUrl) : null;
}

/** Finish sign-in from the callback. The state names which server it was for. */
export async function finishSignIn(db: DB, state: string, code: string, redirect: string): Promise<string> {
  const row = db.prepare("select k, v from kv where k like 'oauth:%'").all() as { k: string; v: string }[];
  const hit = row.find(r => { try { return JSON.parse(r.v).state === state; } catch { return false; } });
  if (!state || !hit) throw new Error("This sign-in link expired. Start it again from Wingman.");
  const name = hit.k.slice(6), s = JSON.parse(hit.v) as Saved;
  const p = new Provider(db, name, s.url, redirect);
  const r = await auth(p, { serverUrl: s.url, authorizationCode: code });
  if (r !== "AUTHORIZED") throw new Error("The server did not finish the sign-in.");
  store(db, name, { ...load(db, name)!, state: undefined, verifier: undefined });
  return name;
}

/** The current access token for a signed-in server, if any. */
export function accessToken(db: DB, name: string): string | undefined { return load(db, name)?.tokens?.access_token; }
export function signedIn(db: DB): string[] {
  return (db.prepare("select k, v from kv where k like 'oauth:%'").all() as { k: string; v: string }[])
    .filter(r => { try { return !!JSON.parse(r.v).tokens?.access_token; } catch { return false; } }).map(r => r.k.slice(6));
}
export function signOut(db: DB, name: string) { db.prepare("delete from kv where k=?").run(key(name)); }

/** Refresh every token that expires within ten minutes. Returns the names that changed. */
export async function refreshDue(db: DB, redirect: string): Promise<string[]> {
  const out: string[] = [];
  for (const name of signedIn(db)) {
    const s = load(db, name)!;
    if (!s.tokens?.refresh_token || !s.expiresAt || s.expiresAt - Date.now() > 10 * 60_000) continue;
    try { if (await auth(new Provider(db, name, s.url, redirect), { serverUrl: s.url }) === "AUTHORIZED") out.push(name); } catch { /* next tick tries again */ }
  }
  return out;
}
