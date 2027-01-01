import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import puppeteer from 'puppeteer-core';

const application=resolve('application');
const source=readFileSync(resolve(application,'background.js'));
const actualSha=createHash('sha256').update(source).digest('hex').toUpperCase();
const expectedSha='FD190B56C68C972B1B5DC7EE52CAC023B8958A0A68D122822CF6E848C83444DE';
assert.equal(actualSha,expectedSha);
const inventory=JSON.parse(readFileSync(resolve(application,'SHA256.json'),'utf8'));
assert.equal(inventory.applicationBackgroundSHA256,actualSha);
assert.ok(process.env.CHROME_BIN,'Pinned Windows Chrome required');
let browser;
try {
 browser=await puppeteer.launch({
  executablePath:process.env.CHROME_BIN,headless:true,
  args:['--no-first-run','--disable-default-apps',
   '--disable-extensions-except='+application,'--load-extension='+application]
 });
 const version=await browser.version();
 assert.ok(version.includes('159.0.8154.107'),version);
 const target=await browser.waitForTarget(t=>t.type()==='service_worker'&&
  t.url().startsWith('chrome-extension://'),{timeout:45000});
 const worker=await target.worker();
 assert.ok(worker,'MV3 worker unavailable');
 const result=await worker.evaluate(async ()=>{
  const check=(key)=>typeof globalThis[key]==='function';
  const methods=[
   'resolveTargetTab','persistState','exactReadyPostwriteOwner',
   'recoveryOwnerFence','independentlyConfirmClosedTab',
   'durableStateFingerprint'
  ];
  return {
   functionTypes:Object.fromEntries(methods.map(key=>[key,typeof globalThis[key]])),
   globalsThroughLexical:methods.map(key=>{
    try{return [key, typeof eval(key)];} catch{return [key,'unavailable'];}
   }),
   extensionId:chrome.runtime.id,
   manifestVersion:chrome.runtime.getManifest().version,
   nativeTabsGet:typeof chrome.tabs?.get,
   nativeTabsCreate:typeof chrome.tabs?.create,
   nativeTabsQuery:typeof chrome.tabs?.query,
   nativeSessionGet:typeof chrome.storage?.session?.get,
   nativeSessionSet:typeof chrome.storage?.session?.set,
   nativeLocalGet:typeof chrome.storage?.local?.get,
   nativeLockRequest:typeof navigator.locks?.request,
   localKeyCount:Object.keys(await chrome.storage.local.get(null)).length
  };
 });
 assert.match(result.extensionId,/^[a-p]{32}$/);
 assert.equal(result.manifestVersion,'1.52.333');
 assert.equal(result.nativeTabsGet,'function');
 assert.equal(result.nativeTabsCreate,'function');
 assert.equal(result.nativeTabsQuery,'function');
 assert.equal(result.nativeSessionGet,'function');
 assert.equal(result.nativeSessionSet,'function');
 assert.equal(result.nativeLocalGet,'function');
 assert.equal(result.nativeLockRequest,'function');
 assert.ok(result.localKeyCount>=0);
 console.log(JSON.stringify({
  qualification:'ACTUAL_SOURCE_MV3_RECOVERY_ENTRYPOINT_READONLY_API_PROBE',
  applicationSourceSHA256:actualSha,chrome:version,...result,
  physicalChromeCreates:0,authenticatedPhysicalSends:0,
  releaseAuthority:false
 }));
} finally {await browser?.close()}