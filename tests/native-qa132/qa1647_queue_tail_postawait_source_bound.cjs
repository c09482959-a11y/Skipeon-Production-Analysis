'use strict';
// QA1646 independent source-bound post-await queued-payload TOCTOU regression.
// Only mints a non-dispatchable owner in a VM; no browser, no physical Send.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const crypto=require('node:crypto');
const target=process.argv[2],mode=process.argv[3];
assert.ok(target && ['red','green'].includes(mode),'Source and mode required');
const source=fs.readFileSync(target,'utf8');
const sha=crypto.createHash('sha256').update(source).digest('hex').toUpperCase();
const a=source.indexOf('async function prepare(s,p){'),b=source.indexOf('async function ownerIntact(',a);
assert.ok(a>=0&&b>a,'Must exercise exact QA132 native prepare source');
const body=source.slice(a,b);
const originalOwner={
 runEpoch:'qa1646-epoch',cycle:1,ordinal:2,occurrenceId:'occ-2',
 sourceDigest:'original-source',sourceUnresolvedDigest:'unresolved',
 templateDigest:'repeat',suffixDigest:'3-head',promptDigest:'head'
};
const p={
 stop:false,priorityStop:null,runEpoch:'qa1646-epoch',isRunning:true,
 tabId:222,windowId:7,documentId:'qa1646-new-document',
 accountDigest:'same-account',sourceAccountDigest:'same-account',
 creationNonce:'new-creation',sourceCreationNonce:'original-creation',
 occurrenceNonce:'next-occ',previousOccurrenceNonce:'previous-occ',
 extensionCreated:true,authenticatedDocument:true,
 url:'https://chatgpt.com/',clickLatched:false,duplicateAttemptExists:false,
 manualStopPending:false,now:2000,stopEpoch:null
};
function test(mutate){
 const s={
  status:'RUNNING',phase:'READY',runEpoch:'qa1646-epoch',
  queue:['head-prompt','middle-prompt','last-prompt'],cyclesCompleted:0,
  repeatSequence:['first','head-prompt','middle-prompt','last-prompt'],
  unresolvedSubmissions:[{runEpoch:'qa1646-epoch',sourceTabId:111,replayAllowed:false}],
  recentOccurrenceReceipts:[{runEpoch:'qa1646-epoch',cycle:1,ordinal:1,kind:'UNRESOLVED'}],
  currentMessage:null,sendAttempt:0,submissionClickLatchedAt:null,
  archiveSourceGuard:{runEpoch:'qa1646-epoch',sourceTabId:111,
   sourceUrl:'https://chatgpt.com/c/source',clickLatchedAt:100}
 };
 const ctx=vm.createContext({currentOccurrence:async state=>{
  await Promise.resolve();
  mutate(state);
  return originalOwner;
 }});
 vm.runInContext(body,ctx);
 return ctx.prepare(s,p);
}
const candidates=[
 ['tail-edited',s=>{s.queue[2]='replacement';}],
 ['middle-edited',s=>{s.queue[1]='changed';}],
 ['tail-deleted',s=>{delete s.queue[2];}],
 ['tail-null',s=>{s.queue[2]=null;}],
 ['middle-sparse',s=>{delete s.queue[1];}]
];
(async()=>{
 const passed=[],violations=[],exceptions=[];
 for(const [name,fn] of candidates){
  try{
   const r=await test(fn);
   if(r===null)passed.push(name);else violations.push(name);
  }catch(e){exceptions.push({name,error:String(e)});}
 }
 const valid=await test(()=>{});
 assert.equal(valid?.schema,'QA1061_MULTI_OCCURRENCE_NONDISPATCHABLE_V1');
 assert.equal(valid?.dispatchAuthorized,false);
 assert.equal(valid?.creditAuthorized,false);
 assert.equal(valid?.terminalAccepted,false);
 assert.equal(exceptions.length,0,'QA132 unsafe throw instead of null');
 if(mode==='red')assert.ok(violations.length>=4,'Expected at least 4 stale owner admissions');
 else{
  assert.deepEqual(violations,[],'Stale tail admitted');
  assert.equal(passed.length,candidates.length,'All invalid tail changes must be rejected');
 }
 console.log('QA1646_SOURCE_BOUND_PENDING_TAIL '+JSON.stringify({
  mode,sourceSHA256:sha,rejected:passed,admittedStale:violations,
  potentialPhysicalSends:0,positiveOwnerIsNonDispatchable:true,
  release:'BLOCKED'
 }));
})().catch(e=>{console.error(e);process.exitCode=1;});
