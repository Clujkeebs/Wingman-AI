// Private, owner-initiated ChatGPT sign-in via the official Codex app-server.
// Only a verification code and plan status cross the native app boundary.
// The SDK manages its own credentials on the persistent Wingman volume.
import { isolatedTurn, type CodexTurn } from "./codex-turn.js";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdirSync } from "node:fs";
import { writeFile, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { createInterface } from "node:readline";

type AccountState = { connected: boolean; verifying?: true; plan?: string; userCode?: string; message?: string };
type Call = { resolve: (value: any) => void; reject: (error: Error) => void };
const unavailable = () => new Error("Codex is unavailable. Check the Wingman server and try again.");
const networkError = "Your Wingman server couldn't reach OpenAI. Check its internet connection and try again.";
const loginError = "Couldn’t sign in. Enable device code login in ChatGPT Settings → Security and try again.";

export class ChatGPT {
  onLogin?: () => void;
  private server?: ChildProcessWithoutNullStreams;
  private requests = new Map<number, Call>();
  private nextID = 0;
  private verifyUntil = 0;
  private pending?: { id: string; code: string };
  // Only while the serialized device-code start RPC is unresolved. Its notification
  // may share a stdout read with the result, before the awaiting caller resumes.
  private starting?: Map<string, boolean>;
  private message?: string;
  private timer?: NodeJS.Timeout;
  private chain = Promise.resolve();
  private active = new AbortController();
  private readonly home: string;
  private readonly cwd: string;

  constructor(dataDir: string, private bin = process.env.CODEX_BIN || "codex") {
    this.home = resolve(dataDir, "wingman-codex");
    this.cwd = resolve(this.home, "empty");
  }

  private launch(args: string[]) {
    mkdirSync(this.home, { recursive: true, mode: 0o700 });
    mkdirSync(this.cwd, { recursive: true, mode: 0o700 });
    // No inherited API keys, provider settings, app secrets, or owner workspace.
    const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, HOME: this.home, CODEX_HOME: this.home, LANG: "C.UTF-8" };
    // Keep the server's network route and trust store, never the rest of its environment.
    for (const key of ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "NO_PROXY", "no_proxy", "SSL_CERT_FILE", "SSL_CERT_DIR"]) {
      if (process.env[key]) env[key] = process.env[key];
    }
    const child = spawn(this.bin, args, { cwd: this.cwd, env, stdio: "pipe" });
    child.stdin.on("error", () => {}); // process exit rejects outstanding calls
    return child;
  }

  private stop(server = this.server) {
    if (!server || this.server !== server) return;
    this.server = undefined;
    this.starting = undefined;
    this.verifyUntil = 0;
    clearTimeout(this.timer);
    if (this.pending) this.message = "Sign-in ended. Request a new code.";
    this.pending = undefined;
    for (const call of this.requests.values()) call.reject(unavailable());
    this.requests.clear();
    server.kill();
  }

  private timeout() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.stop(), this.pending ? 15 * 60_000 : 60_000);
    this.timer.unref();
  }

  private async rpc(method: string, params: Record<string, unknown> = {}) {
    const server = this.server;
    if (!server) throw unavailable();
    const id = ++this.nextID;
    const alarm = setTimeout(() => this.stop(server), 12_000);
    try {
      return await new Promise<any>((resolve, reject) => {
        this.requests.set(id, { resolve, reject });
        server.stdin.write(JSON.stringify({ id, method, params }) + "\n");
      });
    } finally {
      clearTimeout(alarm);
      this.requests.delete(id);
    }
  }

  private completion(id: unknown, success: unknown) {
    if (typeof id !== "string" || !id || id.length > 512 || typeof success !== "boolean") return;
    if (this.starting) {
      // Retain no RPC body, code or reason. First terminal event wins.
      if (this.starting.size < 8 && !this.starting.has(id)) this.starting.set(id, success);
      return;
    }
    if (!this.pending || id !== this.pending.id) return;
    this.pending = undefined;
    this.message = success ? undefined : loginError;
    this.verifyUntil = success ? Date.now() + 30_000 : 0;
    this.timeout();
    if (success) this.onLogin?.(); // prompts a read, never selects a provider
  }

  private async start() {
    if (this.server) return;
    const server = this.server = this.launch(["app-server"]);
    server.once("error", () => this.stop(server));
    server.once("close", () => this.stop(server));
    server.stderr.resume();
    createInterface({ input: server.stdout }).on("line", line => {
      if (this.server !== server) return;
      let msg;
      try { msg = JSON.parse(line); } catch { return; }
      if (msg?.method === "account/login/completed") {
        this.completion(msg.params?.loginId, msg.params?.success);
      } else if (msg && !msg.method) {
        const call = this.requests.get(msg.id);
        if (msg.error) {
          // Do not surface RPC messages. They can contain a code, URL or other private data.
          const reason = String(msg.error.message ?? "");
          call?.reject(/error sending request|network|connect error|timed out|dns|certificate|connection refused/i.test(reason)
            ? new Error(networkError)
            : /device[ _-]?code.{0,50}(disabled|not enabled|not allowed)|enable device[ _-]?code/i.test(reason)
              ? new Error(loginError) : unavailable());
        }
        else call?.resolve(msg.result);
      }
    });
    this.timeout();
    // A live process isn't necessarily an initialized protocol session. A failed
    // handshake must not poison every later Refresh on the same server.
    try {
      await this.rpc("initialize", { clientInfo: { name: "wingman_native", title: "Wingman", version: "0.3.0" } });
      server.stdin.write('{"method":"initialized"}\n');
    } catch (error) {
      this.stop(server);
      throw error;
    }
  }

  // Serialize login, logout and polling so two devices never start competing logins.
  account(action: "status" | "verify" | "login" | "cancel" | "logout" = "status"): Promise<AccountState> {
    const result = this.chain.then(() => this.update(action));
    this.chain = result.then(() => {}, () => {});
    return result;
  }

  private async update(action: string): Promise<AccountState> {
    await this.start();
    if (action === "cancel" || action === "logout") {
      const attempt = this.pending;
      this.pending = undefined;
      this.verifyUntil = 0;
      if (attempt) await this.rpc("account/login/cancel", { loginId: attempt.id });
      this.message = undefined;
      if (action === "logout") {
        this.active.abort();
        this.active = new AbortController();
        await this.rpc("account/logout");
      }
    }
    // A completion event can be missed while the device is in Safari.
    // Reconcile with the actual account without extending the life of the pending code.
    if (!this.pending) this.timeout();
    // Explicit revalidation only. Never refresh on each poll while Safari is open.
    const { account } = await this.rpc("account/read", { refreshToken: action === "verify" && !this.pending });
    if (account?.type === "chatgpt") {
      this.pending = undefined;
      this.message = undefined;
      this.timeout();
      this.verifyUntil = 0;
      return { connected: true, plan: account.planType };
    }
    if (this.pending) return { connected: false, userCode: this.pending.code };
    if (this.verifyUntil > Date.now()) return { connected: false, verifying: true };
    if (this.verifyUntil) {
      this.verifyUntil = 0;
      this.message = "Sign-in is not verified. Check the account again before starting another sign-in.";
    }
    if (action === "login") {
      this.message = undefined;
      try {
        const early = this.starting = new Map<string, boolean>();
        const login = await this.rpc("account/login/start", { type: "chatgptDeviceCode" });
        if (this.starting !== early || login?.type !== "chatgptDeviceCode" ||
            login.verificationUrl !== "https://auth.openai.com/codex/device" ||
            typeof login.loginId !== "string" || !login.loginId || login.loginId.length > 512 ||
            typeof login.userCode !== "string" || !/^[A-Z0-9-]{6,20}$/i.test(login.userCode)) throw unavailable();
        this.starting = undefined;
        this.pending = { id: login.loginId, code: login.userCode };
        const completed = early.get(login.loginId);
        if (completed !== undefined) {
          this.completion(login.loginId, completed);
          return completed ? { connected: false, verifying: true } : { connected: false, message: loginError };
        }
        this.timeout();
        return { connected: false, userCode: this.pending.code };
      } catch (error) {
        this.starting = undefined;
        this.stop();
        this.message = error instanceof Error && [networkError, loginError].includes(error.message)
          ? error.message : "The Wingman server couldn’t start Codex device login. Check its Codex installation and try again.";
      }
    }
    return { connected: false, message: this.message };
  }

  async agent(job: CodexTurn, signal: AbortSignal) {
    const combined = AbortSignal.any([signal, this.active.signal, AbortSignal.timeout(job.timeout ?? 180_000)]);
    if (!(await this.account()).connected) throw new Error("Connect ChatGPT in Settings first.");
    combined.throwIfAborted();
    return isolatedTurn(this.launch(["app-server"]), job, combined);
  }

  async ask(prompt: string, signal: AbortSignal, onText: (text: string) => void, image?: Buffer | Buffer[]): Promise<string> {
    const cancelled = AbortSignal.any([signal, this.active.signal, AbortSignal.timeout(150_000)]);
    if (!(await this.account()).connected) throw new Error("Connect ChatGPT in Settings first.");
    if (cancelled.aborted) throw new Error("Cancelled.");
    const images = image ? Array.isArray(image) ? image : [image] : []; if (!images.length) return this.run(prompt, cancelled, onText);
    const paths = images.map(() => resolve(tmpdir(), "wingman-" + randomUUID() + ".jpg"));
    try {
      for (const [i, p] of paths.entries()) await writeFile(p, images[i]!, { mode: 0o600, flag: "wx" });
      return await this.run(prompt, cancelled, onText, paths);
    } finally {
      for (const p of paths) await unlink(p).catch(() => {});
    }
  }

  private run(prompt: string, cancelled: AbortSignal, onText: (text: string) => void, imagePaths: string[] = []): Promise<string> {
    if (cancelled.aborted) throw new Error("Cancelled.");
    // Explicit advice only. No Wingman tools, device commands or shell execution.
    const child = this.launch(["exec", "--skip-git-repo-check", "--ephemeral", "--sandbox", "read-only",
      "--no-subagents", "--disable", "shell_tool", "--disable", "plugins", "-c", 'web_search="disabled"', "--json", ...imagePaths.flatMap(p => ["--image", p]), "-"]);
    return new Promise((resolve, reject) => {
      const interrupt = () => { child.kill("SIGTERM"); };
      cancelled.addEventListener("abort", interrupt, { once: true });
      let reply = "", limited = false;
      const check = (text: string) => { if (/usage limit|rate.limit|quota|too many requests/i.test(text)) limited = true; };
      child.stderr.on("data", d => check(String(d)));
      createInterface({ input: child.stdout }).on("line", line => {
        let event;
        try { event = JSON.parse(line); } catch { return; }
        if (event.type === "error" || event.type === "turn.failed") check(line);
        if (event.type === "item.completed" && event.item?.type === "agent_message" && typeof event.item.text === "string" && !cancelled.aborted) {
          const chunk = (reply ? "\n\n" : "") + event.item.text;
          reply += chunk;
          onText(chunk);
        }
      });
      child.once("error", () => reject(unavailable()));
      child.once("close", code => {
        cancelled.removeEventListener("abort", interrupt);
        if (cancelled.aborted) return reject(new Error(cancelled.reason?.name === "TimeoutError" ? "ChatGPT timed out." : "Cancelled."));
        if (code === 0 && reply.trim()) return resolve(reply.trim());
        reject(new Error(limited ? "Codex usage limit reached. Check your ChatGPT plan." : "Codex could not reply. Check your ChatGPT connection in Settings."));
      });
      child.stdin.end(prompt);
    });
  }

  close() { this.active.abort(); this.stop(); }
}
