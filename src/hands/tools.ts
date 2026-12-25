// The wingman-hands tool set, defined once and served over MCP (stdio for any Claude Code session,
// HTTP for remote clients) and in-process to the brain's Agent SDK session.
import { z } from "zod";
import { Hands } from "./hands.js";

export interface ToolSpec<S extends z.ZodRawShape = any> {
  name: string;
  description: string;
  shape: S;
  /** Device-only steps are queued when the iPad is away. */
  device: boolean;
  /** Mutating steps pass the rule-card / safety gate. */
  mutates: boolean;
  run: (h: Hands, args: any) => Promise<ToolOut>;
}
export type ToolOut = { text: string; image?: { data: string; mime: string } };

export const CHROME_ONLY = "The page itself cannot be read here, only the browser's own controls. Do not guess what is on it.";
const target = z.union([z.number().int().describe("element number from screen_read"), z.object({ x: z.number(), y: z.number() })]);

export const HAND_TOOLS: ToolSpec[] = [
  {
    name: "screen_read", device: true, mutates: false,
    description: "Read the iPad screen: foreground app and a numbered list of visible elements (kind, text, center point). Cheap; call before tapping. Includes what changed since the last read.",
    shape: { screenshot: z.boolean().optional().describe("also return a downscaled JPEG (costs tokens; only when the list is not enough)") },
    run: async (h, a) => {
      const { screen, diff } = await h.read();
      let text = `app: ${screen.app}${screen.keyboard ? " (keyboard up)" : ""}\n${screen.text || "(no readable elements)"}`;
      if (diff && !diff.same) text += `\nchanged: +${diff.added.slice(0, 8).join(", ") || "-"} / -${diff.removed.slice(0, 8).join(", ") || "-"}`;
      if (screen.note) text = `${screen.note}\n${text}`;
      if (screen.chromeOnly) text = `${CHROME_ONLY}\n${text}`;
      return a.screenshot ? { text, image: await h.screenshot() } : { text };
    },
  },
  {
    name: "tap", device: true, mutates: true,
    description: "Tap elements by number (from the last screen_read) or points {x,y}. Several targets are sent as one fast gesture.",
    shape: { targets: z.array(target).min(1), does: z.enum(["buy", "send", "post", "delete", "grant"]).optional().describe("set it when this tap itself spends money, sends, posts, deletes or gives access; the owner is then asked") },
    run: async (h, a) => ({ text: await h.tap(a.targets) }),
  },
  {
    name: "type", device: true, mutates: true,
    description: "Type text into the focused field. submit=true presses Return/Send afterwards.",
    shape: { text: z.string(), submit: z.boolean().optional() },
    run: async (h, a) => ({ text: await h.type(a.text, a.submit) }),
  },
  {
    name: "swipe", device: true, mutates: false,
    description: "Scroll/page. up = reveal content below (finger moves up).",
    shape: { direction: z.enum(["up", "down", "left", "right"]) },
    run: async (h, a) => ({ text: await h.swipe(a.direction) }),
  },
  {
    name: "open_app", device: true, mutates: false,
    description: "Open an app by its name. Works at once and does not touch the screen.",
    shape: { app: z.string() },
    run: async (h, a) => ({ text: await h.openApp(a.app) }),
  },
  {
    name: "open_url", device: true, mutates: false,
    description: "Open a page, or a place in an app, by its link (https, maps:, sms:, tel:, mailto:, app deep links; maps://?daddr=PLACE is the way there). A site opens in its own app when they have it. Works at once and does not touch the screen, so it is the best way to anything that has an address.",
    shape: { url: z.string() },
    run: async (h, a) => ({ text: await h.openUrl(a.url) }),
  },
  {
    name: "run_shortcut", device: true, mutates: true,
    description: "Run one of their own Apple Shortcuts by its exact name, optionally with text input. Only one they named or told you about before: never guess a name, there is none for Do Not Disturb, timers or lights unless they made it.",
    shape: { name: z.string(), input: z.string().optional() },
    run: async (h, a) => ({ text: await h.runShortcut(a.name, a.input) }),
  },
  {
    name: "screenshot", device: true, mutates: false,
    description: "Downscaled JPEG of the screen. Only when screen_read's list is not enough.",
    shape: { scale: z.number().min(0.2).max(1).optional() },
    run: async (h, a) => ({ text: "screenshot", image: await h.screenshot(a.scale ?? 0.5) }),
  },
  {
    name: "home", device: true, mutates: false,
    description: "Go to the Home Screen.",
    shape: {},
    run: async h => ({ text: await h.home() }),
  },
];

export const handTool = (name: string) => HAND_TOOLS.find(t => t.name === name);
