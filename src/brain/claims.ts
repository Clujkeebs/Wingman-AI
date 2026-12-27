/** It says that something was done. True only when a tool did it. */
export const CLAIMS = /\b(?:i(?:['’]ve| have)?(?: just| already| now)? (?:set|saved|sent|paid|transferred|published|posted|emailed|submitted|ordered|cancelled|canceled|uploaded|shipped|deployed|created|added|scheduled|opened|booked|deleted|started|reminded|noted|stored|turned|locked|told)|(?:has|have) been (?:set|saved|sent|paid|transferred|published|posted|emailed|submitted|ordered|cancelled|canceled|uploaded|shipped|deployed|created|added|scheduled|booked|deleted|stored)|(?:is|are) (?:now )?(?:set|saved|scheduled|booked|on its way)|(?:timer|reminder|alarm|message|agent|event) (?:set|sent|created|added|saved)|i(?:['’]ll| will) remind you)\b|^(?:all done|done|completed|payment sent|payment successful|order placed|email sent|transfer complete)[.! ]*$/i;

export const UNVERIFIED = "I couldn't verify that action. Check its status before trying again.";
/** A text-only response has no execution receipt. Never send a rejected draft to the speaker. */
export function textOnly(text: string, tokens: number, model: string, emit: (s: string) => void) {
  const say = text.trim();
  if (CLAIMS.test(say)) return { say: UNVERIFIED, ok: false, tokens, model };
  if (say) emit(say);
  return { say, ok: !!say, tokens, model };
}
