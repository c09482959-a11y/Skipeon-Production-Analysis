'use strict';
// Independent QA1648 source-bound race: does an awaited native proof retain
// its original tab/document/epoch and durable reservation identity?
// This VM path cannot perform a physical Send.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const crypto=require('node:crypto');
const file=process.argv[2],mode=process.argv[3];
assert.ok(file&&['red','green'].includes(mode));
const source=fs.readFileSync(file,'utf8');
const sha=crypto.createHash('sha256').update(source).digest('hex').toUpperCase();
const a=source.indexOf('async function prepare(s,p){');
const b=source.indexOf('async function ownerIntact(',a);
assert.ok(a>=0&&b>a);
const block=source.slice(a,b);
const occurrence={
 runEpoch:'epoch-a',cycle:1,ordinal:2,occurrenceId:'epoch-a/1/2',
 sourceDigest:'source-proof',sourceUnresolvedDigest:'unresolved-proof',
 suffixDigest:'suffix-proof',promptDigest:'head-proof',templateDigest:'repeat-proof',
 previousReceiptsDigest:'receipt-proof'
};
function makeProof(){
 return {stop:false,priorityStop:null,runEpoch:'epoch-a',isRunning:true,
 tabId:222,windowId:7,documentId:'new-document',accountDigest:'account-a',
 sourceAccountDigest:'account-a',creationNonce:'creation-a',
 sourceCreationNonce:'source-original',occurrenceNonce:'occurrence-a',
 previousOccurrenceNonce:'previous-occurrence',extensionCreated:true,
 authenticatedDocument:true,url:'https://chatgpt.com/',
 clickLatched:false,duplicateAttemptExists:false,manualStopPending:false,
 now:12345,stopEpoch:null,attemptNonce:'attempt-a',expectedVersion:0,
 ownerFingerprint:'fingerprint-a'};
}
function run(mutate){
 const s={status:'RUNNING',phase:'READY',runEpoch:'epoch-a',
  cyclesCompleted:0,queue:['next-prompt'],
  repeatSequence:['original','next-prompt'],
  currentMessage:null,sendAttempt:0,submissionClickLatchedAt:null,
  unresolvedSubmissions:[{runEpoch:'epoch-a',sourceTabId:111,
   replayAllowed:false,possibleSubmission:true,message:'original'}],
  recentOccurrenceReceipts:[{runEpoch:'epoch-a',cycle:1,ordinal:1,kind:'UNRESOLVED'}],
  archiveSourceGuard:{schema:'ARCHIVE_SOURCE_PRE_SEND_GUARD_V1',
   runEpoch:'epoch-a',sourceMessage:'original',
   sourceTabId:111,sourceUrl:'https://chatgpt.com/c/original',
   clickLatchedAt:100,documentId:'first-document'}};
 const p=makeProof();
 const ctx=vm.createContext({currentOccurrence:async state=>{
  await Promise.resolve();
  mutate(p);
  return occurrence;
 }});
 vm.runInContext(block,ctx);
 return ctx.prepare(s,p);
}
const cases=[
 ['tab-switched',p=>{p.tabId=333;}],
 ['window-switched',p=>{p.windowId=88;}],
 ['document-switched',p=>{p.documentId='other-document';}],
 ['creation-nonce-replaced',p=>{p.creationNonce='new-creation';}],
 ['source-creation-nonce-replaced',p=>{p.sourceCreationNonce='other-source-creation';}],
 ['occurrence-nonce-replaced',p=>{p.occurrenceNonce='new-occurrence';}],
 ['previous-occurrence-nonce-replaced',p=>{p.previousOccurrenceNonce='other-previous';}],
 ['account-owner-changed',p=>{p.accountDigest='account-b';p.sourceAccountDigest='account-b';}],
 ['fresh-now-superseded',p=>{p.now=12346;}],
 ['stop-epoch-superseded',p=>{p.stopEpoch='new-stop-epoch';}],
 ['durable-version-superseded',p=>{p.expectedVersion=2;}],
 ['attempt-nonce-superseded',p=>{p.attemptNonce='attempt-b';}],
 ['owner-fingerprint-superseded',p=>{p.ownerFingerprint='fingerprint-b';}]
];
(async()=>{
 const accepted=[],rejected=[],exceptions=[];
 for(const [name,mutation] of cases){
  try{
   const result=await run(mutation);
   if(result===null)rejected.push(name);
   else accepted.push(name);
  }catch(err){exceptions.push({name,error:String(err)});}
 }
 const valid=await run(()=>{});
 assert.equal(valid?.schema,'QA1061_MULTI_OCCURRENCE_NONDISPATCHABLE_V1');
 assert.equal(valid?.dispatchAuthorized,false);
 assert.equal(valid?.terminalAccepted,false);
 assert.equal(valid?.creditAuthorized,false);
 assert.equal(exceptions.length,0,'Unsafe throw is not a pass');
 if(mode==='red')assert.ok(accepted.length>=9,'Original expected to admit stale proof');
 else{
  assert.deepEqual(accepted,[],'Changed native proof identity admitted');
  assert.equal(rejected.length,cases.length);
 }
 console.log('QA1648_NATIVE_PROOF_POSTAWAIT '+JSON.stringify({
  mode,sourceSHA256:sha,negativeCases:cases.length,admitted:accepted,
  rejected,exceptions,positiveOwnerNonDispatchable:true,
  authenticatedSends:0,release:'BLOCKED'
 }));
})().catch(err=>{console.error(err);process.exitCode=1;});
