/** Simple, self-contained list and comparison requests. No access to saved lists or tools. */
export function orderedAnswer(request: string): string | null {
  const text = request.trim().replace(/^(?:please |can you |could you )/i, "").replace(/[.!?]$/, "").trim();
  if (text.length > 240) return null;
  // Never round inputs through a binary float if spelling out a different value would change the answer.
  const two = /^(?:which|what) (?:is|number is) (larger|higher|greater|bigger|smaller|lower|less)[,:]? (-?\d{1,10}(?:\.\d{1,4})?) (?:or|and) (-?\d{1,10}(?:\.\d{1,4})?)$/i.exec(text);
  if (two) {
    const [, direction, a, b] = two;
    if (Number(a) === Number(b)) return "They’re equal.";
    return (Number(a) < Number(b)) === /^(smaller|lower|less)$/i.test(direction!) ? a! : b!;
  }
  const list = /^(alphabeti[sz]e|sort alphabetically|sort (?:these )?numbers|sort in (?:ascending|descending) order|deduplicate|count (?:these )?items)(?: *: *| +)(.+)$/i.exec(text);
  if (!list) return null;
  const action = list[1]!.toLowerCase(), values = list[2]!.split(",").map(x => x.trim());
  if (values.length < 2 || values.some(x => !x)) return null;
  const numbers = values.every(x => /^-?\d{1,10}(?:\.\d{1,4})?$/.test(x));
  if (numbers) {
    if (/^sort (?:in |numbers|these numbers)/.test(action)) {
      const sign = action.includes("descending") ? -1 : 1;
      return values.sort((a,b) => sign * (Number(a) - Number(b))).join(", ");
    }
  } else if (!values.every(x => /^[a-z]+(?:[-' ][a-z]+)*$/i.test(x) && !/^and /i.test(x))) return null;
  if (action.startsWith("count")) return String(values.length);
  if (action === "deduplicate") return [...new Set(values)].join(", ");
  if (!numbers && action.includes("alphabet")) return values.sort((a,b) => a.toLowerCase().localeCompare(b.toLowerCase(), "en")).join(", ");
  return null;
}

/** Answer a narrow follow-up from the last exchange. Returning plain text cannot run any device tools. */
export function orderFollowUp(said: string, asked: string, answer: string): string | null {
  const q = said.trim().replace(/[?!.]$/, "").trim();
  const more = /^(?:what about|how about|and) (-?\d{1,10}(?:\.\d{1,4})? (?:and|or) -?\d{1,10}(?:\.\d{1,4})?)$/i.exec(q);
  if (more) {
    const which = /^(?:which|what) (?:is|number is) (larger|higher|greater|bigger|smaller|lower|less)\b/i.exec(asked);
    if (which && orderedAnswer(asked)) return orderedAnswer("Which is " + which[1] + " " + more[1]);
  }
  const index = /^(?:what (?:was|is)|which (?:was|is)|show me|repeat) the (first|second|third|fourth|fifth|last) (?:one|item|option)$/i.exec(q);
  if (!index || !answer || answer.length >= 900) return null;
  const parts = answer.trim().split(/(?:^|\s+)(\d{1,2})[.)]\s+/);
  if (parts[0] !== "" || parts.length < 5) return null;
  const values: string[] = [];
  for (let i = 1; i < parts.length; i += 2) {
    const item = parts[i+1]!.trim();
    if (parts[i] !== String(values.length+1) || !item || item.length > 130 || item.includes("\n")) return null;
    values.push(item);
  }
  const place = ["first","second","third","fourth","fifth","last"].indexOf(index[1]!.toLowerCase());
  return values[place === 5 ? values.length - 1 : place] ?? null;
}
