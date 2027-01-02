import assert from "node:assert/strict";
import {test} from "node:test";
import {nightWords} from "../src/core/night.ts";
import {deskWords} from "../src/core/desk.ts";
import {route} from "../src/core/router.ts";

test("short replies still use the preceding offer, list or file", () => {
  assert.equal(nightWords("do both"), null);
  assert.deepEqual(nightWords("do both", {offered:true}), {do:"take"});
  assert.deepEqual(nightWords("start now", {just:true}), {do:"start"});
  assert.deepEqual(nightWords("drop that", {just:true, listed:["recipe"]}), {do:"drop",which:""});
  assert.equal(deskWords("open the second one"),null);
  assert.deepEqual(deskWords("open the second one", {shown:["Sketch","Overview"]}),{do:"open",what:"Overview",shown:1});
  assert.deepEqual(deskWords("Open: Plans", {shown:["Plans"]}),{do:"open",what:"Plans",shown:0});
  assert.deepEqual(deskWords("lock the screen", {here:true}),{do:"lock"});
});
test("morning, overnight, withdrawing keep-awake and machine precedence survive routing", () => {
  for(const said of ["Rise and shine","I’m up","I am awake","morning"]) assert.deepEqual(nightWords(said,{on:true}),{do:"end",good:true},said);
  assert.deepEqual(nightWords("what happened while I slept",{news:true}),{do:"told"});
  for(const said of ["work on this before I get up","work on this while I am in bed","work on this overnight","work on this while we sleep"]) assert.equal(nightWords(said)?.do,"add",said);
  assert.deepEqual(nightWords("stop keeping my PC on"),{do:"awake",on:false,which:"pc"});
  for(const host of ["my Mac studio","my PC","the Windows machine","this laptop","my desktop computer"]) {
    assert.deepEqual(deskWords("lock "+host),{do:"lock"},host);
    assert.equal(route("open Notes on "+host,{night:{}}).lane,"desk",host);
    assert.equal(route("work on this on "+host+" overnight",{night:{}}).lane,"night",host);
  }
});
