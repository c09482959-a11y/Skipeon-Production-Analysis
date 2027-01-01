'use strict';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import puppeteer from 'puppeteer-core';

// Fresh, signed-out Chrome. No ChatGPT page opened and no physical Send.
const sourcePath=resolve('application/background.js');
const expected='FD190B56C68C972B1B5DC7EE52CAC023B8958A0A68D122822CF6E848C83444DE';
assert.equal(createHash('sha256').update(readFileSync(sourcePath)).digest('hex').toUpperCase(),expected);
assert.ok(process.env.CHROME_BIN,'CHROME_BIN must be pinned Windows Chrome for Testing');
const application=resolve('application');
const browser=await puppeteer.launch({
 executablePath:process.env.CHROME_BIN,headless:true,
 args:['--no-first-run','--disable-default-apps',
  '--disable-extensions-except='+application,'--load-extension='+application]
});
try {
 assert.match(await browser.version(),/159\.0\.8154\.107/);
 const target=await browser.waitForTarget(t=>t.type()==='service_worker'&&
  t.url().startsWith('chrome-extension://'),{timeout:45000});
 const worker=await target.worker();
 assert.ok(worker,'NATIVE_MV3_WORKER_NOT_FOUND');
 const result=await worker.evaluate(async ()=>{
  const keys=['automationState','automationRunEpoch','automationUserStop',
   'isRunning','skipeonStopPriorityIntentV1'];
  const baseline=await chrome.storage.local.get(keys);
  if(Object.keys(baseline).length)
   throw Error('UNOWNED_TEST_REQUIRES_FRESH_EMPTY_CANONICAL_STORAGE');
  const baselineTabs=(await chrome.tabs.query({})).map(t=>t.id).sort();
  const base={
   status:'RUNNING',phase:'READY',runEpoch:'never-admitted',
   tabId:987654321,targetUrl:'https://chatgpt.com/',
   queue:['QUALIFICATION-NO-DISPATCH'],sendAttempt:0
  };
  const cases=[
   ['unowned-virgin',base],
   ['unowned-after-send',{...base,sendAttempt:2,phase:'WAITING',
      targetUrl:'https://chatgpt.com/c/unowned-named-chat'}],
   ['unowned-ambiguous-click',{...base,phase:'SUBMITTING',sendAttempt:1,
      currentMessage:'QUALIFICATION-NO-DISPATCH',
      submissionClickLatchedAt:123}],
   ['unowned-pending-reservation',{...base,
      tabRecreationPending:{runEpoch:'never-admitted',
       originalTabId:987654321,targetUrl:'https://chatgpt.com/',
       preparedAt:123,receiptNonce:'11111111-1111-4111-8111-111111111111'}}]
  ];
  const outcomes=[];
  if(typeof resolveTargetTab!=='function')
   throw Error('SOURCE_RESOLVER_NOT_AVAILABLE');
  for(const [name,owner] of cases){
   const before=JSON.stringify(owner);
   const returned=await resolveTargetTab(owner);
   if(returned!==null)
    throw Error('UNOWNED_RESOLVER_RETURNED_TAB:'+name);
   if(JSON.stringify(owner)!==before)
    throw Error('UNOWNED_OWNER_MUTATED:'+name);
   const tabs=(await chrome.tabs.query({})).map(t=>t.id).sort();
   if(JSON.stringify(tabs)!==JSON.stringify(baselineTabs))
    throw Error('CHROME_TABS_CREATED_OR_REMOVED:'+name);
   const control=await chrome.storage.local.get(keys);
   if(Object.keys(control).length)
    throw Error('UNAUTHORIZED_CANONICAL_STORAGE_COMMIT:'+name);
   outcomes.push({name,passed:true,physicalCreates:0,sends:0});
  }
  return {caseCount:outcomes.length,outcomes,
   noCanonicalRunningOwner:true,unchangedPhysicalTabIDs:true};
 });
 assert.equal(result.caseCount,4);
 assert.equal(result.outcomes.length,4);
 assert.ok(result.outcomes.every(x=>x.passed&&x.physicalCreates===0&&x.sends===0));
 console.log(JSON.stringify({
  schema:'SKIPEON_SOURCE_EXACT_NATIVE_CHROME_UNOWNED_RECOVERY_NO_CREATE_NONRELEASE_V1',
  sourceSHA256:expected,chrome:await browser.version(),
  passed:4,total:4,actualChromiumServiceWorker:true,
  physicalCreates:0,authenticatedSends:0,
  noCanonicalStorageWrites:true,releaseAuthority:false
 }));
} finally {
 await browser.close();
}