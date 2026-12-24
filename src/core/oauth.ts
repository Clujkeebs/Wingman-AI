// Sign in to remote MCP servers with OAuth instead of pasting keys. The brain registers itself with the
// server (dynamic client registration), sends the owner to the server's sign-in page once, and keeps the
// tokens in its database, refreshing them before they expire. Tokens are never logged or sent to the app.
import { randomBytes } from "node:crypto";
import { auth, type OAuthClientProvider } from "@modelcontextprotocol/sdk/client/auth.js";
import type { OAuthClientInformationMixed, OAuthClientMetadata, OAuthTokens } from "@modelcontextprotocol/sdk/shared/auth.js";
import { DB, kvGet, kvSet } from "./db.js";

interface Saved { url: string; client?: OAuthClientInformationMixed; tokens?: OAuthTokens; expiresAt?: number; verifier?: string }
/** A sign-in that has not finished. Kept apart so abandoning one never touches a working connection. */
interface Pending extends Saved { name: string; at: number; app: boolean; next?: string }
const PENDING = "oauth-pending:", PENDING_MS = 15 * 60_000;

const key = (name: string) => `oauth:${name}`;
const load = (db: DB, name: string): Saved | undefined => { try { return JSON.parse(kvGet(db, key(name)) ?? ""); } catch { return undefined; } };
const store = (db: DB, name: string, s: Saved) => kvSet(db, key(name), JSON.stringify(s));

const clientMetadata = (redirect: string): OAuthClientMetadata => ({ client_name: "Wingman", redirect_uris: [redirect], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" });
/** What the brain publishes about itself at this address, for servers that look an app up instead of registering it. */
export const CLIENT_PATH = "/oauth/client.json";
export const clientDocument = (publicUrl: string) => ({ client_id: publicUrl + CLIENT_PATH, client_uri: publicUrl, ...clientMetadata(`${publicUrl}/oauth/callback`) });

class Provider implements OAuthClientProvider {
  authUrl?: URL;
  /** Set for the servers that know an app by the address of its description instead of registering it (CIMD). */
  clientMetadataUrl?: string;
  constructor(private redirect: string, private s: Saved, private save: (s: Saved) => void, private st = "") {}
  private set(p: Partial<Saved>) { this.s = { ...this.s, ...p }; this.save(this.s); }
  get redirectUrl() { return this.redirect; }
  get clientMetadata(): OAuthClientMetadata { return clientMetadata(this.redirect); }
  state() { return this.st; }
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

/** Begin sign-in. Returns the page the owner opens, or null when the server already let us in.
 *  `app` sends the owner back to the iPad app afterwards instead of the web page; `next` is what to link right after. */
export async function startSignIn(db: DB, name: string, url: string, redirect: string, app = false, next?: string): Promise<string | null> {
  for (const r of db.prepare("select k, v from kv where k like 'oauth-pending:%'").all() as { k: string; v: string }[])
    if (Date.now() - (JSON.parse(r.v).at ?? 0) > PENDING_MS) db.prepare("delete from kv where k=?").run(r.k);
  const state = randomBytes(24).toString("base64url"), go = async (described: boolean) => {
    // A new registration each time: servers expire old ones, and the return address may have changed.
    const p = new Provider(redirect, { url }, s => kvSet(db, PENDING + state, JSON.stringify({ ...s, name, app, next, at: Date.now() } satisfies Pending)), state);
    if (described) p.clientMetadataUrl = redirect.replace(/\/oauth\/callback$/, CLIENT_PATH);
    if (await auth(p, { serverUrl: url }) === "REDIRECT") return String(p.authUrl);
    commit(db, state);
    return null;
  };
  // Registering is what most servers do today. The ones that don't look us up instead, which the newer standard asks for.
  try { return await go(false); } catch (e) { if (!/^https:/.test(redirect)) throw e; try { return await go(true); } catch { throw e; } }
}

function pending(db: DB, state: string): Pending | undefined {
  if (!state) return undefined;
  try { const p = JSON.parse(kvGet(db, PENDING + state) ?? "") as Pending; return Date.now() - p.at < PENDING_MS ? p : undefined; } catch { return undefined; }
}
/** Did this sign-in start in the app? Lets a cancelled one return there too. */
export const startedInApp = (db: DB, state: string) => !!pending(db, state)?.app;

function commit(db: DB, state: string): Pending {
  const p = pending(db, state)!;
  store(db, p.name, { url: p.url, client: p.client, tokens: p.tokens, expiresAt: p.expiresAt });
  db.prepare("delete from kv where k=?").run(PENDING + state);
  return p;
}

/** Finish sign-in from the callback. The state names which server it was for, and works once. */
export async function finishSignIn(db: DB, state: string, code: string, redirect: string): Promise<{ name: string; url: string; app: boolean; next?: string }> {
  const s = pending(db, state);
  if (!s || !code) throw new Error("This sign-in link expired. Start it again from Wingman.");
  const p = new Provider(redirect, s, n => kvSet(db, PENDING + state, JSON.stringify({ ...s, ...n })));
  if (await auth(p, { serverUrl: s.url, authorizationCode: code }) !== "AUTHORIZED") throw new Error("The server did not finish the sign-in.");
  const { name, url, app, next } = commit(db, state);
  return { name, url, app, next };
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
    try { if (await auth(new Provider(redirect, s, n => store(db, name, n)), { serverUrl: s.url }) === "AUTHORIZED") out.push(name); } catch { /* next tick tries again */ }
  }
  return out;
}
