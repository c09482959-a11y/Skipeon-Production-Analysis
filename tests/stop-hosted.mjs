import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import puppeteer from 'puppeteer-core';

const application=resolve('application');
const inventory=JSON.parse(readFileSync(resolve(application,'SHA256.json'),'utf8'));
const repairedPopup='02B44548EAC7410E3911916E80D980BE2BCFBBB2C69BF3B23173B105D0CF4A57';
assert.equal(inventory.files['popup.js'],repairedPopup);
assert.equal(inventory.applicationBackgroundSHA256,
 'AEA1E4DBE07F0A8291EDEBE5EB8B3B66D929F7990F848AA9F80DD39C8A3C7C72');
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
  args:['--no-first-run','--disable-default-apps',
   '--disable-extensions-except='+application,'--load-extension='+application]
 });
 const version=await browser.version();
 assert.ok(version.includes('159.0.8154.107'),version);
 const workerTarget=await browser.waitForTarget(t=>t.type()==='service_worker'&&
  t.url().startsWith('chrome-extension://'),{timeout:45000});
 const extensionId=new URL(workerTarget.url()).hostname;
 const worker=await workerTarget.worker();
 assert.ok(worker,'Actual MV3 worker required');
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

 // Ask the actual Chrome action API to open the REAL extension action
 // popup. The trusted sender must have sender.tab absent. Never relax the
 // production trustedPopupControlSender source gate.
 const openResult=await worker.evaluate(async()=>{
  if (!chrome.action?.openPopup) return {kind:'API_UNAVAILABLE'};
  try {await chrome.action.openPopup();return {kind:'OPENED'};}
  catch(error) {return {kind:'OPEN_FAILED',error:String(error)};}
 });
 console.log('CHROME_ACTION_POPUP_PROBE '+JSON.stringify(openResult));
 assert.equal(openResult.kind,'OPENED','Real Chrome toolbar popup was not opened');
 const popupTarget=await browser.waitForTarget(t=>
  t.url()===url&&t.type()!=='service_worker',{timeout:16000});
 let realPopup=await popupTarget.page?.();
 if (!realPopup && typeof popupTarget.asPage==='function') realPopup=await popupTarget.asPage();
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
 assert.ok((await browser.pages()).every(p=>!p.url().startsWith('https://chatgpt.com')),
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
