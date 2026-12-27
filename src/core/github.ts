// Connect GitHub with a code instead of a key. GitHub's hosted MCP server has no self-service client
// registration, so the brain runs GitHub's own CLI (already in the image) and shows its one-time code;
// the owner types it on github.com. The CLI keeps the sign-in on the private volume. The token never
// leaves the brain and is never logged.
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);
export const GITHUB_CODE_PAGE = "https://github.com/login/device";

export class GitHubSignIn {
  private child?: ChildProcess;
  private code = "";
  private cached = "";
  error = "";
  constructor(private bin = process.env.GH_BIN || "gh", private onChange: () => void = () => {}, private codeTimeout = 20_000) {}

  /** The CLI refuses to sign in while these are set, and they would shadow the account it stores. */
  private get env() {
    const { HOME, PATH, LANG, GH_CONFIG_DIR, XDG_CONFIG_HOME, HTTPS_PROXY, NO_PROXY, SSL_CERT_FILE, SSL_CERT_DIR, TMPDIR } = process.env;
    return { HOME, PATH, LANG, GH_CONFIG_DIR, XDG_CONFIG_HOME, HTTPS_PROXY, NO_PROXY, SSL_CERT_FILE, SSL_CERT_DIR, TMPDIR, GH_PROMPT_DISABLED: "1", NO_COLOR: "1" };
  }
  get token() { return this.cached; }
  /** Same precedence as the hosted connector and git. Presence is not a permissions check. */
  get configured() { return process.env.GITHUB_TOKEN?.trim() || this.cached; }
  get pending() { return this.code; }

  async available(): Promise<boolean> { try { await run(this.bin, ["--version"], { env: this.env, timeout: 8000 }); return true; } catch { return false; } }

  /** Read the stored sign-in, if any. */
  async refresh(): Promise<boolean> {
    const before = this.cached;
    try { this.cached = (await run(this.bin, ["auth", "token", "--hostname", "github.com"], { env: this.env, timeout: 8000 })).stdout.trim(); }
    catch { this.cached = ""; }
    if (before !== this.cached) this.onChange();
    return !!this.cached;
  }

  /** Start a sign-in and return the code to type on github.com. Asking twice returns the same code. */
  async start(): Promise<{ code: string; url: string }> {
    if (this.child && this.code) return { code: this.code, url: GITHUB_CODE_PAGE };
    this.cancel(); this.error = "";
    const child = spawn(this.bin, ["auth", "login", "--hostname", "github.com", "--git-protocol", "https", "--web", "--skip-ssh-key"], { env: this.env, stdio: ["ignore", "pipe", "pipe"] });
    this.child = child;
    const alarm = setTimeout(() => child.kill(), 15 * 60_000); alarm.unref();
    return new Promise((resolve, reject) => {
      let text = "";
      const read = (d: Buffer) => {
        text += d.toString();
        const m = text.match(/\b([A-Z0-9]{4}-[A-Z0-9]{4})\b/);
        if (m && this.child === child && !this.code) { clearTimeout(slow); this.code = m[1]; resolve({ code: m[1], url: GITHUB_CODE_PAGE }); }
      };
      child.stdout!.on("data", read); child.stderr!.on("data", read);
      const slow = setTimeout(() => { child.kill(); reject(new Error("GitHub didn't send a code. Try again.")); }, this.codeTimeout);
      child.on("error", () => {
        clearTimeout(alarm); clearTimeout(slow);
        if (this.child === child) { this.child = undefined; this.code = ""; }
        reject(new Error("GitHub sign-in isn’t available on this server."));
      });
      child.on("exit", async code => {
        clearTimeout(alarm); clearTimeout(slow);
        if (this.child !== child) { reject(new Error("GitHub sign-in was cancelled.")); return; }
        const shown = !!this.code;
        this.child = undefined; this.code = "";
        if (!shown) { this.error = "GitHub didn't send a code. Try again."; reject(new Error(this.error)); return; }
        if (code === 0) {
          if (!await this.refresh()) this.error = "GitHub finished, but the server couldn't read the sign-in. Try again.";
        }
        else { this.error = "The GitHub code expired or was declined. Start again."; reject(new Error(this.error)); }
      });
    });
  }
  cancel() { const c = this.child; this.child = undefined; this.code = ""; c?.kill(); }
  async signOut() {
    this.cancel();
    await run(this.bin, ["auth", "logout", "--hostname", "github.com"], { env: this.env, timeout: 8000 }).catch(() => {});
    await this.refresh();
  }
}
