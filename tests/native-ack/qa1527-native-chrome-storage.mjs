import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import puppeteer from 'puppeteer-core';

// Source-exact, non-dispatching Chrome MV3 storage owner proof. Clean browser
// and test-owned inert STOPPED state only. No ChatGPT traffic or real Send.
const application=resolve('application');
const expected='AD7F8B3E8E575479DB446E79AEB38E215A9FF98DFAA0368214075A0F2D579460';
const actual=createHash('sha256').update(readFileSync(resolve(application,'background.js'))).digest('hex').toUpperCase();
assert.equal(actual,expected,'NATIVE_ACK_WRONG_SOURCE_SHA');
assert.ok(process.env.CHROME_BIN,'Pinned Chrome for Testing executable required');
let browser;
try {
 browser=await puppeteer.launch({
  executablePath:process.env.CHROME_BIN,
  headless:true,
  args:['--no-first-run','--disable-default-apps',
   '--disable-extensions-except='+application,'--load-extension='+application]
 });
 const browserVersion=await browser.version();
 assert.ok(browserVersion.includes('159.0.8154.107'),browserVersion);
 const target=await browser.waitForTarget(t=>t.type()==='service_worker' &&
  t.url().startsWith('chrome-extension://'),{timeout:45000});
 const worker=await target.worker();
 assert.ok(worker,'Actual MV3 worker unavailable');
 const version=await worker.evaluate(()=>chrome.runtime.getManifest().version);
 assert.equal(version,'1.52.333');
 const functionAvailable=await worker.evaluate(()=>
  typeof exactReadyPostwriteOwner==='function' &&
  typeof sameDurableSerializedOwners==='function' &&
  typeof durableStateFingerprint==='function');
 assert.equal(functionAvailable,true,'Exact application postwrite function missing from worker');
 const next={
  status:'STOPPED',phase:'STOPPED',runEpoch:'qa1527-inert-owner-1',
  tabId:null,targetUrl:'https://chatgpt.com/',
  queue:['unused-test-value-1','unused-test-value-2'],
  sourceSequence:['unused-test-value-1','unused-test-value-2'],
  repeatSequence:['unused-test-value-1','unused-test-value-2'],
  currentMessage:null,sendAttempt:0,submissionClickLatchedAt:null
 };
 const cases=[
  ['full native owner positive','valid',true],
  ['durable local Stop denies','localStop',false],
  ['priority Stop intent denies','priorityStop',false],
  ['emergency session Stop denies','sessionStop',false],
  ['different native epoch denies','epochTakeover',false],
  ['different native queue tail denies','queueChanged',false],
  ['different native currentMessage denies','promptChanged',false],
  ['missing local priority tombstone denies','missingPriority',false],
  ['missing emergency session tombstone denies','missingSession',false],
  ['already revoked in-memory owner denies','memoryRevoked',false]
 ];
 const results=[];
 for(const [name,mode,expectedResult] of cases){
  const observed=await worker.evaluate(async({next,mode})=>{
   // Explicit isRunning:false and STOPPED state prevent test-owned
   // synthetic keys from being interpreted as a dispatchable queue.
   const stored=structuredClone(next);
   const local={
    automationState:stored,automationRunEpoch:next.runEpoch,
    automationUserStop:false,skipeonStopPriorityIntentV1:null,isRunning:false
   };
   await chrome.storage.local.set(local);
   await chrome.storage.session.set({skipeonStopRecoveryFenceV1:null});
   if(mode==='localStop') await chrome.storage.local.set({automationUserStop:true});
   if(mode==='priorityStop')await chrome.storage.local.set({skipeonStopPriorityIntentV1:{stop:true}});
   if(mode==='sessionStop')await chrome.storage.session.set({skipeonStopRecoveryFenceV1:{stop:true}});
   if(mode==='epochTakeover')await chrome.storage.local.set({automationRunEpoch:'another-inert-run'});
   if(mode==='queueChanged')await chrome.storage.local.set({automationState:{...stored,queue:['unused-test-value-1','changed-tail']}});
   if(mode==='promptChanged')await chrome.storage.local.set({automationState:{...stored,currentMessage:'changed'}});
   if(mode==='missingPriority')await chrome.storage.local.remove('skipeonStopPriorityIntentV1');
   if(mode==='missingSession')await chrome.storage.session.remove('skipeonStopRecoveryFenceV1');
   const safe=await exactReadyPostwriteOwner(next,()=>mode!=='memoryRevoked');
   return {allowed:safe,chromeVersion:chrome.runtime.getManifest().version};
  },{next,mode});
  assert.equal(observed.allowed,expectedResult,
   'QA1527_NATIVE_OWNER_PROOF '+name);
  assert.equal(observed.chromeVersion,'1.52.333');
  results.push({name,pass:true,allowed:observed.allowed});
 }
 // Explicitly zero out this clean, test-owned profile before browser close.
 const cleared=await worker.evaluate(async()=>{
  await chrome.storage.session.clear();
  await chrome.storage.local.clear();
  return true;
 });
 assert.equal(cleared,true);
 console.log('QA1527_REAL_NATIVE_CHROME_POSTWRITE_OWNER '+JSON.stringify({
  sourceSHA256:actual,browser:browserVersion,workerActual:true,
  actualChromeLocalAndSessionStorage:true,resultsCount:results.length,
  allPass:results.every(x=>x.pass),chromeStorageCleared:true,
  tests:results.map(({name,allowed})=>({name,allowed})),
  userChromeProfileTouched:false,physicalSignedInSends:0,
  noSyntheticSendsCredited:true,installation:false,release:'BLOCKED'
 }));
} finally {
 await browser?.close();
}
