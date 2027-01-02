import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import * as source from "../src/core/mini.ts";

const bundle=runInNewContext(readFileSync("ios/Wingman/Local/mini.js","utf8")+";Mini") as typeof source;
const now=Date.UTC(2026,11,28);
for(const [label,m] of [["source",source],["app",bundle]] as const){
  test(label+" corrections at the end can withdraw the original lookup",()=>{
    for(const sep of [". ",". Actually "," — wait, ","; no, "," but please "," actually "," wait no "]){
      for(const rule of ["stay offline","keep this offline","don't use the web","do not search online"]){
        const q="Look up reverse osmosis"+sep+rule+".";
        assert.ok(m.declinesLookup(q),q);
        assert.equal(m.topic(q),"",q);
        assert.equal(m.preferredSource(q),null,q);
        assert.equal(m.conversation(q),"other",q);
        assert.equal(m.first(q,now,"UTC")?.do,"say",q);
        assert.equal(m.plan('{"do":"open","what":"Maps"}',{said:["Open Maps",q]},now,"UTC").do,"say",q);
      }
    }
    for(const text of ["Search for offline storage", "Search the web for offline games",
        "Look up how to remain offline while traveling", "Search for a book about how to stay offline"]){
      assert.equal(m.declinesLookup(text),false,text);
      assert.equal(m.conversation(text),"lookup",text);
      assert.ok(m.topic(text),text);
    }
  });

  test(label+" personal registration and record identifiers stay local even as edited terms",()=>{
    for(const text of ["Search for my car's registration number online", "my car’s registration number",
        "our vehicle registration number", "my medical record number","my library card number",
        "my student ID", "our insurance policy number", "my delivery reference"]){
      assert.equal(m.privateTerms(text),true,text);
      assert.equal(m.topic(text),"",text);
      assert.equal(m.preferredSource(text),null,text);
    }
    for(const text of ["What is a medical record number?", "vehicle registration office hours",
      "Search for rules about registration numbers", "Look up public school ID card designs",
      "Look up my local library's public website"]){
      assert.equal(m.privateTerms(text),false,text);
      assert.ok(m.topic(text),text);
    }
  });
}
