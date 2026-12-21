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
// Explicitly bounded test-worker lifetime; a hung extension reload is a
// failing outcome, not a completed/green qualification.
const testDeadline=setTimeout(()=>{
 console.error('V1168_FAIL_CLOSED_HOSTED_CHROME_RELOAD_DEADLINE');
 process.exit(124);
},240000);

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
 assert.ok(await workerTarget.worker(),'Installed real extension MV3 worker required');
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
 // Reload actual installed MV3 extension after proven genuine Stop. Unlike
 // a popup document refresh, this reinitializes the service worker.
 // The controlled Chrome profile has no authenticated ChatGPT sessions.
 let reloadRequested=false;
 try {
  await Promise.race([
   freshPopup.evaluate(()=>{
    chrome.runtime.reload();
    return 'EXTENSION_RELOAD_CALLED';
   }),
   new Promise((_,reject)=>setTimeout(()=>
    reject(new Error('V1168_BROWSER_RELOAD_EVALUATION_TIMEOUT')),15000))
  ]);
  reloadRequested=true;
 } catch(error) {
  const diagnostic=String(error);
  if(!/Execution context was destroyed|Target closed|Cannot find context with specified id|Inspected target navigated or closed/i.test(diagnostic))
   throw error;
  reloadRequested=true;
 }
 assert.equal(reloadRequested,true);
 await freshPopup.close().catch(()=>{});
 let afterRestartPopup,lastReloadError;
 for(let attempt=0;attempt<7;attempt++){
  const page=await browser.newPage();
  try {
   const response=await page.goto(url,{waitUntil:'load',timeout:15000});
   assert.equal(response.status(),200);
   await page.waitForSelector('#status-indicator',{timeout:10000});
   afterRestartPopup=page;
   break;
  }catch(error){
   lastReloadError=error;
   await page.close().catch(()=>{});
   await new Promise(resolve=>setTimeout(resolve,500));
  }
 }
 assert.ok(afterRestartPopup,'RELOADED_EXTENSION_PAGE_UNAVAILABLE '+String(lastReloadError));
 afterRestartPopup.on('pageerror',error=>pageErrors.push('after-runtime-reload:'+String(error)));
 const afterRestart=await afterRestartPopup.evaluate(()=>chrome.storage.local.get([
  'automationState','automationUserStop','skipeonStopPriorityIntentV1',
  'skipeonStoppedUncertainReceiptsV1','isRunning'
 ]));
 assert.equal((await afterRestartPopup.evaluate(()=>chrome.runtime.getManifest())).version,'1.52.333');
 assert.equal(afterRestart.automationUserStop,true);
 assert.equal(afterRestart.isRunning,false);
 assert.equal(afterRestart.automationState?.status,'STOPPED');
 assert.equal(afterRestart.automationState?.phase,'STOPPED');
 assert.equal(afterRestart.automationState?.stopResetVersion,4);
 assert.equal(afterRestart.automationState?.stopPriorityIntentNonce,
  stored.automationState.stopPriorityIntentNonce);
 assert.deepEqual(afterRestart.automationState?.queue,stored.automationState.queue);
 assert.deepEqual(afterRestart.automationState?.stopHistoricalNoReplayAnchorV1,
  stored.automationState.stopHistoricalNoReplayAnchorV1);
 assert.deepEqual(afterRestart.skipeonStoppedUncertainReceiptsV1,
  stored.skipeonStoppedUncertainReceiptsV1);
 assert.equal(afterRestart.skipeonStopPriorityIntentV1?.nonce,
  stored.skipeonStopPriorityIntentV1?.nonce);
 await afterRestartPopup.waitForFunction(()=>{
  const message=document.querySelector('#status-indicator')?.textContent||'';
  return message.includes('Stopped; controller is inert.');
 },{timeout:20000});
 console.log('ACTUAL_EXTENSION_RELOAD_STOP_NO_REPLAY_PROOF '+JSON.stringify({
  applicationSourceSHA256:inventory.applicationBackgroundSHA256,
  genuineToolbarStopAccepted:true,extensionReloadRequested:true,
  popupOpenedAfterRuntimeReload:true,durableStopped:true,
  stopPriorityNoncePreserved:true,
  canonicalQueueAndNoReplayHistoryPreserved:true,
  authenticatedPhysicalSends:0,originalReleaseCredit:false
 }));
 await afterRestartPopup.close();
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
