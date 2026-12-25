// What a coding agent's process may inherit. Agents read web pages, repos and messages, so the brain's
// own secrets stay out of their environment. They keep what they need: PATH, HOME, git, gh and their sign-in.
import type { Provider } from "./models.js";

const BRAIN_ONLY = [/^WINGMAN_/, /^SLACK_/, /^TELEGRAM_/, /^GMAIL_/, /^TACT_/, /^OPENROUTER_/, /^DEEPGRAM_/, /^ELEVENLABS_/, /^RAILWAY_/, /^VAPID/,
  // How the brain itself runs. With them an install in someone's project leaves its test tools out, and its server takes the brain's port.
  /^NODE_ENV$/, /^PORT$/];
const CLAUDE_PLAN = ["CLAUDE_CODE_OAUTH_TOKEN"];
const CLAUDE_KEY = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"];

/** The environment for one provider's agent: only that provider's sign-in is present, so a key can never quietly win over the plan. */
export function agentEnv(provider?: Provider, from: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const drop = [...(provider === "claude-plan" ? [] : CLAUDE_PLAN), ...(provider === "anthropic-api" ? [] : CLAUDE_KEY), ...(provider === "codex" ? [] : ["OPENAI_API_KEY"])];
  // Claude Code would keep a memory of its own beside ours, which nobody reads or checks.
  return { CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1", ...Object.fromEntries(Object.entries(from).filter(([k, v]) => v !== undefined && !drop.includes(k) && !BRAIN_ONLY.some(re => re.test(k)))) } as Record<string, string>;
}
