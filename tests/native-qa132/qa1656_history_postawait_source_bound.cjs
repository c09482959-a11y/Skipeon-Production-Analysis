'use strict';
// QA1647 RED/GREEN: independently challenge every source-proven occurrence
// history across currentOccurrence's awaited proof, with zero physical Sends.
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const crypto=require('node:crypto');
const sourcePath=process.argv[2],mode=process.argv[3];
assert.ok(sourcePath&&['red','green'].includes(mode));
const source=fs.readFileSync(sourcePath,'utf8');
const sha=crypto.createHash('sha256').update(source).digest('hex').toUpperCase();
const start=source.indexOf('async function prepare(s,p){');
const end=source.indexOf('async function ownerIntact(',start);
assert.ok(start>0&&end>start);
const body=source.slice(start,end);
const x={runEpoch:'epoch-a',cycle:1,ordinal:2,occurrenceId:'epoch-a/1/2',
 sourceDigest:'archive-proof',sourceUnresolvedDigest:'source-attempt-proof',
 suffixDigest:'queue-proof',promptDigest:'next-proof',templateDigest:'template-proof',
 previousReceiptsDigest:'prior-receipt-proof'};
const p={stop:false,priorityStop:null,runEpoch:'epoch-a',isRunning:true,
 tabId:222,windowId:7,documentId:'new-document',accountDigest:'same',
 sourceAccountDigest:'same',creationNonce:'fresh',sourceCreationNonce:'old',
 occurrenceNonce:'next',previousOccurrenceNonce:'original',
 extensionCreated:true,authenticatedDocument:true,url:'https://chatgpt.com/',
 clickLatched:false,duplicateAttemptExists:false,manualStopPending:false,
 now:12345,stopEpoch:null};
function harness(mutate){
 const s={status:'RUNNING',phase:'READY',runEpoch:'epoch-a',cyclesCompleted:0,
  queue:['second','third'],repeatSequence:['first','second','third'],
  currentMessage:null,sendAttempt:0,submissionClickLatchedAt:null,
  submittedUserTurnCommitted:false,
  unresolvedSubmissions:[{runEpoch:'epoch-a',sourceTabId:111,
   sourceUrlAtSend:'https://chatgpt.com/c/source',sourceClickIntentAt:100,
   replayAllowed:false,possibleSubmission:true,message:'first'}],
  recentOccurrenceReceipts:[{runEpoch:'epoch-a',cycle:1,ordinal:1,
   id:'epoch-a/1/1',kind:'UNRESOLVED',messageSha256:'h0'}],
  archiveSourceGuard:{schema:'ARCHIVE_SOURCE_PRE_SEND_GUARD_V1',
   runEpoch:'epoch-a',sourceMessage:'first',sourceTabId:111,
   sourceUrl:'https://chatgpt.com/c/source',clickLatchedAt:100,
   documentId:'first-doc'}};
 const context=vm.createContext({currentOccurrence:async state=>{
  await Promise.resolve();mutate(state);return x;
 }});
 vm.runInContext(body,context);
 return context.prepare(s,p);
}
const negatives=[
 ['repeat-middle-edit',s=>{s.repeatSequence[1]='altered';}],
 ['repeat-tail-edit',s=>{s.repeatSequence[2]='altered';}],
 ['repeat-replaced-identical',s=>{s.repeatSequence=[...s.repeatSequence];}],
 ['repeat-appended',s=>{s.repeatSequence.push('fourth');}],
 ['unresolved-replay-flag',s=>{s.unresolvedSubmissions[0].replayAllowed=true;}],
 ['unresolved-source-tab',s=>{s.unresolvedSubmissions[0].sourceTabId=333;}],
 ['unresolved-reference-replaced',s=>{s.unresolvedSubmissions=[...s.unresolvedSubmissions];}],
 ['unresolved-duplicate-pushed',s=>{s.unresolvedSubmissions.push({...s.unresolvedSubmissions[0]});}],
 ['recent-kind-superseded',s=>{s.recentOccurrenceReceipts[0].kind='VERIFIED_RESPONSE';}],
 ['recent-digest-superseded',s=>{s.recentOccurrenceReceipts[0].messageSha256='altered';}],
 ['recent-reference-replaced',s=>{s.recentOccurrenceReceipts=[...s.recentOccurrenceReceipts];}],
 ['recent-credit-added',s=>{s.recentOccurrenceReceipts.push({cycle:1,kind:'VERIFIED_RESPONSE'});}],
 ['review-hold-created',s=>{s.requiresReview=true;}],
 ['safety-hold-created',s=>{s.safetyHold={reason:'new hold'};}],
 ['active-message-created',s=>{s.currentMessage='other';}],
 ['send-attempt-changed',s=>{s.sendAttempt=1;}]
];
(async()=>{
 const rejected=[],admitted=[],threw=[];
 for(const [name,mutation] of negatives){
  try{
   const result=await harness(mutation);
   if(result===null)rejected.push(name);else admitted.push(name);
  }catch(error){threw.push({name,error:String(error)});}
 }
 const positive=await harness(()=>{});
 assert.equal(positive?.schema,'QA1061_MULTI_OCCURRENCE_NONDISPATCHABLE_V1');
 assert.equal(positive?.dispatchAuthorized,false);
 assert.equal(positive?.terminalAccepted,false);
 assert.equal(positive?.creditAuthorized,false);
 assert.equal(threw.length,0,'Reject corruption with null, not exception');
 if(mode==='red')assert.ok(admitted.length>=10,'Prior source unexpectedly rejects history changes');
 else{
  assert.deepEqual(admitted,[],'Stale evidence admitted');
  assert.equal(rejected.length,negatives.length,'All history mutation cases must reject');
 }
 console.log('QA1647_POSTAWAIT_EVIDENCE_REGRESSION '+JSON.stringify({
  mode,sourceSHA256:sha,cases:negatives.length,rejected,admitted,threw,
  positiveOwnerNonDispatchable:true,physicalSends:0,release:'BLOCKED'
 }));
})().catch(error=>{console.error(error);process.exitCode=1;});
