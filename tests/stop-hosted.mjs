import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import puppeteer from 'puppeteer-core';

const path=resolve('application');
const inventory=JSON.parse(readFileSync(resolve(path,'SHA256.json'),'utf8'));
const popupHash='02B44548EAC7410E3911916E80D980BE2BCFBBB2C69BF3B23173B105D0CF4A57';
assert.equal(inventory.files['popup.js'],popupHash);
assert.equal(inventory.applicationBackgroundSHA256,'AEA1E4DBE07F0A8291EDEBE5EB8B3B66D929F7990F848AA9F80DD39C8A3C7C72');
for(const [name,sha] of Object.entries(inventory.files)) {
 const actual=createHash('sha256').update(readFileSync(resolve(path,name))).digest('hex').toUpperCase();
 assert.equal(actual,sha,'Unexpected candidate source file changed: '+name);
}
assert.ok(process.env.CHROME_BIN,'Pinned real Chrome required');
const errors=[];
let browser;
try {
 browser=await puppeteer.launch({
  executablePath:process.env.CHROME_BIN,headless:true,
  args:['--no-first-run','--disable-default-apps',
   '--disable-extensions-except='+path,'--load-extension='+path]
 });
 const browserVersion=await browser.version();
 assert.ok(browserVersion.includes('159.0.8154.107'));
 const workerTarget=await browser.waitForTarget(t=>t.type()==='service_worker'&&
  t.url().startsWith('chrome-extension://'),{timeout:45000});
 const extensionId=new URL(workerTarget.url()).hostname;
 assert.match(extensionId,/^[a-p]{32}$/);
 const popup=await browser.newPage();
 popup.on('pageerror',e=>errors.push('popup:'+String(e)));
 await popup.goto('chrome-extension://'+extensionId+'/popup.html',{waitUntil:'load'});
 await popup.waitForSelector('#stop-automation',{timeout:10000});
 const original=await popup.evaluate(()=>chrome.storage.local.get(['messages','automationState']));
 assert.ok(!original.automationState ||
  original.automationState.status!=='RUNNING','Fresh profile started an automation unexpectedly');
 assert.equal(Array.isArray(original.messages)?original.messages.length:0,0,
  'Fresh profile contains unexpected saved user prompts');
 await popup.$eval('#stop-automation',element=>element.click());
 await popup.waitForFunction(()=>{
  const s=document.querySelector('#status-indicator')?.textContent||'';
  return s.includes('Stopped; controller is inert.')||
    s.includes('Unable to stop automation:');
 },{timeout:45000});
 const status=await popup.$eval('#status-indicator',e=>e.textContent.trim());
 assert.ok(status.includes('Stopped; controller is inert.'),'Stop popup false failure: '+status);
 assert.ok(!status.includes('No pending or unresolved Sends'));
 const state=await popup.evaluate(()=>chrome.storage.local.get([
  'automationState','automationUserStop','skipeonStopPriorityIntentV1',
  'skipeonStoppedUncertainReceiptsV1','isRunning']));
 assert.equal(state.automationUserStop,true);
 assert.equal(state.automationState?.status,'STOPPED');
 assert.equal(state.automationState?.phase,'STOPPED');
 assert.equal(state.automationState?.stopResetVersion,4);
 assert.ok(Array.isArray(state.automationState?.queue),'Inert queue must remain a durable array');
 assert.equal(state.automationState?.stopHistoricalNoReplayAnchorRequiredV1,true);
 assert.ok(Array.isArray(state.automationState?.stopHistoricalNoReplayAnchorV1));
 assert.deepEqual(state.skipeonStoppedUncertainReceiptsV1,
  state.automationState.stopHistoricalNoReplayAnchorV1);
 assert.ok(state.automationState.stopPriorityIntentNonce);
 assert.equal(state.skipeonStopPriorityIntentV1?.nonce,
  state.automationState.stopPriorityIntentNonce);
 assert.notEqual(state.isRunning,true);
 // Reopen the actual popup: the STOPPED v4 state must still be acknowledged.
 await popup.close();
 const reopened=await browser.newPage();
 reopened.on('pageerror',e=>errors.push('reopened:'+String(e)));
 await reopened.goto('chrome-extension://'+extensionId+'/popup.html',{waitUntil:'load'});
 await reopened.waitForFunction(()=>{
  const s=document.querySelector('#status-indicator')?.textContent||'';
  return s.includes('Stopped; controller is inert.');
 },{timeout:16000});
 assert.ok((await browser.pages()).every(p=>!p.url().startsWith('https://chatgpt.com')),
  'A signed-in service tab must not be opened by Stop qualification');
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({
  qualification:'ACTUAL_STAGED_CHROME_POPUP_STOP_V4_DURABLE_POSTIMAGE_NO_SEND',
  backgroundSHA256:inventory.applicationBackgroundSHA256,
  popupSHA256:popupHash,chrome:browserVersion,
  stopLatched:true,stopResetVersion:4,preservedInertQueue:true,
  independentPriorityNonceVerified:true,
  independentHistoricalNoReplayWitnessVerified:true,
  popupAcknowledgementPassed:true,stoppedUiSurvivesPopupReopen:true,
  actualChatGPTServiceTabsOpened:0,authenticatedPhysicalSends:0,
  QA132:'CRITICAL_OPEN',G17:'BLOCKED',G18:'BLOCKED',release:'BLOCKED'
 }));
} finally {
 await browser?.close();
}
