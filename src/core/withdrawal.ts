// A refusal may name the same work as a positive request. Match whole
// utterances only. Keep quoted examples, replacement instructions and
// independent Stop/Undo commands out of this gate.
const workProduct = /^(?:(?:a|an|the|this|that|my|your|any|another) )?(?:rewrite|draft|summary|report|(?:qa )?checklist|test plan|(?:code )?review|(?:new |fresh )?ideas)(?: anymore| any more)?$/;
function declinedProposal(t: string): boolean {
  const message = t.replace(/^(?:actually|wait|sorry)[, ]+/, "");
  const denial = /^(?:i (?:don't|do not|didn't|did not|no longer) (?:want|need)|i(?:'m| am) not asking for) (.+)$/.exec(message);
  if (denial) return workProduct.test(denial[1]!);
  const reversal = /^(?:i(?:'ve| have)? changed my mind|never ?mind)[,.;:!…—– -]+(?:please )?(.+)$/.exec(message);
  if (!reversal) return false;
  const skip = /^(?:skip|drop|forget|ignore|scrap) (.+)$/.exec(reversal[1]!);
  if (skip) return /^(?:it|this|that)(?: request)?$/.test(skip[1]!) || workProduct.test(skip[1]!);
  return /^(?:don't|do not) (?:do|build|write|send|create|start|run|make) (?:it|that|this)$/.test(reversal[1]!);
}

/** Check the complete, final owner text, never a token prefix or model summary.
 * Only this new proposal is held. Earlier commits and standalone Undo are separate. */
export function withdrawal(input: string): string | null {
  const t = input.trim().toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g," ").replace(/[.!?,;:…]+$/, "");
  const revise = "Which version do you want? Please restate the full request.";
  const held = "I held this request. Earlier actions are unchanged.";
  if (declinedProposal(t)) return held;
  // A title such as “cancel that flight” or “stop the timer” is legitimate.
  const match = /(?:^|[\s,;:!?.—–-]+)(?:(?:no|wait|actually|sorry|oops|please)[\s,;:!?.—–-]+)*(?:never ?mind|(?:cancel|forget|scratch|drop|ignore) (?:it|that|this)(?: request)?|i(?:'ve)? changed my mind|don'?t(?: do (?:it|that))?|do not(?: do (?:it|that))?|stop|cancel)(?: please)?$/.exec(t);
  if (match && match.index > 0) {
    const prior = t.slice(0, match.index);
    if (!/\b(?:to|called|named|titled|next|bus|the|at|a|non|how to|should i)$/.test(prior) ||
        /^[,;:!?.—–]/.test(match[0])) return held;
    if (/\b(?:remind|task|event|timer|alarm)\b/.test(prior) && !/\b(?:bus|next|the|a|non)$/.test(prior)) return revise;
  }
  const action = /\b(?:remind|add|create|schedule|set|start|open|buy|book|send|call|order|move|post|delete|publish|launch|pay|make|put|copy|email|text|run|cancel)\b/.exec(t);
  if (action) {
    if (/[“"‘'](?:cancel (?:it|that)|scratch that|forget it|never ?mind|stop)[”"’']/.test(t)) return revise;
    if (/(?:[,;.!?—–] *|\s)(?:wait|actually|scratch that|hold on|instead|no wait)$/.test(t) ||
        /[,;.!?—–] *(?:(?:no|wait|actually)[, ]+)?(?:instead\b|i meant\b|make (?:it|that)\b|(?:scratch|cancel|forget) (?:it|that)\b|no[, ]+|actually[, ]+)/.test(t.slice(action.index))) return revise;
  }
  return null;
}

// The native bundle and server evaluate the identical complete utterance.
export function agentIntent(text: string): "inspect" | "clarify" | "stop" | "work" {
  const t = text.trim().toLowerCase().replace(/’/g,"'").replace(/\s+/g," ").replace(/[.!?]+$/,"");
  if (/^(?:please )?(?:stop|cancel)(?: (?:now|this|that|the current task|what you're doing|working))?$/.test(t)) return "stop";
  if (/^(?:why (?:this|that) option|what (?:are you waiting for|do you need from me))$/.test(t)) return "clarify";
  return /^(?:status|what(?:'s| is) the status(?: of (?:this|the|my) (?:task|job|request))?|any updates?(?: on (?:this|that|it|this task))?|how(?:'s| is) it going|what are you working on)$/.test(t) ? "inspect" : "work";
}
