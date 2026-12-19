'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {createHash}=require('node:crypto');
const path=process.argv[2],mode=process.argv[3];
assert.ok(path && ['red','green'].includes(mode));
const source=fs.readFileSync(path,'utf8');
const a=source.indexOf('async function prepare(s,p){');
const b=source.indexOf('async function ownerIntact(',a);
assert.ok(a>0&&b>a,'Source-owned QA132 prepare function missing');
const sourceSHA256=createHash('sha256').update(source).digest('hex').toUpperCase();
const snippet=source.slice(a,b);
const x={runEpoch:'epoch-a',cycle:1,ordinal:2,occurrenceId:'owned-2',
 sourceDigest:'guard-digest',suffixDigest:'suffix-digest',promptDigest:'prompt-digest'};
const native={
 stop:false,priorityStop:null,runEpoch:'epoch-a',isRunning:true,
 tabId:222,windowId:7,documentId:'new-doc',
 accountDigest:'same-account',sourceAccountDigest:'same-account',
 creationNonce:'fresh',sourceCreationNonce:'old',
 occurrenceNonce:'next',previousOccurrenceNonce:'prior',
 extensionCreated:true,authenticatedDocument:true,
 url:'https://chatgpt.com/',clickLatched:false,duplicateAttemptExists:false,
 manualStopPending:false,now:1000,stopEpoch:null
};
function make(mutate){
 const state={status:'RUNNING',phase:'READY',runEpoch:'epoch-a',
  cyclesCompleted:0,queue:['test-owned-queued-prompt'],
  repeatSequence:['first','test-owned-queued-prompt'],
  unresolvedSubmissions:[{runEpoch:'epoch-a',sourceTabId:111,replayAllowed:false}],
  recentOccurrenceReceipts:[{runEpoch:'epoch-a',cycle:1,ordinal:1,kind:'UNRESOLVED'}],
  currentMessage:null,sendAttempt:0,submissionClickLatchedAt:null,
  archiveSourceGuard:{sourceTabId:111,runEpoch:'epoch-a'}};
 const ctx=vm.createContext({currentOccurrence:async s=>{
  await Promise.resolve();
  mutate(s);
  return x;
 }});
 vm.runInContext(snippet,ctx);
 return {state,run:()=>ctx.prepare(state,native)};
}
(async()=>{
 if(mode==='red'){
  const m=make(s=>{s.archiveSourceGuard=null;});
  await assert.rejects(m.run(),e=>e?.name==='TypeError'&&/sourceTabId/.test(e.message));
  console.log(JSON.stringify({mode,sourceSHA256,mutation:'archive guard cleared after awaited owner read',originalThrows:true,expected:'red reproduction'}));
  return;
 }
 const negatives=[
  ['archive-guard-null',s=>{s.archiveSourceGuard=null;}],
  ['run-stopped',s=>{s.status='STOPPED';}],
  ['phase-superseded',s=>{s.phase='WAITING';}],
  ['epoch-superseded',s=>{s.runEpoch='epoch-b';}],
  ['guard-epoch-superseded',s=>{s.archiveSourceGuard.runEpoch='epoch-b';}],
  ['source-tab-reused',s=>{s.archiveSourceGuard.sourceTabId=222;}]
 ];
 for(const [name,mutate] of negatives){
  const m=make(mutate);
  assert.equal(await m.run(),null,'Must fail closed, not throw or mint owner: '+name);
 }
 const positive=make(()=>{});
 const owner=await positive.run();
 assert.equal(owner.schema,'QA1061_MULTI_OCCURRENCE_NONDISPATCHABLE_V1');
 assert.equal(owner.dispatchAuthorized,false);
 assert.equal(owner.terminalAccepted,false);
 assert.equal(owner.creditAuthorized,false);
 assert.equal(owner.tabId,222);
 console.log(JSON.stringify({mode,sourceSHA256,negativeCases:negatives.length,positiveOwnerCases:1,
  failClosed:true,physicalSends:0,sourceOnlyNonDispatchable:true,release:'BLOCKED'}));
})().catch(e=>{console.error(e);process.exitCode=1;});
