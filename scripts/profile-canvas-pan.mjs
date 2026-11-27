// Diagnostic only: temporary Chrome profile, viewport gestures, and optional identical-result JSON caching. Does not edit canvas source.
import fs from 'node:fs/promises';
import puppeteer from 'puppeteer-core';
import os from 'node:os';
import path from 'node:path';
const output = await fs.mkdtemp(path.join(os.tmpdir(), 'spark-canvas-profile-'));
const url = process.argv[2] ?? 'http://127.0.0.1:4317/';
const browser=await puppeteer.launch({executablePath:process.env.SPARK_CANVAS_CHROME_PATH ?? process.env.VV_CANVAS_CHROME_PATH ?? process.env.CANVAS_VV_CANVAS_CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true,args:['--no-first-run','--disable-background-timer-throttling','--disable-renderer-backgrounding'],defaultViewport:{width:1280,height:850,deviceScaleFactor:1}});
try{
 const page=await browser.newPage();const issues=[];page.on('pageerror',e=>issues.push(String(e)));
 await page.evaluateOnNewDocument(()=>{
  const native=JSON.stringify;const cache=new Map();const sample={calls:0,ms:0,chars:0,hits:0,srcdoc:0,frameTimes:[],longTasks:[],cache:false,running:false};window.__canvasProfile=sample;
  JSON.stringify=function(value,replacer,space){const keys=value&&typeof value==='object'&&!Array.isArray(value)?Object.keys(value):[];const dependency=typeof value?.[keys[0]]==='string'&&keys[0]?.endsWith('.dc.html')&&!replacer&&!space;if(!dependency)return native.call(this,value,replacer,space);const at=performance.now();let result;const hit=sample.cache&&cache.get(keys[0]);if(hit&&keys.length===hit.keys.length&&keys.every((k,i)=>k===hit.keys[i]&&value[k]===hit.values[i])){result=hit.result;sample.hits++;}else{result=native.call(this,value,replacer,space);if(sample.cache)cache.set(keys[0],{keys,values:keys.map(k=>value[k]),result});}if(sample.running){sample.calls++;sample.ms+=performance.now()-at;sample.chars+=result.length;}return result;};
  const nativeAttribute=Element.prototype.setAttribute;Element.prototype.setAttribute=function(name,value){if(sample.running&&this.tagName==='IFRAME'&&name.toLowerCase()==='srcdoc')sample.srcdoc++;return nativeAttribute.call(this,name,value);};
  const desc=Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype,'srcdoc');Object.defineProperty(HTMLIFrameElement.prototype,'srcdoc',{...desc,set(value){if(sample.running)sample.srcdoc++;return desc.set.call(this,value);}});
  new PerformanceObserver(list=>{if(sample.running)sample.longTasks.push(...list.getEntries().map(e=>e.duration));}).observe({entryTypes:['longtask']});
  let previous;function tick(at){if(sample.running&&previous)sample.frameTimes.push(at-previous);previous=at;requestAnimationFrame(tick);}requestAnimationFrame(tick);
 });
 await page.goto(url,{waitUntil:'domcontentloaded',timeout:60000});
 await page.waitForFunction(()=>document.querySelectorAll('iframe').length>0,{timeout:60000});
 await new Promise(r=>setTimeout(r,2500));
 const initial=await page.evaluate(()=>({boardShells:document.querySelectorAll('.spark-dc-board').length,iframes:document.querySelectorAll('iframe').length,world:document.querySelector('.spark-dc-world').style.transform,errors:[...document.querySelectorAll('.spark-dc-runtime-error')].map(x=>x.textContent),stage:{w:document.querySelector('.spark-dc-stage').clientWidth,h:document.querySelector('.spark-dc-stage').clientHeight},frameSrcdocChars:[...document.querySelectorAll('iframe')].map(x=>x.srcdoc.length)}));
 console.log(JSON.stringify({initial}));
 await page.keyboard.press('h');
 const cdp=await page.createCDPSession();const results=[];
 async function run(name,cache,trace=false,amplitude=100){
  await page.evaluate(cache=>{const s=window.__canvasProfile;Object.assign(s,{calls:0,ms:0,chars:0,hits:0,srcdoc:0,frameTimes:[],longTasks:[],cache,running:true});},cache);
  if(trace)await page.tracing.start({path:path.join(output,'pan-trace.json'),categories:['devtools.timeline','v8.execute','disabled-by-default-devtools.timeline']});
  const started=performance.now();await cdp.send('Input.dispatchMouseEvent',{type:'mousePressed',x:650,y:460,button:'left',buttons:1,clickCount:1});
  const jobs=[];for(let i=1;i<=120;i++){jobs.push(cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:650+amplitude*Math.sin(i/120*Math.PI*2),y:460+Math.min(300,amplitude*.8)*Math.sin(i/120*Math.PI*4),button:'left',buttons:1}));await new Promise(r=>setTimeout(r,16));}
  await Promise.all(jobs);await cdp.send('Input.dispatchMouseEvent',{type:'mouseReleased',x:650,y:460,button:'left',buttons:0,clickCount:1});
  const elapsed=performance.now()-started;await new Promise(r=>setTimeout(r,250));
  if(trace)await page.tracing.stop();
  const metrics=await page.evaluate(()=>{const s=window.__canvasProfile;s.running=false;const sorted=[...s.frameTimes].sort((a,b)=>a-b);const quantile=p=>sorted[Math.min(sorted.length-1,Math.floor(sorted.length*p))];return{calls:s.calls,serializationMs:s.ms,serializedMiB:s.chars/1024/1024,cacheHits:s.hits,srcdocAssignments:s.srcdoc,frames:sorted.length,frameMedianMs:quantile(.5),frameP95Ms:quantile(.95),frameMaxMs:Math.max(...sorted),framesOver33:sorted.filter(t=>t>33.4).length,longTasks:s.longTasks.length,longTaskMs:s.longTasks.reduce((a,b)=>a+b,0),longTaskMax:Math.max(0,...s.longTasks),world:document.querySelector('.spark-dc-world').style.transform,iframes:document.querySelectorAll('iframe').length};});
  const result={name,elapsedMs:elapsed,...metrics};results.push(result);console.log(JSON.stringify(result));
 }
 await run('overview-original',false,true);
 await new Promise(r=>setTimeout(r,1000));await run('overview-diagnostic-json-cache',true);
 await new Promise(r=>setTimeout(r,700));await run('overview-cross-board-original',false,false,400);
 await new Promise(r=>setTimeout(r,700));await run('overview-cross-board-diagnostic-json-cache',true,false,400);
 await page.keyboard.down('Shift');await page.keyboard.press('0');await page.keyboard.up('Shift');await new Promise(r=>setTimeout(r,1500));
 await run('100-percent-original',false);
 await new Promise(r=>setTimeout(r,700));await run('100-percent-diagnostic-json-cache',true);
 const record={initial,results,issues};await fs.writeFile(path.join(output,'results.json'),JSON.stringify(record,null,2));
 console.log(`Profile artifacts: ${output}`);
}finally{await browser.close();}
