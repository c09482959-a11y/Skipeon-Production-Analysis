import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import puppeteer from 'puppeteer-core';

// Native lifecycle test only. No ChatGPT pages, no queue creation,
// no automation Starts, no physical Send, and no Production profile.
const application=resolve('application');
const sourceSHA256=createHash('sha256')
 .update(readFileSync(resolve(application,'background.js')))
 .digest('hex').toUpperCase();
assert.equal(sourceSHA256,'FD190B56C68C972B1B5DC7EE52CAC023B8958A0A68D122822CF6E848C83444DE');
assert.ok(process.env.CHROME_BIN,'Pinned Windows Chrome for Testing binary required');
const nonceKey='__skipeon_qualification_only_mv3_worker_restart';
const isWorker=t=>t.type()==='service_worker' &&
 t.url().startsWith('chrome-extension://');
const delay=ms=>new Promise(ok=>setTimeout(ok,ms));
let browser,cdp;
try {
 browser=await puppeteer.launch({
  executablePath:process.env.CHROME_BIN,headless:true,
  args:['--no-first-run','--disable-default-apps',
   '--disable-extensions-except='+application,
   '--load-extension='+application]
 });
 const version=await browser.version();
 assert.match(version,/159\.0\.8154\.107/);
 const firstTarget=await browser.waitForTarget(isWorker,{timeout:45000});
 const controlPage=(await browser.pages())[0]??await browser.newPage();
 const firstWorker=await firstTarget.worker();
 assert.ok(firstWorker,'native MV3 initial worker not attached');
 const first=await firstWorker.evaluate(async key=>{
  const original=await chrome.storage.local.get([
   'automationState','automationRunEpoch','automationUserStop',
   'isRunning','skipeonStopPriorityIntentV1'
  ]);
  if(Object.keys(original).length)
   throw Error('CANNOT_QUALIFY_NONEMPTY_OWNED_AUTOMATION_STATE');
  const receipt={schema:'QUALIFICATION_ONLY_NOT_AUTOMATION',
   nonce:'fixed-nonsecret-qualification-lifecycle',
   source:'MV3_SESSION_ONLY',neverDispatch:true};
  const tabs=(await chrome.tabs.query({})).map(t=>t.id).sort();
  await chrome.storage.session.set({[key]:receipt});
  const confirmation=(await chrome.storage.session.get(key))[key];
  const receiptFields=Object.keys(receipt).sort();
  if(!confirmation || typeof confirmation!=='object' ||
     Array.isArray(confirmation) ||
     Object.keys(confirmation).length!==receiptFields.length ||
     receiptFields.some(k=>!Object.hasOwn(confirmation,k) ||
      confirmation[k]!==receipt[k]))
   throw Error('NATIVE_SESSION_RECEIPT_FIELDS_NOT_COMMITTED');
  return {extensionId:chrome.runtime.id,
   extensionScope:chrome.runtime.getURL('/'),
   original:JSON.stringify(original),receipt:JSON.stringify(receiptFields.map(k=>[k,receipt[k]])),
   tabIds:tabs,localAutomationKeys:Object.keys(original)};
 },nonceKey);
 assert.match(first.extensionId,/^[a-p]{32}$/);
 cdp=await controlPage.createCDPSession();
 const timeline=[];
 cdp.on('ServiceWorker.workerVersionUpdated',data=>{
  for(const v of data?.versions??[]){
   if(v.scriptURL?.startsWith('chrome-extension://') &&
      v.scriptURL.includes(first.extensionId))
    timeline.push({versionId:v.versionId,status:v.status,
     runningStatus:v.runningStatus});
  }
 });
 await cdp.send('ServiceWorker.enable');
 await cdp.send('ServiceWorker.stopAllWorkers');
 let stopped=false;
 for(let n=0;n<60;n++){
  if(timeline.some(e=>e.runningStatus==='stopped') ||
     !browser.targets().some(t=>t===firstTarget)){
   stopped=true;break;
  }
  await delay(150);
 }
 if(!stopped)
  throw Error('MV3_SERVICE_WORKER_STOP_NOT_OBSERVED');
 const beforeStartEventCount=timeline.length;
 await cdp.send('ServiceWorker.startWorker',{scopeURL:first.extensionScope});
 let secondTarget=null;
 for(let n=0;n<40;n++){
  secondTarget=browser.targets().find(isWorker)??null;
  if(secondTarget)break;
  await delay(150);
 }
 if(!secondTarget)throw Error('MV3_SERVICE_WORKER_TARGET_ABSENT_AFTER_RESTART');
 const secondSession=await secondTarget.createCDPSession();
 let after,runningAfterStart=false,debuggerResumeStatus='not-attempted';
 try {
  try {
   await secondSession.send('Runtime.runIfWaitingForDebugger');
   debuggerResumeStatus='command-succeeded';
  } catch (e) {
   debuggerResumeStatus=String(e?.message??e).slice(0,180);
  }
  await secondSession.send('Runtime.enable');
  const stoppedVersionObserved=timeline.some(e=>e.runningStatus==='stopped');
  for(let n=0;n<120;n++){
   runningAfterStart=timeline.slice(beforeStartEventCount)
    .some(e=>e.runningStatus==='running');
   if(runningAfterStart)break;
   await delay(150);
  }
  if(!stoppedVersionObserved || !runningAfterStart){
   console.error('MV3_LIFECYCLE_DIAGNOSTIC',JSON.stringify({
    stopped,stoppedVersionObserved,runningAfterStart,debuggerResumeStatus,
    lifecycleEvents:timeline.slice(-16),
    workerTargets:browser.targets().filter(isWorker).map(t=>t.url())
   }));
   throw Error('MV3_SERVICE_WORKER_RESTART_NOT_INDEPENDENTLY_PROVEN');
  }  const expression=[
   '(async function(){',
   'const key='+JSON.stringify(nonceKey)+';',
   'const saved=(await chrome.storage.session.get(key))[key];',
   "const current=await chrome.storage.local.get(['automationState','automationRunEpoch','automationUserStop','isRunning','skipeonStopPriorityIntentV1']);",
   'const tabIds=(await chrome.tabs.query({})).map(t=>t.id).sort();',
   "const sourceResolverAvailable=typeof resolveTargetTab==='function';",
   'await chrome.storage.session.remove(key);',
   'const cleared=(await chrome.storage.session.get(key))[key]===undefined;',
   'return {receipt:JSON.stringify(Object.keys(saved??{}).sort().map(k=>[k,saved[k]])),canonical:JSON.stringify(current),tabIds,cleared,sourceResolverAvailable};',
   '})()'
  ].join('');
  const response=await secondSession.send('Runtime.evaluate',{
   expression,awaitPromise:true,returnByValue:true
  });
  if(response.exceptionDetails || !response.result ||
     response.result.type!=='object' || !response.result.value)
   throw Error('MV3_RESTARTED_WORKER_RUNTIME_EVALUATION_FAILED:'+
    JSON.stringify(response.exceptionDetails??response.result));
  after=response.result.value;
 } finally {
  await secondSession.detach().catch(()=>{});
 } assert.equal(after.receipt,first.receipt,'SESSION_RECEIPT_LOST_ACROSS_WORKER_RESTART');
 assert.equal(after.canonical,first.original,'CANONICAL_AUTOMATION_STATE_CHANGED');
 assert.deepEqual(after.tabIds,first.tabIds,'PHYSICAL_TAB_INVENTORY_CHANGED');
 assert.equal(after.cleared,true,'QUALIFICATION_SESSION_CLEANUP_FAILED');
 assert.equal(after.sourceResolverAvailable,true,'SOURCE_RESOLVER_MISSING_AFTER_RESTART');
 console.log(JSON.stringify({
  qualification:'SKIPEON_ACTUAL_MV3_NATIVE_SESSION_WORKER_STOP_RESTART_NONRELEASE',
  sourceSHA256,chrome:version,
  workerStopped:true,restartedNewWorkerTarget:secondTarget!==firstTarget,
  restartedWorkerExecutionConfirmed:true,
  sessionReceiptSurvivedNativeWorkerRestart:true,
  canonicalAutomationOwnerUnchanged:true,
  sourceResolverAvailableAfterRestart:true,
  physicalChromeCreates:0,authenticatedSends:0,releaseAuthority:false
 }));
} finally {
 try {await cdp?.detach()}catch{}
 await browser?.close();
}