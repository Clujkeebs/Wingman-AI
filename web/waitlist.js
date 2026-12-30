import { sent } from "./way.js";

const form = document.querySelector("#join"), button = form.querySelector("button");
const email = form.querySelector("#address"), consent = form.querySelector("#agree");
const reply = document.querySelector("#reply");
form.addEventListener("submit", async event => {
  event.preventDefault();
  if (button.disabled || !form.reportValidity()) return;
  const body = JSON.stringify({ email: email.value.trim(), consent: consent.checked,
    website: form.querySelector("#website").value, ...(sent ? { r: sent } : {}) });
  button.disabled = email.disabled = consent.disabled = true;
  reply.removeAttribute("data-error");
  reply.textContent = "Saving your request…";
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch("/v1/waitlist", { method: "POST", credentials: "omit",
      headers: { "Content-Type": "application/json" }, body, signal: controller.signal });
    const result = await response.json();
    if (response.ok && result.ok === true) {
      form.reset();
      form.hidden = true;
      reply.textContent = "You’re on the waitlist. There’s nothing else to do.";
      reply.focus();
    } else {
      reply.setAttribute("data-error", "");
      reply.textContent = result.error || "We couldn’t confirm your request. Please try again.";
    }
  } catch {
    reply.setAttribute("data-error", "");
    reply.textContent = "We couldn’t confirm your request. Check your connection and try again.";
  } finally {
    clearTimeout(timeout);
    button.disabled = email.disabled = consent.disabled = false;
    if (reply.hasAttribute("data-error")) (email.validity.valid ? button : email).focus();
  }
});
form.hidden = false;
