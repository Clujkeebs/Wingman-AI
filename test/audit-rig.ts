import { once } from "node:events";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Wingman } from "../src/brain/wingman.ts";
import { startServer } from "../src/brain/server.ts";
import { openDb } from "../src/core/db.ts";
export async function local(dataDir = mkdtempSync(join(tmpdir(),"wm-audit-"))) {
  process.env.WINGMAN_TOKEN="test-local-audit";
  process.env.WINGMAN_QUIET="1";
  delete process.env.TACT_MCP_URL;
  const w=new Wingman({dataDir,db:openDb(join(dataDir,"test.db"))});
  let starts=0;
  w.runAgent = async () => { starts++; throw Error("No external worker in these tests"); };
  const s=startServer(w,0);
  await once(s,"listening");
  async function request(path:string,body?:unknown,token="test-local-audit"){
    const r=await fetch("http://127.0.0.1:"+(s.address() as any).port+"/v1/"+path,
      {method:body?"POST":"GET",headers:{authorization:"Bearer "+token,"content-type":"application/json"},body:body?JSON.stringify(body):undefined});
    return {status:r.status,data:await r.json() as any};
  }
  const close=async()=>{s.close();await once(s,"close");w.chatgpt.close();await new Promise(r=>setTimeout(r,120));w.db.close()};
  return {w,server:s,request,close,dataDir,port:(s.address() as any).port as number,starts:()=>starts};
}
