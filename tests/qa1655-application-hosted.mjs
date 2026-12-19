import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import puppeteer from 'puppeteer-core';

async function attachChromeServiceWorker(browser) {
 let lastTargetAttachFailure=null;
 for(let attempt=1;attempt<=3;attempt++) {
  const target=await browser.waitForTarget(t=>t.type()==='service_worker'&&
   t.url().startsWith('chrome-extension://'),{timeout:15000});
  try {
   const worker=await target.worker();
   if(worker)return {target,worker,attempts:attempt};
   if(attempt===3)throw Error('Actual staged MV3 worker unavailable after three verified targets');
  } catch(error) {
   if(!(error instanceof Error) ||
      !error.message.includes('Protocol error (Target.attachToTarget): No target with given id found') ||
      attempt===3)throw error;
   lastTargetAttachFailure=error;
  }
  await new Promise(resolve=>setTimeout(resolve,350));
 }
 throw lastTargetAttachFailure||Error('Actual staged MV3 worker never attached');
}

const application=resolve('application');
const inventory=JSON.parse(readFileSync(resolve(application,'SHA256.json'),'utf8'));
assert.equal(inventory.kind,'QA1072_EXACT_STAGE_APPLICATION_SOURCE');
assert.equal(inventory.applicationBackgroundSHA256,'F279C3022C436CCC6EAC3B14F9E1360EF68A57DA1C06F86B8A58B7EE1FF2E7C4');
for(const [name,digest] of Object.entries(inventory.files)) {
 const actual=createHash('sha256').update(readFileSync(resolve(application,name))).digest('hex').toUpperCase();
 assert.equal(actual,digest,'SOURCE_SHA256_MISMATCH: '+name);
}
assert.equal(Object.keys(inventory.files).length,14);
const manifest=JSON.parse(readFileSync(resolve(application,'manifest.json'),'utf8'));
assert.equal(manifest.manifest_version,3);
assert.equal(manifest.background.service_worker,'background.js');
assert.equal(manifest.version,'1.52.333');
assert.equal(manifest.action.default_popup,'popup.html');
assert.ok(process.env.CHROME_BIN,'Pinned Chrome binary required');
const server=createServer((_req,res)=>{
 res.writeHead(200,{'content-type':'text/html; charset=utf-8'});
 res.end('<!doctype html><html><body id="controlled">QA only, no remote account</body></html>');
});
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',e=>e?bad(e):ok()));
let browser;
const pageErrors=[];
try {
 browser=await puppeteer.launch({
  executablePath:process.env.CHROME_BIN,headless:true,
  args:['--no-first-run','--disable-default-apps',
   '--disable-extensions-except='+application,'--load-extension='+application]
 });
 const browserVersion=await browser.version();
 assert.ok(browserVersion.includes('159.0.8154.107'),browserVersion);
 const {target,worker}=await attachChromeServiceWorker(browser);
 const extensionId=new URL(target.url()).hostname;
 assert.match(extensionId,/^[a-p]{32}$/);
 assert.ok(worker,'Actual staged extension MV3 worker unavailable');
 const workerManifest=await worker.evaluate(()=>chrome.runtime.getManifest());
 assert.equal(workerManifest.version,'1.52.333');
 const testPage=await browser.newPage();
 testPage.on('pageerror',e=>pageErrors.push('controlled:'+String(e)));
 await testPage.goto('http://127.0.0.1:'+server.address().port+'/',
  {waitUntil:'domcontentloaded'});
 assert.equal(await testPage.$eval('#controlled',el=>el.textContent),
  'QA only, no remote account');
 const popup=await browser.newPage();
 popup.on('pageerror',e=>pageErrors.push('popup:'+String(e)));
 const response=await popup.goto('chrome-extension://'+extensionId+'/popup.html',
  {waitUntil:'load'});
 assert.equal(response.status(),200);
 assert.ok(await popup.$eval('body',el=>el.textContent.trim().length>30));
 assert.equal(await popup.evaluate(()=>chrome.runtime.id),extensionId);
 const data=await popup.evaluate(()=>chrome.storage.local.get(
  ['automationState','automationUserStop','automationRunEpoch']));
 assert.ok(data&&typeof data==='object');
 const state=data.automationState;
 if(state&&typeof state==='object') {
  assert.notEqual(state.phase,'SUBMITTING');
  assert.notEqual(state.phase,'WAITING');
  assert.notEqual(state.status,'RUNNING');
 }
 const health=await browser.newPage();
 health.on('pageerror',e=>pageErrors.push('health:'+String(e)));
 const healthResponse=await health.goto('chrome-extension://'+extensionId+'/health.html',
  {waitUntil:'load'});
 assert.equal(healthResponse.status(),200);
 assert.ok(await health.$eval('body',el=>el.textContent.trim().length>5));
 assert.deepEqual(pageErrors,[],'Unexpected real application popup/health JS error');
 console.log(JSON.stringify({
  qualification:'ACTUAL_STAGED_APPLICATION_MV3_BROWSER_LOAD_NO_SIGNED_IN_SEND',
  applicationSourceSHA256:inventory.applicationBackgroundSHA256,
  applicationFilesVerified:14,applicationVersion:manifest.version,
  chrome:browserVersion,extensionId,
  actualServiceWorkerAttached:true,actualPopupRendered:true,
  actualHealthRendered:true,controlledPageAccessible:true,
  freshStorageStateRead:true,renderErrors:pageErrors,
  authenticatedPhysicalSends:0,mixedRepeatCycles:0,
  QA132:'CRITICAL_OPEN',G17:'BLOCKED',G18:'BLOCKED',release:'BLOCKED'
 }));
} finally {
 await browser?.close();
 await new Promise((ok,bad)=>server.close(e=>e?bad(e):ok()));
}
