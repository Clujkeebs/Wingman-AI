// Transcription is a deliberate upload to the paired server. It never
// includes text from the composer and cannot fall through to a share.
import {api,S} from "./api.js";
const path="/v1/recording-note";
export const asTranscript=":transcript";
const headers=(item,ref)=>({
  "x-wingman-transcript":"1","x-wingman-recording-target":item.recordingTarget,
  ...(ref ? {"x-wingman-recording-ref":ref} : {})
});
export function recording(files,text){
  if(files.length!==1 || text.trim())return;
  const item=files[0];
  return item.recordingTarget && !item.image && item.file.size && !item.tooLarge &&
    /\.(?:mp3|wav|m4a|mp4|mov)$/i.test(item.file.name) && /^(audio|video)\//.test(item.file.type) ? item : undefined;
}
export const currentRecording=item=>!!item.recordingTarget && item.recordingTarget===S.home?.transcriptTarget;
export async function checkRecording(item){
  if(!currentRecording(item))return false;
  const r=await api(path,{headers:headers(item),cache:"no-store",signal:AbortSignal.timeout(30000)});
  return r?.ready===true && r.target===item.recordingTarget;
}
export async function submitRecording(item,ticket,live){
  const {ref}=ticket;
  const match=r=>r?.ref===ref && r.kind==="transcript" && /^tr-[a-f0-9-]{36}$/.test(r.id) ? r.id : undefined;
  if(!ticket.attempted){
    ticket.attempted=true;
    try{
      const response=await api(path,{raw:item.file,
        headers:{...headers(item,ref),"content-type":"application/octet-stream"},
        signal:AbortSignal.timeout(120000)});
      const id=match(response);
      if(id)return {id};
    }catch(e){
      if([400,403,404,405,409,413].includes(e.status))
        return {error:e.status===409 ? e.message : "Recording declined. Check the file and the paired server."};
    }
  }
  if(!live())return {};
  // No re-upload after losing the acknowledgement. A later check reads only the same receipt.
  try{
    const id=match(await api(path,{headers:headers(item,ref),cache:"no-store",signal:AbortSignal.timeout(8000)}));
    return {id};
  }catch(e){return e.status===410 ? {error:"Transcript removed."} : {}}
}
