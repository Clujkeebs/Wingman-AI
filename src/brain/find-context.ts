// Manual search in Settings. Unlike model recall, this never asks an embedder,
// searches a project or changes how often an item has been used.
import { setImmediate as nextTurn } from "node:timers/promises";
import type { DB } from "../core/db.js";
import { sensitiveFact } from "../core/redact.js";

function fold(text: string) {
  return text.normalize("NFKD").toLowerCase().replace(/(\p{Script=Latin})\p{M}+/gu, "$1")
    .normalize("NFC").trim().replace(/\s+/gu, " ");
}

type Row = { id:number; body:string; revision?:string };
type Match = { row:Row; rank:number; time:number };
type Search = { facts:Row[]; lessons:Row[]; limited:boolean; restricted:boolean };

export async function findContext(db: DB, query: string, closed=()=>false): Promise<Search | null> {
  const result:Search = { facts:[], lessons:[], limited:false, restricted:false };
  const text=fold(query);
  if (!text || sensitiveFact(query)) return { ...result, restricted:true };
  const terms=[...new Set(text.split(" "))];
  const rank=(value:string)=>{
    const body=fold(value);
    if (body===text) return 3;
    if (body.includes(text)) return 2;
    return terms.every(term=>body.includes(term)) ? 1 : 0;
  };

  // Read small, disjoint pages. A query over a long profile must not stall
  // another device. Never leave a SQLite cursor open while other work runs.
  const hits:Match[]=[];
  const pageSize=128;
  let left=1_500_000, remaining=8192, yielded=false;
  for (const personal of [true,false]) {
    const which=personal ? "key glob 'personal:*'" : "(key is null or key not glob 'personal:*')";
    const rows=db.prepare("select id,body,key,updated from memory where id<=? and scope='me' and layer='semantic' and "+which+" order by id desc limit ?");
    let before=Number.MAX_SAFE_INTEGER;
    for (;;) {
      const page=rows.all(before,pageSize);
      for (const item of page) {
        if (--remaining<0 || left<=0) { result.limited=true; break; }
        const body=String(item.body);
        if (body.length>4096) { result.limited=true; continue; }
        left-=body.length;
        const score=rank(body);
        if (score>0) {
          const row:Row={id:Number(item.id),body};
          if (personal) row.revision=String(item.key);
          hits.push({row,rank:score,time:Number(item.updated)});
        }
      }
      if (remaining<0 || left<=0 || page.length<pageSize) break;
      before=Number(page[page.length-1].id)-1;
      yielded=true;
      await nextTurn();
      if (closed()) return null;
    }
    if (remaining<0 || left<=0) { result.limited=true; break; }
  }
  hits.sort((a,b)=>b.rank-a.rank || Number(!!b.row.revision)-Number(!!a.row.revision) || b.time-a.time || b.row.id-a.row.id);
  const current=yielded ? db.prepare("select body,key,updated from memory where id=? and scope='me' and layer='semantic'") : null;
  const shown=new Set<number>();
  // Edits and revocations can happen between batches. Recheck the selected
  // rows before returning them and omit records that changed in the meantime.
  for (const {row,time} of hits.slice(0,60)) {
    if (current) {
      const value=current.get(row.id);
      const revision=typeof value?.key==="string" && value.key.startsWith("personal:") ? value.key : undefined;
      if (!value || value.body!==row.body || Number(value.updated)!==time || revision!==row.revision || shown.has(row.id)) {
        result.limited=true;
        continue;
      }
      shown.add(row.id);
    }
    result.facts.push(row);
  }
  if (hits.length>60) result.limited=true;

  // Match the same corrections shown in the settings list. Other runs are private.
  for (const item of db.prepare("select id,summary from tact_runs where kind='lesson' order by id desc limit 40").iterate()) {
    if (typeof item.summary!=="string") continue;
    if (item.summary.length>4096) { result.limited=true; continue; }
    if (rank(item.summary)) result.lessons.push({id:Number(item.id),body:item.summary});
  }
  return result;
}
