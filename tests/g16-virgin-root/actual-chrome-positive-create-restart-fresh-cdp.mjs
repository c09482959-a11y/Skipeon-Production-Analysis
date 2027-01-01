'use strict';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import vm from 'node:vm';
import puppeteer from 'puppeteer-core';

// Nonrelease: execute the exact resolver body inside a synthetic controller,
// but use a fresh real Chrome MV3 worker for physical tab and session APIs.
// The extension's actual local automationState/isRunning/Stop keys NEVER change.
// This does not prove actual signed-in Start, Send or complete application recovery.
const application=resolve('application');
const source=readFileSync(resolve(application,'background.js'),'utf8');
const sha=createHash('sha256').update(source).digest('hex').toUpperCase();
assert.equal(sha,'FD190B56C68C972B1B5DC7EE52CAC023B8958A0A68D122822CF6E848C83444DE');
const start=source.indexOf('async function resolveTargetTab(');
const end=source.indexOf('\n}',start);
assert.ok(start>0 && end>start,'Exact production resolver boundaries');
const unit=source.slice(start,end+2);
assert.ok(unit.includes('chrome.tabs.create({'),'Original one-time physical Create call missing');
assert.ok(unit.includes('skipeon-tab-recreation-physical-receipt-v1'),'Original receipt key missing');
assert.ok(process.env.CHROME_BIN,'Pinned Windows Chrome binary required');

const root='https://chatgpt.com/';
const sessionKey='skipeon-tab-recreation-physical-receipt-v1';
const stopFenceKey='skipeonStopRecoveryFenceV1';
const toClone=value=>structuredClone(value);
let currentStage='initialization';
const startedAt=Date.now();
const checkpoint=(stage)=>{
 currentStage=stage;
 console.log('G16_STAGE_CHECKPOINT',JSON.stringify({
  stage,elapsedMs:Date.now()-startedAt
 }));
};
const absoluteTrialDeadline=setTimeout(()=>{
 console.error('G16_NATIVE_TRIAL_BOUNDED_TIMEOUT',JSON.stringify({
  stage:currentStage,elapsedMs:Date.now()-startedAt
 }));
 process.exit(124);
},105000);
absoluteTrialDeadline.unref();
let browser,worker,resumedSession=null;
const counts={physicalCreates:0,physicalRemoves:0,localSimulatedCommits:0,
 sessionNativeWrites:0,lockAcquisitions:0};
let createdTab=null,initialChromeTabs=null;
try {
 browser=await puppeteer.launch({
  executablePath:process.env.CHROME_BIN,headless:true,
  args:['--no-first-run','--disable-default-apps',
   '--disable-extensions-except='+application,'--load-extension='+application,
   '--host-resolver-rules=MAP chatgpt.com ~NOTFOUND']
 });
 const chromeVersion=await browser.version();
 assert.match(chromeVersion,/159\.0\.8154\.107/);
 const target=await browser.waitForTarget(t=>t.type()==='service_worker'&&
   t.url().startsWith('chrome-extension://'),{timeout:45000});
 worker=await target.worker();
 assert.ok(worker,'The real Chrome MV3 worker is required');
 const getNativeLocal=()=>worker.evaluate(()=>chrome.storage.local.get([
  'automationState','isRunning','automationUserStop','automationRunEpoch',
  'skipeonStopPriorityIntentV1'
 ]));
 const before=await getNativeLocal();
 assert.deepEqual(Object.keys(before),[],'Requires pristine, signed-out Chrome profile');
 initialChromeTabs=await worker.evaluate(()=>chrome.tabs.query({}));
 // Real session storage is used; no source owner or run is installed.
 await worker.evaluate(key=>chrome.storage.session.set({[key]:null}),stopFenceKey);
 const state={status:'RUNNING',phase:'READY',runEpoch:'isolated-owner-only',
   tabId:987654321,targetUrl:root,queue:['QUALIFICATION-NEVER-SEND'],
   sendAttempt:0,updatedAt:100};
 const canonical={owner:toClone(state),runEpoch:state.runEpoch,
   stopped:false,isRunning:true,priority:null};
 const native={
  local:{
   get:async()=>({
    automationState:toClone(canonical.owner),
    automationRunEpoch:canonical.runEpoch,
    automationUserStop:canonical.stopped,
    isRunning:canonical.isRunning,
    skipeonStopPriorityIntentV1:canonical.priority
   })
  },
  session:{
   get:async key=>worker.evaluate(key=>chrome.storage.session.get(key),key),
   set:async data=>{
    counts.sessionNativeWrites++;
    return worker.evaluate(data=>chrome.storage.session.set(data),data);
   }
  }
 };
 const nativeTabs={
  create:async opts=>{
   assert.equal(opts.url,root,'Exact virgin new-chat URL only');
   assert.equal(opts.active,false,'Only inactive physical Create permitted');
   counts.physicalCreates++;
   const tab=await worker.evaluate(opts=>chrome.tabs.create(opts),opts);
   createdTab=tab;
   return tab;
  },
  get:async id=>worker.evaluate(id=>chrome.tabs.get(id),id),
  query:async ()=>worker.evaluate(()=>chrome.tabs.query({}))
 };
 const normalize=s=>{
  if(typeof s!=='string')return null;
  try {const u=new URL(s);
   return u.origin==='https://chatgpt.com' && u.pathname==='/'?root:null;
  }catch{return null}
 };
 const ownerFence=s=>{
  const snapshot=JSON.stringify(s);
  return ()=>JSON.stringify(s)===snapshot;
 };
 let held=false;
 const context={
  console,Date,URL,
  AUTOMATION_STATE_KEY:'automationState',
  AUTOMATION_STOP_KEY:'automationUserStop',
  AUTOMATION_EPOCH_KEY:'automationRunEpoch',
  lockedTabId:null,
  normalizeChatTargetUrl:normalize,
  sameDurableSerializedOwners:(a,b)=>a===b,
  durableStateFingerprint:(s,running)=>JSON.stringify([Boolean(running),s]),
  recoveryOwnerFence:ownerFence,
  repairRecordedFirstSendTabBinding:async()=>false,
  findTargetChatTab:async()=>null,
  stableChatTabRoute:tab=>tab&&tab.incognito!==true&&
     normalize(tab.url??tab.pendingUrl)===root,
  reconcileObservedChatTarget:(_state,url)=>normalize(url)===root,
  independentlyConfirmClosedTab:async id=>{
   try {await nativeTabs.get(id);return false}
   catch(e){return /No tab with id/i.test(String(e?.message??e))}
  },
  readAutomationTabWithDeadline:async id=>{
   // Native Chrome Create can return a pending navigation.
   for(let attempt=0;attempt<25;attempt++){
    let tab=null;
    try{tab=await nativeTabs.get(id)}catch(e){throw e}
    if(tab?.url===root && (!tab.pendingUrl || tab.pendingUrl===root))
     return tab;
    if(tab?.url && tab.url!==root && tab.url!=='about:blank' &&
      tab.pendingUrl!==root)return tab;
    await new Promise(ok=>setTimeout(ok,100));
   }
   return nativeTabs.get(id);
  },
  exactReadyPostwriteOwner:async (next,stillOwned)=>{
   const local=await native.local.get();
   const stop=await native.session.get(stopFenceKey);
   return !held && stillOwned() && local.isRunning===true &&
    local.automationUserStop===false &&
    local.skipeonStopPriorityIntentV1===null &&
    local.automationRunEpoch===next.runEpoch &&
    JSON.stringify(local.automationState)===JSON.stringify(next) &&
    stop[stopFenceKey]===null;
  },
  persistState:async (next,running,_queueStopProof,admission)=>{
   if(held || !running || canonical.stopped || canonical.priority!==null)
    return false;
   if(admission?.expectedOwnerFingerprint &&
      admission.expectedOwnerFingerprint!==
       JSON.stringify([true,canonical.owner]))return false;
   counts.localSimulatedCommits++;
   canonical.owner=toClone(next);
   return true;
  },
  crypto:{randomUUID:()=> '11111111-1111-4111-8111-111111111111'},
  navigator:{locks:{request:async (name,options,callback)=>{
   assert.equal(name,'skipeon-tab-recovery-v1');
   assert.equal(options.mode,'exclusive');
   counts.lockAcquisitions++;
   return callback({name,mode:'exclusive'});
  }}},
  chrome:{tabs:nativeTabs,storage:native}
 };
 vm.createContext(context);
 vm.runInContext(unit,context,{filename:'exact-candidate-background-resolveTargetTab.js'});
 checkpoint('FIRST_SOURCE_RESOLVER_BEGIN');
 const result=await context.resolveTargetTab(state);
 if(result===null)
  throw Error('NO_NATIVE_FIRST_CREATE_AND_BIND_REQUIRES_SPEC_ADJUDICATION:'+JSON.stringify({
   counts,canonicalOwner:canonical.owner,
   sessionReceipt:await native.session.get(sessionKey),
   physicalTab:createdTab?.id?await nativeTabs.get(createdTab.id):null
  }));
 assert.equal(counts.physicalCreates,1);
 assert.equal(counts.localSimulatedCommits,2);
 assert.equal(counts.sessionNativeWrites,1);
 assert.equal(result.id,createdTab.id);
 assert.equal(state.tabId,createdTab.id);
 assert.equal(state.tabRecreationPending,null);
 assert.equal(canonical.owner.tabId,createdTab.id);
 assert.equal(canonical.owner.tabRecreationPending,null);
 const receipt=(await native.session.get(sessionKey))[sessionKey];
 assert.equal(receipt.createdTabId,createdTab.id);
 assert.equal(receipt.windowId,createdTab.windowId);
 assert.equal(receipt.originalTabId,987654321);
 assert.equal(receipt.targetUrl,root);
 assert.equal(receipt.reservationNonce,'11111111-1111-4111-8111-111111111111');
 assert.equal(result.windowId,createdTab.windowId);
 // Native worker stop/restart with the exact already-created Chrome tab.
 // The synthetic canonical owner remains in Node VM; nothing starts inside
 // the extension or permits a real Send.
 checkpoint('NATIVE_WORKER_EXTENSION_SCOPE_READ_BEGIN');
 const extensionScope=await worker.evaluate(()=>chrome.runtime.getURL('/'));
 const extensionId=await worker.evaluate(()=>chrome.runtime.id);
 checkpoint('CHROME_DEBUG_CONTROL_PAGE_BEGIN');
 const page=(await browser.pages())[0]??await browser.newPage();
 checkpoint('CDP_CONTROL_SESSION_ATTACH_BEGIN');
 const cdp=await page.createCDPSession();
 const timeline=[];
 cdp.on('ServiceWorker.workerVersionUpdated',data=>{
  for(const v of data?.versions??[])
   if(v.scriptURL?.includes(extensionId))
    timeline.push({status:v.status,runningStatus:v.runningStatus});
 });
 try{
 checkpoint('CDP_SERVICE_WORKER_ENABLE_BEGIN');
  await cdp.send('ServiceWorker.enable');
 checkpoint('CDP_STOP_ALL_WORKERS_BEGIN');
  await cdp.send('ServiceWorker.stopAllWorkers');
  let stopped=false;
  for(let n=0;n<60;n++){
   stopped=timeline.some(e=>e.runningStatus==='stopped') ||
    !browser.targets().some(t=>t===target);
   if(stopped)break;
   await new Promise(ok=>setTimeout(ok,150));
  }
  if(!stopped)throw Error('NATIVE_WORKER_STOP_NOT_CONFIRMED');
  const eventCount=timeline.length;
 checkpoint('CDP_START_WORKER_BEGIN');
  await cdp.send('ServiceWorker.startWorker',{scopeURL:extensionScope});
  const isOurWorker=t=>t.type()==='service_worker'&&
   t.url().startsWith('chrome-extension://')&&t.url().includes(extensionId);
  let resumedTarget=null;
  for(let n=0;n<40;n++){
   resumedTarget=browser.targets().find(isOurWorker)??null;
   if(resumedTarget)break;
   await new Promise(ok=>setTimeout(ok,150));
  }
  if(!resumedTarget)throw Error('RESTARTED_WORKER_TARGET_NOT_FOUND');
 checkpoint('CDP_RESTART_TARGET_ATTACH_BEGIN');
  const attached=await resumedTarget.createCDPSession();
   resumedSession=attached;
  try{
 checkpoint('CDP_RELEASE_DEBUGGER_PAUSE_BEGIN');
   await attached.send('Runtime.runIfWaitingForDebugger').catch(()=>{});
 checkpoint('CDP_ENABLE_RESTARTED_RUNTIME_BEGIN');
   await attached.send('Runtime.enable');
   let running=false;
   for(let n=0;n<120;n++){
    running=timeline.slice(eventCount).some(e=>e.runningStatus==='running');
    if(running)break;
    await new Promise(ok=>setTimeout(ok,150));
   }
   if(!running)throw Error('RESTARTED_WORKER_RUNNING_NOT_OBSERVED:'+
    JSON.stringify(timeline.slice(-12)));
   const code='(async()=>({receipt:(await chrome.storage.session.get('+
    JSON.stringify(sessionKey)+'))['+JSON.stringify(sessionKey)+'],'+
    'tab:await chrome.tabs.get('+JSON.stringify(createdTab.id)+'),'+
    'owner:await chrome.storage.local.get(['+
     '"automationState","automationRunEpoch","automationUserStop","isRunning"])}))()';
 checkpoint('CDP_RESTARTED_RUNTIME_EVALUATE_BEGIN');
   const evaluated=await attached.send('Runtime.evaluate',{
    expression:code,awaitPromise:true,returnByValue:true
   });
   if(evaluated.exceptionDetails||!evaluated.result?.value)
    throw Error('RESTARTED_NATIVE_STORAGE_OR_TAB_READ_FAILED');
   const persisted=evaluated.result.value;
   assert.equal(persisted.receipt.createdTabId,createdTab.id);
   assert.equal(persisted.receipt.windowId,createdTab.windowId);
   assert.equal(persisted.tab.id,createdTab.id);
   assert.deepEqual(Object.keys(persisted.owner),[]);
  } finally { /* Keep fresh CDP session alive through rebind and cleanup. */ }
 checkpoint('PUPPETEER_RESTARTED_WORKER_ATTACH_BEGIN');
  worker={
 evaluate:async (callback,...args)=>{
  if(!resumedSession)throw Error('NATIVE_RESTART_CDP_REQUIRED');
  const expression='('+String(callback)+')('+
   args.map(x=>JSON.stringify(x)).join(',')+')';
  const reply=await resumedSession.send('Runtime.evaluate',{
   expression,awaitPromise:true,returnByValue:true
  });
  if(reply.exceptionDetails||!reply.result)
   throw Error('NATIVE_CDP_BRIDGE_EVAL_FAILED:'+
    JSON.stringify(reply.exceptionDetails??reply.result));
  return reply.result.type==='undefined'?
   undefined:reply.result.value;
 }
};
checkpoint('FRESH_CDP_WORKER_BRIDGE_READY');
  if(!worker)throw Error('RESTARTED_WORKER_API_NOT_ATTACHED');
 checkpoint('RESTARTED_SESSION_RECEIPT_FETCH_BEGIN');
  const receiptAfter=(await native.session.get(sessionKey))[sessionKey];
  assert.equal(receiptAfter.createdTabId,createdTab.id);
 } finally {await cdp.detach().catch(()=>{})}
 checkpoint('SECOND_SOURCE_RESOLVER_BEGIN');
 const again=await context.resolveTargetTab(state);
 assert.equal(counts.physicalCreates,1,'Never create twice after a canonical binding');
 assert.equal(again?.id,createdTab.id,'Existing physical tab stays bound');
 checkpoint('RESTARTED_WORKER_CANONICAL_READ_BEGIN');
 const actualOwner=await getNativeLocal();
 assert.deepEqual(Object.keys(actualOwner),[],'Application owner never installed');
 console.log(JSON.stringify({
  schema:'SKIPEON_SOURCE_EXTRACTED_CHROME_CREATE_RESTART_FRESH_CDP_BRIDGE_NONRELEASE_V1',
  candidateSourceSHA256:sha,chrome:chromeVersion,
  actualChromePhysicalCreate:true,actualChromeSessionReceipt:true,
  sourceExtractedOriginalResolver:true,
  syntheticCanonicalController:true,localCanonicalWritesToExtension:0,
  physicalCreates:counts.physicalCreates,simulatedOwnerWrites:counts.localSimulatedCommits,
  nativeSessionWrites:counts.sessionNativeWrites,
  recoveredPhysicalId:createdTab.id,repeatResolverNoExtraCreate:true,
  nativeWorkerStoppedAndRestartedWithCreatedTab:true,
  nativeSessionReceiptSurvivedRestart:true,
  authenticatedSends:0,productionInstalled:false,
  fullSourceIntegratedPositiveRecoveryProven:false,releaseAuthority:false
 }));
}finally{
 checkpoint('FINAL_CLEANUP_BEGIN');
 if(worker){
  try{await worker.evaluate(key=>chrome.storage.session.remove(key),sessionKey)}catch{}
  try{await worker.evaluate(key=>chrome.storage.session.remove(key),stopFenceKey)}catch{}
  if(createdTab?.id){
   try{await worker.evaluate(id=>chrome.tabs.remove(id),createdTab.id);counts.physicalRemoves++}catch{}
  }
 }
 checkpoint('CHROME_CLOSE_BEGIN');
 try{await resumedSession?.detach()}catch{}
 await browser?.close();
}