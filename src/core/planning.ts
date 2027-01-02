// Offline comparison only. Rows never become prompts, actions, approvals or calendar writes.
export type PlanKind = "shopping" | "trip" | "schedule";
interface Row { name: string; amount: string; fees: string; start: number; end: number }
const cents = (s: string) => {
  if (typeof s !== "string" || !/^\d{1,7}(?:[.,]\d{1,2})?$/.test(s.trim())) return null;
  const [whole,part=""] = s.trim().split(/[.,]/);
  return Number(whole)*100 + Number(part.padEnd(2,"0"));
};
const usd = (n:number) => "$"+Math.floor(n/100)+"."+String(n%100).padStart(2,"0");
export function planDraft(kind: PlanKind, rows: Row[], limit=""): string {
  if (!["shopping","trip","schedule"].includes(kind) || !Array.isArray(rows) || !rows.length || rows.length>12)
    return "Use one to twelve entries.";
  const timed=kind!=="shopping", priced=kind!=="schedule";
  const budget=priced && limit!=="" ? cents(limit) : null;
  if (priced && limit!=="" && budget===null) return "Enter a USD budget with up to two decimal places.";
  const entries: { name:string; cost:number; start:number; end:number }[]=[];
  for (const [i,row] of rows.entries()) {
    const prefix="Entry "+(i+1);
    if (!row || typeof row.name!=="string" || !row.name.trim() || row.name.length>90 || /[\p{C}\r\n]/u.test(row.name))
      return prefix+" needs a short label.";
    const amount=priced?cents(row.amount):0, fees=priced?cents(row.fees):0;
    if (amount===null || fees===null) return prefix+" needs price and extra costs in USD. Use 0 only if none apply.";
    if(timed && (![row.start,row.end].every(v=>Number.isSafeInteger(v) && Math.abs(v)<1e13) || row.end<=row.start))
      return prefix+" must end after it starts.";
    entries.push({name:row.name.trim(),cost:amount+fees,start:row.start,end:row.end});
  }
  entries.sort((a,b)=>timed?a.start-b.start:a.cost-b.cost);
  const lines:string[]=[];
  for(const [i,r] of entries.entries()) {
    const span = timed ? " · "+Math.ceil((r.end-r.start)/60000)+" min" : "";
    lines.push(r.name + span + (priced ? " · "+usd(r.cost):"") +
      (kind==="shopping" && budget!==null && r.cost>budget?" · over budget":""));
    if(timed) for(const a of entries.slice(0,i)) if(a.end>r.start)
      lines.push("Overlap with "+a.name+" · "+Math.ceil((Math.min(r.end,a.end)-r.start)/60000)+" min");
  }
  if(kind==="trip"){
    const total=entries.reduce((s,r)=>s+r.cost,0);
    lines.unshift("Trip total "+usd(total)+(budget===null?"":total>budget?" · "+usd(total-budget)+" over budget":" · "+usd(budget-total)+" left"));
  }
  if(kind==="shopping" && entries.length>1)
    lines.unshift(entries[0]!.cost===entries[1]!.cost ? "Lowest total is tied." : "Lowest total saves "+usd(entries[1]!.cost-entries[0]!.cost)+" vs. the next option.");
  if(timed && !lines.some(x=>x.startsWith("Overlap with "))) lines.push("No overlaps among these entries.");
  lines.push(priced?"Based on entered costs only. No reservations or purchases.":"Draft only. No calendars checked or changed.");
  return lines.join("\n");
}

export function planningAdvice(input:string) {
  if (/\b(?:shopping|compare prices|which (?:one )?should i buy|best deal)\b/i.test(input))
    return "Compare equivalent quantities and total costs including shipping and taxes. Flag missing fees, currency, refund terms and stale offers. Never infer permission to buy.";
  if (/\b(?:itinerary|plan (?:a |my |the )?trip|travel plan|flights?|hotels?)\b/i.test(input))
    return "Draft a realistic itinerary with local dates, time zones, transfer buffers, total cost and unknowns. Distinguish estimates from checked availability and bookings.";
  if (/\b(?:schedule|scheduling|meeting times?|time slots?)\b/i.test(input))
    return "Compare supplied windows and durations in the stated time zone. Clarify ambiguous dates or daylight saving changes. A draft is not an invitation or checked availability.";
  return "";
}
