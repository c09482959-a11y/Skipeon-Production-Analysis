'use strict';
// Independent source-bound QA1645 pre-prepare TOCTOU challenge, no Send.
const fs=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const file=process.argv[2], mode=process.argv[3];
assert.ok(file && ['red','green'].includes(mode));
const source=fs.readFileSync(file,'utf8');
const sourceSHA256=crypto.createHash('sha256').update(source).digest('hex').toUpperCase();
assert.equal(sourceSHA256,
 mode==='red'?'7FF2987EE78C7077DE241EF4D6F1570B2B84AB56E2E6A282842B71981531F688':'C49B75505AF0B2BD7EEE8DECDA28388C52FE26C9DA69F136A547788431CD0641',
 'Original or corrected QA132 native source provenance mismatch');
const a=source.indexOf('async function prepare(s,p){');
const b=source.indexOf('async function ownerIntact(',a);
assert.ok(a>=0 && b>a, 'Native QA132 prepare body absent');
const block=source.slice(a,b);
const oldOwner={runEpoch:'epoch-a',cycle:1,ordinal:2,occurrenceId:'occ-2',
 sourceDigest:'source-proof',sourceUnresolvedDigest:'unresolved-proof',
 suffixDigest:'suffix-proof',promptDigest:'head-proof',templateDigest:'template-proof',
 previousReceiptsDigest:'receipts-proof'};
const proof={
 stop:false,priorityStop:null,runEpoch:'epoch-a',isRunning:true,
 tabId:222,windowId:7,documentId:'new-d',accountDigest:'same',
 sourceAccountDigest:'same',creationNonce:'fresh',sourceCreationNonce:'old',
 occurrenceNonce:'next',previousOccurrenceNonce:'prior',
 extensionCreated:true,authenticatedDocument:true,url:'https://chatgpt.com/',
 clickLatched:false,duplicateAttemptExists:false,manualStopPending:false,
 now:12345,stopEpoch:null,attemptNonce:'a',expectedVersion:0,
 ownerFingerprint:'fp'
};
function harness(mutate,preInit){
 const s={status:'RUNNING',phase:'READY',runEpoch:'epoch-a',
  archiveSourceGuard:{runEpoch:'epoch-a',sourceTabId:111,
   sourceUrl:'https://chatgpt.com/c/first',clickLatchedAt:100},
  queue:['untouched-next'],cyclesCompleted:0,
  repeatSequence:['first','untouched-next'],
  unresolvedSubmissions:[{runEpoch:'epoch-a',sourceTabId:111,replayAllowed:false}],
  recentOccurrenceReceipts:[{runEpoch:'epoch-a',cycle:1,ordinal:1,kind:'UNRESOLVED'}],
  currentMessage:null,sendAttempt:0,submissionClickLatchedAt:null};
 if(preInit)preInit(s);
 const context=vm.createContext({currentOccurrence:async state=>{
   await Promise.resolve();
   mutate(state);
   return oldOwner;
 }});
 vm.runInContext(block,context);
 return {s,execute:()=>context.prepare(s,proof)};
}
const negatives=[
 ['archived-guard-replaced-same-fields',s=>{s.archiveSourceGuard={...s.archiveSourceGuard};}],
 ['archived-source-tab-changed-in-place',s=>{s.archiveSourceGuard.sourceTabId=333;}],
 ['archived-source-url-changed-in-place',s=>{s.archiveSourceGuard.sourceUrl='https://chatgpt.com/c/other';}],
 ['archived-click-latch-changed-in-place',s=>{s.archiveSourceGuard.clickLatchedAt=200;}],
 ['queued-head-superseded-after-read',s=>{s.queue[0]='different-head';}],
 ['queue-reference-replaced-after-read',s=>{s.queue=[...s.queue];}],
 ['queue-removed-after-read',s=>{delete s.queue;}],
 ['queue-absent-before-mocked-proof',()=>{},s=>{delete s.queue;}],
 ['queue-head-sparse-after-read',s=>{delete s.queue[0];}],
 ['cycle-superseded-after-read',s=>{s.cyclesCompleted=1;}]
];
(async()=>{
 const passed=[],violations=[],exceptions=[];
 for(const [name,mutate,preInit] of negatives){
  try{
   const owner=await harness(mutate,preInit).execute();
   if(owner===null)passed.push(name);
   else violations.push(name);
  }catch(error){exceptions.push({name,error:String(error)});}
 }
 const positive=await harness(()=>{}).execute();
 assert.equal(positive?.schema,'QA1061_MULTI_OCCURRENCE_NONDISPATCHABLE_V1');
 assert.equal(positive?.dispatchAuthorized,false);
 assert.equal(positive?.terminalAccepted,false);
 assert.equal(positive?.creditAuthorized,false);
 if(mode==='red'){
  assert.ok(violations.length>=4,'Expected to reproduce stale-owner vulnerability');
  assert.equal(exceptions.length,0);
 }else{
  assert.equal(violations.length,0,'Stale owner admitted: '+violations.join(', '));
  assert.equal(exceptions.length,0,'Owner guard threw');
  assert.equal(passed.length,negatives.length);
 }
 console.log('QA1645_STALE_OWNER_SOURCE_BOUND '+JSON.stringify({
  mode,sourceSHA256,negativeCases:negatives.length,rejected:passed,
  violations,exceptions,positiveOwner:'NONDISPATCHABLE',
  authenticatedPhysicalSends:0,release:'BLOCKED'
 }));
})().catch(e=>{console.error(e);process.exitCode=1;});
