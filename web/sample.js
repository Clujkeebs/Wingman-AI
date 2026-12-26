// A separate, in-memory data source for the real desk. Unsupported requests fail
// locally too. Never fall through to the owner's cookies, even when signed in.
import { KINS, SHAPES } from "./flock.js";

export function companion() {
  try {
    const { shape, kin } = JSON.parse(sessionStorage.getItem("sample-companion"));
    if (SHAPES.includes(shape) && KINS.includes(kin)) return { shape, kin };
  } catch {}
  return { shape: "flamingo", kin: "raspberry" };
}

let serial = 100;
const team = [], turns = [], tasks = ["Test the signup form", "Draft a launch post"];
function agent(name, role, bird, text) {
  const slug = name.toLowerCase().replace(/ /g, "-");
  const a = { slug, name, role, bird, status: "idle", messages: [], steps: [], files: [], waiting: [], goals: [], runs: [], schedules: [] };
  team.push(a);
  message(a, "agent", text);
  return a;
}
function message(a, who, text) {
  a.last = { who, text, id: ++serial, ts: Date.now() };
  a.messages.push(a.last);
}
const rosa = agent("Rosa", "Plan a launch", companion(), "I split the launch into three steps. Test signup, invite five people, then review their feedback. Ask me for a checklist.");
const posy = agent("Posy", "Sort mail", { shape: "pelican", kin: "lagoon" }, "I drafted a reply to the venue. You can practice approving it here.");
posy.status = "waiting";
let approvals = [{ id: "a1", agent: "posy", from: "Posy", text: "Send the sample reply to the venue?", because: ["Hi! We have 14 confirmed guests for Friday. Thanks for checking in."] }];
function turn(text, reply) {
  const id = ++serial;
  turns.unshift({ id, text, reply, from: "you", ts: Date.now(), ok: 1, done_ms: Date.now() });
  return { id, reply };
}
turn("What can I try here?", "This is a practice desk with sample replies. Type “add order flowers” or “show tasks”. Ask Rosa for a launch plan, or review Posy’s draft. Nothing leaves this tab.");
function respond(text) {
  const add = text.match(/^(?:add(?: a task to)?|remind me to)\s+(.+)/i);
  if (add) tasks.push(add[1]);
  const done = text.match(/^(?:finish|complete|done)\s+(\d+)$/i);
  if (done && tasks[+done[1] - 1]) tasks.splice(+done[1] - 1, 1);
  if (add || done || /\b(tasks?|checklist|to-?dos?|list)\b/i.test(text))
    return tasks.length ? "Sample tasks\n" + tasks.map((t,i) => (i+1) + ". " + t).join("\n") + "\nType “finish 1” to check off the first task." : "All caught up. Type “add” followed by your next task.";
  if (/\b(launch|plan|idea|app)\b/i.test(text)) return rosa.messages[0].text;
  if (/\b(mail|draft|reply)\b/i.test(text)) return posy.last.text;
  return "I can practice a few things here. Try “show tasks”, “add buy milk”, “launch plan” or “draft”.";
}
export function sampleData(path, method, body) {
  const route = path.split("?")[0];
  if (method === "GET") {
    if (route === "/v1/home") return { agents: team, approvals, reminders: [], notices: [], groups: null };
    if (route === "/v1/tasks") return turns;
    if (route === "/v1/board") return { rows: team.map(a => ({ slug: a.slug, name: a.name, role: a.role, state: a.status === "waiting" ? "blocked" : "idle", ask: approvals.find(q => q.agent === a.slug)?.id })) };
    if (["/v1/offers", "/v1/rules", "/v1/notes"].includes(route)) return [];
    const a = team.find(a => route === "/v1/agents/" + a.slug);
    if (a) return a;
  }
  if (method === "POST") {
    if (route === "/v1/say") return turn(body.text, respond(body.text));
    if (route === "/v1/agents/make") return agent("Helper " + team.length, body.text, { shape: "owl", kin: "violet" }, "I’m your sample helper. Try “show tasks”.");
    const a = team.find(a => route === "/v1/agents/" + a.slug + "/say");
    if (a) {
      message(a, "owner", body.text);
      message(a, "agent", respond(body.text));
      return {};
    }
    if (route === "/v1/confirm" && approvals.some(q => q.id === body.id)) {
      approvals = [];
      posy.status = "idle";
      message(posy, "agent", body.ok ? "Practice approval recorded. No email was sent." : "I kept the sample draft. Nothing was sent.");
      return {};
    }
  }
  throw Object.assign(new Error("This part needs a connected workspace. Try the sample tasks or Posy’s draft."), { status: 404 });
}
