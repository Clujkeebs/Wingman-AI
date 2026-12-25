// Telegram remote control: long polling, owner chat id only. Messages from anyone else are ignored.
// Confirmations arrive as inline yes/no buttons; briefs and Needs-you items are pushed.
import { Wingman, Event } from "./wingman.js";

export function startTelegram(w: Wingman) {
  const token = process.env.TELEGRAM_BOT_TOKEN, owner = process.env.TELEGRAM_CHAT_ID;
  if (!token || !owner) return null;
  const api = (m: string, body: object) => fetch(`https://api.telegram.org/bot${token}/${m}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(65_000) }).then(r => r.json() as any);
  const send = (text: string, extra: object = {}) => api("sendMessage", { chat_id: owner, text: text.slice(0, 4000), ...extra }).catch(() => {});

  w.on((e: Event) => {
    if (e.type === "confirm") send(`Needs your OK: ${e.text}${e.because.length ? `\n(${e.because.join("; ")})` : ""}`, { reply_markup: { inline_keyboard: [[{ text: "Yes", callback_data: `c:${e.id}:1` }, { text: "No", callback_data: `c:${e.id}:0` }]] } });
    if (e.type === "rule-proposed") send(`New rule card: ${e.text} → ${e.effect}`, { reply_markup: { inline_keyboard: [[{ text: "Approve", callback_data: `r:${e.id}:1` }, { text: "Reject", callback_data: `r:${e.id}:0` }]] } });
    if (e.type === "notice" && !e.job) send(`${e.title}${e.body ? `\n${e.body}` : ""}`);
    if (e.type === "brief") send(`${e.spoken}\n\n${e.bubble}`);
  });

  let offset = 0, stopped = false;
  (async () => {
    while (!stopped) {
      try {
        const r = await api("getUpdates", { offset, timeout: 50, allowed_updates: ["message", "callback_query"] });
        for (const u of r.result ?? []) {
          offset = u.update_id + 1;
          if (u.callback_query) {
            if (String(u.callback_query.message?.chat?.id) !== owner) continue;
            const [k, id, ok] = String(u.callback_query.data).split(":");
            let late = false;
            if (k === "c") late = !w.answerConfirm(id, ok === "1"); else if (k === "r") w.approveRule(Number(id), ok === "1");
            api("answerCallbackQuery", { callback_query_id: u.callback_query.id, text: late ? "That question has ended" : ok === "1" ? "Approved" : "Declined" }).catch(() => {});
            continue;
          }
          const m = u.message;
          if (!m?.text || String(m.chat.id) !== owner) continue; // commands only from the owner
          const res = await w.handle(m.text, { source: "telegram" });
          send(res.say || "Done.");
        }
      } catch { await new Promise(r => setTimeout(r, 5000)); }
    }
  })();
  w.log("telegram connected");
  return { stop: () => { stopped = true; } };
}
