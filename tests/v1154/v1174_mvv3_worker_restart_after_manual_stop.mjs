import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import puppeteer from 'puppeteer-core';

const application=resolve('application');
const inventory=JSON.parse(readFileSync(resolve(application,'SHA256.json'),'utf8'));
const repairedPopup='C0FE9C9276A4E512A14F0CE802082FE952499894142A390CF00CAF5F4B1832C5';
assert.equal(inventory.files['popup.js'],repairedPopup);
assert.equal(inventory.applicationBackgroundSHA256,
 'D34A6FCAD6127EFCD067A4825BDAF5867046B266CA07B108506463C94132531A');
for (const [name,digest] of Object.entries(inventory.files)) {
 const actual=createHash('sha256').update(readFileSync(resolve(application,name))).digest('hex').toUpperCase();
 assert.equal(actual,digest,'SOURCE_CHECKOUT_HASH_MISMATCH:'+name);
}
assert.ok(process.env.CHROME_BIN,'Pinned Chrome for Testing required');
let browser;
const pageErrors=[];
try {
 browser=await puppeteer.launch({
  executablePath:process.env.CHROME_BIN,headless:false,
  enableExtensions:true,
  args:['--no-first-run','--disable-default-apps']
 });
 const version=await browser.version();
 assert.ok(version.includes('159.0.8154.107'),version);
 const activePage=await browser.newPage();
 await activePage.goto('about:blank');
 const extension=await browser.installExtension(application);
 const extensionId=extension.id;
 assert.match(extensionId,/^[a-p]{32}$/);
 const workerTarget=await browser.waitForTarget(t=>t.type()==='service_worker'&&
  t.url().startsWith('chrome-extension://'+extensionId+'/'),{timeout:45000});
 assert.equal(workerTarget.type(),'service_worker','Real MV3 service-worker target required');
 const url='chrome-extension://'+extensionId+'/popup.html';

 // A popup HTML page opened as an ordinary browser tab MUST be forbidden
 // from issuing destructive Stop, even though it is inside this extension.
 const unauthorized=await browser.newPage();
 unauthorized.on('pageerror',error=>pageErrors.push('tab:'+String(error)));
 await unauthorized.goto(url,{waitUntil:'load'});
 await unauthorized.waitForSelector('#stop-automation');
 await unauthorized.$eval('#stop-automation',e=>e.click());
 await unauthorized.waitForFunction(()=>{
  const status=document.querySelector('#status-indicator')?.textContent||'';
  return status.includes('Unable to stop automation:');
 },{timeout:15000});
 const rejected=await unauthorized.evaluate(()=>chrome.storage.local.get(
  ['automationState','automationUserStop']));
 assert.notEqual(rejected.automationUserStop,true,
  'Untrusted extension tab must not latch Stop');
 assert.notEqual(rejected.automationState?.status,'STOPPED',
  'Untrusted extension tab must not mutate canonical state');
 await unauthorized.close();

 // Chrome 159 + Puppeteer 26 CDP Extensions.triggerAction emulates an
 // actual toolbar click on the selected active page. This is different
 // from opening popup.html as a tab or calling chrome.action.openPopup().
 // The production trustedPopupControlSender guard is never relaxed.
 await extension.triggerAction(activePage);
 console.log('CDP_GENUINE_TOOLBAR_ACTION_TRIGGERED '+JSON.stringify({
  extensionId,activePage:activePage.url()}));
 const popupTarget=await browser.waitForTarget(t=>
  t.url()===url&&t.type()!=='service_worker',{timeout:16000});
 let realPopup=await popupTarget.asPage();
 assert.ok(realPopup,'Actual toolbar popup target cannot be controlled');
 realPopup.on('pageerror',error=>pageErrors.push('real-popup:'+String(error)));
 await realPopup.waitForSelector('#stop-automation',{timeout:10000});
 await realPopup.$eval('#stop-automation',e=>e.click());
 await realPopup.waitForFunction(()=>{
  const status=document.querySelector('#status-indicator')?.textContent||'';
  return status.includes('Stopped; controller is inert.')||
   status.includes('Unable to stop automation:');
 },{timeout:45000});
 const status=await realPopup.$eval('#status-indicator',e=>e.textContent.trim());
 const stored=await realPopup.evaluate(()=>chrome.storage.local.get([
  'automationState','automationUserStop','skipeonStopPriorityIntentV1',
  'skipeonStoppedUncertainReceiptsV1','isRunning']));
 const summary={
  stopLatch:stored.automationUserStop===true,
  status:stored.automationState?.status||null,
  phase:stored.automationState?.phase||null,
  stopResetVersion:stored.automationState?.stopResetVersion??null,
  inertQueueArray:Array.isArray(stored.automationState?.queue),
  originalNoReplayAnchorPresent:Array.isArray(stored.automationState?.stopHistoricalNoReplayAnchorV1),
  priorityNonceMatched:Boolean(stored.automationState?.stopPriorityIntentNonce&&
   stored.skipeonStopPriorityIntentV1?.nonce===stored.automationState.stopPriorityIntentNonce),
  externalHistoryMatched:JSON.stringify(stored.skipeonStoppedUncertainReceiptsV1)===
   JSON.stringify(stored.automationState?.stopHistoricalNoReplayAnchorV1),
  uiSuccess:status.includes('Stopped; controller is inert.'),
  uiFailure:status.includes('Unable to stop automation:')
 };
 console.log('ACTUAL_TOOLBAR_STOP_PROOF '+JSON.stringify(summary));
 assert.equal(summary.uiSuccess,true,'Actual toolbar Stop UI false error');
 assert.equal(summary.stopLatch,true);
 assert.equal(summary.status,'STOPPED');
 assert.equal(summary.phase,'STOPPED');
 assert.equal(summary.stopResetVersion,4);
 assert.equal(summary.inertQueueArray,true);
 assert.equal(summary.originalNoReplayAnchorPresent,true);
 assert.equal(summary.priorityNonceMatched,true);
 assert.equal(summary.externalHistoryMatched,true);
 assert.notEqual(stored.isRunning,true);
 // The genuine toolbar Stop was already proven. Chrome's second action
 // popup target is not reliably exposed as a controllable Puppeteer Page.
 // Now create a separate READ-ONLY extension document to verify cold-view
 // STOPPED UI from the durable store. This document cannot authorize Stop.
 await realPopup.close();
 const freshPopup=await browser.newPage();
 await freshPopup.goto(url,{waitUntil:'load'});
 freshPopup.on('pageerror',error=>pageErrors.push('reopened-popup:'+String(error)));
 await freshPopup.waitForSelector('#status-indicator',{timeout:10000});
 await freshPopup.waitForFunction(()=>{
  const status=document.querySelector('#status-indicator')?.textContent||'';
  return status.includes('Stopped; controller is inert.');
 },{timeout:20000});
 const reopenedMessage=await freshPopup.$eval('#status-indicator',e=>e.textContent.trim());
 assert.ok(reopenedMessage.includes('pending prompts retained without automatic replay'));
 const reopenedState=await freshPopup.evaluate(()=>chrome.storage.local.get([
  'automationState','automationUserStop','skipeonStopPriorityIntentV1',
  'skipeonStoppedUncertainReceiptsV1','isRunning']));
 assert.equal(reopenedState.automationUserStop,true);
 assert.equal(reopenedState.automationState?.stopResetVersion,4);
 assert.equal(reopenedState.automationState?.status,'STOPPED');
 assert.equal(reopenedState.automationState?.phase,'STOPPED');
 assert.equal(reopenedState.automationState?.stopPriorityIntentNonce,
  stored.automationState.stopPriorityIntentNonce);
 assert.deepEqual(reopenedState.skipeonStoppedUncertainReceiptsV1,
  stored.skipeonStoppedUncertainReceiptsV1);
 assert.equal(reopenedState.isRunning,false);
 console.log('ACTUAL_STOPPED_DOCUMENT_REOPEN_PROOF '+JSON.stringify({
  newReadOnlyExtensionDocument:true,version4StoppedPreserved:true,
  exactPriorityStopNoncePreserved:true,historicalNoReplayProofPreserved:true,
  stoppedStatusTextTruthful:true,physicalSends:0
 }));
 // Test actual MV3 service-worker termination and restart, not full
 // extension reload (V1168 remains red and is separately retained).
 const cdp=await browser.target().createCDPSession();
 const serviceUrl='chrome-extension://'+extensionId+'/';
 await Promise.race([
  freshPopup.evaluate(()=>chrome.runtime.sendMessage({action:'statusProbe'})),
  new Promise((_,reject)=>setTimeout(()=>
   reject(new Error('V1174_INITIAL_WORKER_STATUS_TIMEOUT')),16000))
 ]);
 const oldTarget=(await cdp.send('Target.getTargets')).targetInfos.find(info=>
  info.type==='service_worker'&&info.url.startsWith(serviceUrl));
 assert.ok(oldTarget,'V1174_INITIAL_SERVICE_WORKER_UNAVAILABLE');
 const close=await cdp.send('Target.closeTarget',{targetId:oldTarget.targetId});
 assert.equal(close.success,true);
 // The read-only extension tab is not a trusted popup control sender.
 // Wake the replacement worker through the exact genuine-toolbar path
 // that successfully created the user-owned Stop popup earlier.
 await activePage.bringToFront();
 await extension.triggerAction(activePage);
 const restartToolbarPopup=await browser.waitForTarget(t=>
  t.url()===url&&t.type()!=='service_worker'&&t!==freshPopup.target(),
  {timeout:16000});
 const realRestartToolbarPopup=await restartToolbarPopup.asPage();
 assert.ok(realRestartToolbarPopup,'V1174_RESTART_REAL_TOOLBAR_POPUP_REQUIRED');
 // Only the toolbar-owned popup can use the trusted wake sender path.
 const trustedWake=await realRestartToolbarPopup.evaluate(async()=>{
  const wake=chrome.runtime.sendMessage({action:'statusProbe'})
    .then(response=>({settled:true,response:response??null}))
    .catch(error=>({settled:false,error:String(error)}));
  return Promise.race([wake,new Promise(resolve=>
   setTimeout(()=>resolve({timedOut:true}),5000))]);
 });
 console.log('V1174_TRUSTED_TOOLBAR_COLD_WAKE '+JSON.stringify(trustedWake));
 assert.equal(trustedWake?.timedOut,undefined,
  'V1174_TRUSTED_TOOLBAR_WAKE_TIMEOUT');
 assert.equal(trustedWake?.settled,true,
  'V1174_TRUSTED_TOOLBAR_WAKE_NOT_SETTLED');
 let restarted=null;
 for(let attempt=0;attempt<28;attempt++){
  const targets=(await cdp.send('Target.getTargets')).targetInfos;
  restarted=targets.find(info=>
   info.type==='service_worker'&&info.url.startsWith(serviceUrl)&&
   info.targetId!==oldTarget.targetId);
  if(restarted)break;
  await new Promise(resolve=>setTimeout(resolve,350));
 }
 assert.ok(restarted,'V1174_NEW_SERVICE_WORKER_IDENTITY_NOT_PROVEN');
 const after=await freshPopup.evaluate(()=>chrome.storage.local.get([
  'automationState','automationUserStop','skipeonStopPriorityIntentV1',
  'skipeonStoppedUncertainReceiptsV1','isRunning'
 ]));
 assert.equal(after.automationUserStop,true);
 assert.equal(after.isRunning,false);
 assert.equal(after.automationState?.status,'STOPPED');
 assert.equal(after.automationState?.phase,'STOPPED');
 assert.equal(after.automationState?.stopResetVersion,4);
 assert.deepEqual(after.automationState?.queue,stored.automationState.queue);
 assert.equal(after.automationState?.stopPriorityIntentNonce,
  stored.automationState.stopPriorityIntentNonce);
 assert.deepEqual(after.automationState?.stopHistoricalNoReplayAnchorV1,
  stored.automationState.stopHistoricalNoReplayAnchorV1);
 assert.deepEqual(after.skipeonStoppedUncertainReceiptsV1,
  stored.skipeonStoppedUncertainReceiptsV1);
 assert.equal(after.skipeonStopPriorityIntentV1?.nonce,
  stored.skipeonStopPriorityIntentV1?.nonce);
 await freshPopup.waitForFunction(()=>{
  const value=document.querySelector('#status-indicator')?.textContent||'';
  return value.includes('Stopped; controller is inert.');
 },{timeout:15000});
 console.log('V1174_ACTUAL_MV3_WORKER_RESTART_STOP_NO_REPLAY '+JSON.stringify({
  applicationBackgroundSHA256:inventory.applicationBackgroundSHA256,
  originalToolbarStopProven:true,terminatedOriginalWorker:true,
  verifiedDistinctNewWorker:true,durableStopAfterRestart:true,
  originalQueueAndHistoryPreserved:true,noAutomaticReplay:true,
  signedInChatGPTSends:0,fullReloadV1168StillUnqualified:true
 }));
 await cdp.detach();
 const isActualChatGPTOrigin=(value)=>{
  try {return new URL(value).origin==='https://chatgpt.com';}
  catch (_) {return false;}
 };
 assert.equal(isActualChatGPTOrigin('https://chatgpt.com/'),true);
 assert.equal(isActualChatGPTOrigin('https://chatgpt.com/c/test'),true);
 assert.equal(isActualChatGPTOrigin('https://chatgpt.com.attacker.invalid/'),false);
 assert.equal(isActualChatGPTOrigin('https://chatgpt.com@evil.invalid/'),false);
 assert.equal(isActualChatGPTOrigin('https://chatgpt.com:443/'),true);
 assert.equal(isActualChatGPTOrigin('https://not-chatgpt.com/'),false);
 assert.equal(isActualChatGPTOrigin('chrome-extension://'+extensionId+'/popup.html'),false);
 assert.ok((await browser.pages()).every(p=>!isActualChatGPTOrigin(p.url())),
  'Real live ChatGPT page must not be opened in isolated Stop test');
 assert.deepEqual(pageErrors,[]);
 console.log(JSON.stringify({
  qualification:'ACTUAL_TOOLBAR_POPUP_MANUAL_STOP_V4_AND_UNTRUSTED_TAB_REJECTION',
  applicationBackgroundSHA256:inventory.applicationBackgroundSHA256,
  popupSHA256:repairedPopup,chrome:version,
  ordinaryExtensionTabStopRejected:true,
  realToolbarPopupSenderAuthorized:true,stopVersion4Durable:true,
  protectedHistoryAndPriorityNonceVerified:true,
  liveAuthenticatedChatGPTSends:0,
  QA132:'CRITICAL_OPEN',G17:'BLOCKED',G18:'BLOCKED',release:'BLOCKED'
 }));
} finally {
 await browser?.close();
}
