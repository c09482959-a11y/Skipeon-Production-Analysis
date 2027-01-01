import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import puppeteer from 'puppeteer-core';

const application=resolve('application');
const sha=createHash('sha256').update(readFileSync(resolve(application,'background.js')))
 .digest('hex').toUpperCase();
assert.equal(sha,'AA3BF1FEB67F3D65451ACA446F229F757FBFD64294585E92C7552A76D0086CAD');
assert.ok(process.env.CHROME_BIN,'Pinned Chrome for Testing binary absent');
let browser;
try {
 browser=await puppeteer.launch({executablePath:process.env.CHROME_BIN,headless:true,
  args:['--no-first-run','--disable-default-apps',
   '--disable-extensions-except='+application,'--load-extension='+application]});
 const version=await browser.version();
 assert.match(version,/159\.0\.8154\.107/);
 const target=await browser.waitForTarget(t=>t.type()==='service_worker'&&
  t.url().startsWith('chrome-extension://'),{timeout:45000});
 const worker=await target.worker();
 assert.ok(worker,'Actual MV3 service worker not attached');
 const result=await worker.evaluate(async ()=>{
  const receiptKey='__skipeon_qualification_only_session_roundtrip';
  const lockName='skipeon-qualification-only-native-lock';
  const counters={created:0,removed:0,maxActive:0,active:0,locks:0};
  let tab=null;
  try {
   const prior=await chrome.storage.local.get(null);
   if(Object.keys(prior).length!==0)
    throw Error('NOT_FRESH_ISOLATED_CHROME_PROFILE');
   if(typeof resolveTargetTab!=='function')
    throw Error('REAL_RESOLVER_NOT_ACCESSIBLE');
   const before=await chrome.tabs.query({});
   // Exercise actual original source with a stopped, previously attempted
   // occurrence. It has NO Start authority and must not create a tab.
   const unsafe={status:'STOPPED',phase:'READY',runEpoch:'test-only',
    tabId:187654321,targetUrl:'https://chatgpt.com/',
    queue:['THIS_STRING_IS_NEVER_SUBMITTED'],sendAttempt:2,
    lastAttemptOutcome:{kind:'UNKNOWN_INJECTION_RESULT'}};
   const unsafeResult=await resolveTargetTab(unsafe);
   const afterUnsafe=await chrome.tabs.query({});
   if(unsafeResult!==null || afterUnsafe.length!==before.length)
    throw Error('PRIOR_SEND_FAIL_CLOSED_VIOLATION');
   await Promise.all(Array.from({length:8},(_,i)=>
    navigator.locks.request(lockName,{mode:'exclusive'},async lock=>{
     if(!lock||lock.name!==lockName||lock.mode!=='exclusive')
      throw Error('WEB_LOCK_PROOF_INVALID');
     counters.locks++;counters.active++;
     counters.maxActive=Math.max(counters.maxActive,counters.active);
     await new Promise(ok=>setTimeout(ok,9+i%3));
     counters.active--;
    })
   ));
   if(counters.locks!==8||counters.maxActive!==1||counters.active!==0)
    throw Error('NATIVE_WEB_LOCK_CONTENTION_FAILED');
   const nonce='G16_NATIVE_SESSION_PROOF_ONLY';
   await chrome.storage.session.set({[receiptKey]:nonce});
   const session=await chrome.storage.session.get(receiptKey);
   if(session[receiptKey]!==nonce)
    throw Error('NATIVE_SESSION_STORAGE_ROUNDTRIP_FAILED');
   await chrome.storage.session.remove(receiptKey);
   if((await chrome.storage.session.get(receiptKey))[receiptKey]!==undefined)
    throw Error('NATIVE_SESSION_STORAGE_REMOVE_FAILED');
   const url=chrome.runtime.getURL('health.html');
   tab=await chrome.tabs.create({url,active:false});
   counters.created++;
   if(!Number.isSafeInteger(tab?.id)||!Number.isSafeInteger(tab?.windowId))
    throw Error('NATIVE_CHROME_CREATE_INVALID_ID');
   let physical=await chrome.tabs.get(tab.id);
   const initialTabUrl=physical.url??null;
   const initialTabPendingUrl=physical.pendingUrl??null;
   if(physical.id!==tab.id||physical.windowId!==tab.windowId)
    throw Error('NATIVE_CHROME_TAB_IDENTITY_MISMATCH:'+
      JSON.stringify({createdId:tab.id,readId:physical.id,
        createdWindowId:tab.windowId,readWindowId:physical.windowId}));
   // chrome.tabs.create may report a committed tab ID while the navigation
   // remains pending. A preliminary about:blank URL is not a second tab.
   // Require an eventual exact extension-health URL, never a loose match.
   let finalUrlCommitted=false;
   for(let attempt=0;attempt<20;attempt++){
    physical=await chrome.tabs.get(tab.id);
    if(physical.id!==tab.id||physical.windowId!==tab.windowId)
     throw Error('NATIVE_CHROME_TAB_IDENTITY_CHANGED');
    if(physical.url===url &&
       (!physical.pendingUrl||physical.pendingUrl===url)){
     finalUrlCommitted=true;break;
    }
    if(physical.url && physical.url!==url &&
       physical.pendingUrl!==url && physical.url!=='about:blank')
     throw Error('NATIVE_CHROME_UNEXPECTED_TAB_URL:'+
       JSON.stringify({url:physical.url,pendingUrl:physical.pendingUrl}));
    await new Promise(ok=>setTimeout(ok,100));
   }
   if(!finalUrlCommitted)
    throw Error('NATIVE_CHROME_TARGET_URL_NOT_COMMITTED:'+
      JSON.stringify({expected:url,initialTabUrl,initialTabPendingUrl,
        currentUrl:physical.url,currentPendingUrl:physical.pendingUrl}));
   await chrome.tabs.remove(tab.id);
   counters.removed++;
   let physicallyClosed=false;
   for(let attempt=0;attempt<6;attempt++) {
    try {await chrome.tabs.get(tab.id)}
    catch (err) {
     if(/No tab with id\b/i.test(String(err?.message??err))) {
      physicallyClosed=true;break;
     }
     throw err;
    }
    await new Promise(ok=>setTimeout(ok,60));
   }
   if(!physicallyClosed)throw Error('NATIVE_CHROME_REMOVE_NOT_CONFIRMED');
   tab=null;
   const final=await chrome.tabs.query({});
   if(final.length!==before.length)
    throw Error('NATIVE_TAB_INVENTORY_NOT_RESTORED');
   const localAfter=await chrome.storage.local.get(null);
   const localKeys=Object.keys(localAfter).sort();
   const allowedDiagnostics=new Set([
    'lastWatchdogHeartbeat','lastWatchdogReason',
    'skipeonProductionDiagnosticPublisherV1'
   ]);
   if(localKeys.some(key=>!allowedDiagnostics.has(key)))
    throw Error('UNEXPECTED_LOCAL_STORAGE_OWNER_OR_KEY:'+
      JSON.stringify(localKeys));
   if('lastWatchdogHeartbeat' in localAfter &&
      (!Number.isSafeInteger(localAfter.lastWatchdogHeartbeat) ||
        localAfter.lastWatchdogHeartbeat<0))
    throw Error('WATCHDOG_HEARTBEAT_DIAGNOSTIC_INVALID');
   if('lastWatchdogReason' in localAfter &&
      !['worker-tick','worker-error','offscreen-load',
        'offscreen-worker-recovered','unclassified'].includes(
         localAfter.lastWatchdogReason))
    throw Error('WATCHDOG_REASON_DIAGNOSTIC_INVALID');
   if('skipeonProductionDiagnosticPublisherV1' in localAfter){
    const publisher=localAfter.skipeonProductionDiagnosticPublisherV1;
    const statuses=['NOT_RUN','WRITTEN','DIAGNOSTICS_OFF',
     'FILE_SETUP_REQUIRED','INVALID_HANDLE','PERMISSION_REQUIRED',
     'INVALID_REPORT','REPORT_TOO_LARGE','WRITE_FAILED',
     'FILE_ACCESS_UNAVAILABLE','BUSY'];
    if(!publisher || typeof publisher!=='object' || Array.isArray(publisher) ||
       !statuses.includes(publisher.status) ||
       Object.keys(publisher).some(key=>![
        'status','attemptedAt','lastSuccessfulWriteAt'
       ].includes(key)))
      throw Error('DIAGNOSTIC_PUBLISHER_SHAPE_INVALID');
   }
   const control=await chrome.storage.local.get([
    'automationState','automationRunEpoch','automationUserStop',
    'isRunning','skipeonStopPriorityIntentV1'
   ]);
   if(Object.keys(control).length!==0)
    throw Error('ACTUAL_AUTOMATION_OWNER_STORAGE_CHANGED:'+
      JSON.stringify(Object.keys(control).sort()));
   return {
    scope:'Actual MV3 source resolver negative call; native Chrome APIs exercised in signed-out isolated profile',
    recoveryFunction:'resolveTargetTab',
    stoppedPriorSendNoTabCreate:true,
    sourceFunctionNoAppCanonicalWrites:true,
    exclusiveLockEntries:counters.locks,
    maximumSimultaneousNativeLocks:counters.maxActive,
    nativeSessionStorageRoundtrip:true,
    physicalChromeCreates:counters.created,
    physicalChromeRemoves:counters.removed,
    physicalClosureIndependentlyConfirmed:physicallyClosed,
    diagnosticOnlyLocalKeys:localKeys,
    localAutomationStateChanged:false,
    authenticatedPhysicalSends:0,
    releaseAuthority:false
   };
  } finally {
   if(tab?.id) {try {await chrome.tabs.remove(tab.id)} catch{}}
   try {await chrome.storage.session.remove(receiptKey)}catch{}
  }
 });
 assert.equal(result.stoppedPriorSendNoTabCreate,true);
 assert.equal(result.exclusiveLockEntries,8);
 assert.equal(result.maximumSimultaneousNativeLocks,1);
 assert.equal(result.nativeSessionStorageRoundtrip,true);
 assert.equal(result.physicalChromeCreates,1);
 assert.equal(result.physicalChromeRemoves,1);
 assert.equal(result.physicalClosureIndependentlyConfirmed,true);
 assert.equal(result.authenticatedPhysicalSends,0);
 assert.equal(result.releaseAuthority,false);
 console.log(JSON.stringify({
  qualification:'EXACT_SOURCE_ACTUAL_MV3_CHROME_NATIVE_RECOVERY_BOUNDARY_NONRELEASE',
  sourceSHA256:sha,
  chrome:version,
  ...result
 }));
} finally {await browser?.close()}