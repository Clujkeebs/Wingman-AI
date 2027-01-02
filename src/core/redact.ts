// Redaction before anything is logged or sent to Tact: passwords, one-time codes, keys, seed phrases.
const PATTERNS: [RegExp, string][] = [
  [/\b(WINGMAN_(?:PHONE_(?:PIN|TOKEN|OWNER|NUMBER)|RECALL_KEY))["']?\s*[:=]\s*["']?[^"'\s,}]+/gi, "$1 [redacted]"],
  [/\b(sk|pk|rk)-[A-Za-z0-9_\-]{16,}\b/g, "[key]"],
  [/\bsk-ant-[A-Za-z0-9_\-]{10,}\b/g, "[key]"],
  [/\bsk-or-[A-Za-z0-9_\-]{10,}\b/g, "[key]"],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, "[key]"],
  [/\bxox[abposr]-[A-Za-z0-9\-]{10,}\b/g, "[key]"],
  [/\b\d{6,10}:[A-Za-z0-9_\-]{30,}\b/g, "[bot-token]"],
  [/\bAKIA[0-9A-Z]{16}\b/g, "[key]"],
  [/\beyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\b/g, "[jwt]"],
  [/\b(password|passcode|pwd|pin|secret|token|api[_ ]?key)\s*[:=is ]+\s*\S+/gi, "$1 [redacted]"],
  [/\b(code|otp|verification code)\s*(is|:)?\s*\d{4,8}\b/gi, "$1 [code]"],
  [/\b(?:\d[ -]?){13,19}\b/g, "[card]"],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, "[private-key]"],
];
const BIP39_HINT = /\b(seed|recovery|mnemonic)\s+(phrase|words?)\b/i;

export function redact(text: string): string {
  let out = text;
  for (const [re, rep] of PATTERNS) out = out.replace(re, rep);
  // 12/24 lowercase words in a row after a seed-phrase hint: drop them.
  if (BIP39_HINT.test(out)) out = out.replace(/((?:\b[a-z]{3,8}\b[ ,]+){11,23}\b[a-z]{3,8}\b)/g, "[seed-phrase]");
  return out;
}

/** Private messages are summarized away entirely unless logging is opted in. */
export function redactPrivate(text: string, optIn: boolean): string {
  return optIn ? redact(text) : redact(text).replace(/(message|dm|text|email) (from|to) ([^:]+):[\s\S]*/i, "$1 $2 $3: [private]");
}


/** Reject obvious credentials before saving an owner preference or forwarding it to a memory service. */
export function sensitiveFact(value:string) {
  const text=value.normalize("NFKC").replace(/[\p{Cf}\p{Cc}]/gu," ").replace(/\s+/g," ");
  return redactPrivate(text,false)!==text || /\b(?:seed phrase|recovery (?:code|phrase|words)|private key|one.time (?:passcode|password|code)|login code|backup codes?|password|api[_ -]?key|authorization:[ ]*basic|bearer\s+\S{6,}|secret key)\b/i.test(text);
}
