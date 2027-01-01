import {test} from "node:test";
import assert from "node:assert/strict";
import {chromium,webkit} from "playwright-core";
import {Browsers} from "../src/hands/browser.ts";
import {local} from "./audit-rig.ts";
const wk=process.env.WINGMAN_TEST_WEBKIT,engine=wk?webkit:chromium;
const opt={skip:!wk&&!Browsers.here?"No local browser":false,timeout:50000};

test("switching between setup and chat does not retain a theme listener per screen",opt,async t=>{
  const f=await local();
  const b=await engine.launch({headless:true,executablePath:wk||process.env.WINGMAN_CHROMIUM});
  const p=await b.newPage({viewport:{width:1280,height:800},colorScheme:"light",reducedMotion:"reduce"});
  const errors:string[]=[];
  p.on("pageerror",e=>errors.push(e.name));
  t.after(async()=>{await b.close();await f.close();assert.equal(f.starts(),0);assert.deepEqual(errors,[])});
  p.setDefaultTimeout(9000);
  // Observe the active subscriptions. Do not retain a listener or a DOM node.
  await p.addInitScript(`{
    const match=window.matchMedia.bind(window);
    window.__themeListeners=0;
    window.matchMedia=q=>{
      const m=match(q);
      if(q.includes("prefers-color-scheme")){
        const add=m.addEventListener.bind(m),remove=m.removeEventListener.bind(m);
        m.addEventListener=(...args)=>{if(args[0]==="change")window.__themeListeners++;return add(...args)};
        m.removeEventListener=(...args)=>{if(args[0]==="change")window.__themeListeners--;return remove(...args)};
      }
      return m;
    };
  }`);
  await p.route("**/door/knock",r=>r.fulfill({json:{code:"000000",secret:"fake",seconds:300}}));
  await p.route("**/door/wait",r=>r.fulfill({json:{state:"waiting"}}));
  await p.goto("http://127.0.0.1:"+f.port+"/app");
  const door=()=>p.getByText("000 000",{exact:true}).waitFor();
  const read=async()=>{
    assert.equal(await p.locator(".door .ground[aria-hidden=true]").count(),1);
    return p.evaluate(()=>Number((window as any).__themeListeners));
  };
  await door();
  const before=await read();
  await p.getByText("I set up this server myself").click();
  await p.getByPlaceholder("Key of your server").fill("test-local-audit");
  await p.getByRole("button",{name:"Come in"}).click();
  await p.waitForSelector(".desk");
  await p.locator(".cog").click();
  await p.getByRole("button",{name:/^Sign this .* out$/}).click();
  await door();
  const after=await read();
  // Compare only an outer strip. The sign-in contents and static code are excluded.
  const strip=async()=>{
    await p.evaluate(async()=>{
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      for(const image of document.querySelectorAll<HTMLImageElement>(".door .ground img"))await image.decode();
    });
    return p.screenshot({clip:{x:18,y:70,width:75,height:500},animations:"disabled"});
  };
  const day=await strip();
  await p.emulateMedia({colorScheme:"dark"});
  const dark=await strip();
  const updated=await read();
  await p.emulateMedia({colorScheme:"light"});
  const restored=await strip();
  console.log("THEME",JSON.stringify({before,after,updated,day:day.length,dark:dark.length}));
  assert.ok(day.length>500 && dark.length>500);
  assert.ok(!day.equals(dark),"art responds to live theme change");
  assert.ok(day.equals(restored),"same light artwork returns");
  assert.equal(after,before);
  assert.equal(updated,before);
});
