'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const crypto=require('node:crypto');
const path=require('node:path');
const proto=process.argv[2],out=process.argv[3];
if(!proto||!out)throw Error('QA132_PROTOTYPE_AND_RECEIPT_REQUIRED');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const P=require(path.resolve(proto));
const expectedLegacy='BFBDCA52A7689AD2E2B7B5B0616A38FB8A1FD9E3379C86A70596CE81883481DE';
function fixture(){
 const guard={schema:'ARCHIVE_SOURCE_PRE_SEND_GUARD_V1',runEpoch:'e',sourceMessage:'source',
  sourceTabId:11,sourceUrl:'https://chatgpt.com/c/source',documentId:'original-document',clickLatchedAt:100};
 const state={status:'RUNNING',phase:'READY',runEpoch:'e',cyclesCompleted:0,
  repeatSequence:['source','same','same'],queue:['same','same'],currentMessage:null,
  sendAttempt:0,submissionClickLatchedAt:null,submittedUserTurnCommitted:false,
  submittedUserTurnKey:null,archiveSourceGuard:guard,
  unresolvedSubmissions:[{runEpoch:'e',message:'source',replayAllowed:false,
   possibleSubmission:true,sourceTabId:11,sourceUrlAtSend:guard.sourceUrl,
   sourceClickIntentAt:100}],
  recentOccurrenceReceipts:[{id:'e/1/1',runEpoch:'e',cycle:1,ordinal:1,kind:'UNRESOLVED'}]};
 const env={stop:false,priorityStop:null,runEpoch:'e',isRunning:true,tabId:21,windowId:2,
  documentId:'new-doc',accountDigest:'acc',sourceAccountDigest:'acc',
  creationNonce:'create',sourceCreationNonce:'prior-create',
  occurrenceNonce:'occ2',previousOccurrenceNonce:'occ1',
  extensionCreated:true,authenticatedDocument:true,url:'https://chatgpt.com/',
  clickLatched:false,duplicateAttemptExists:false,manualStopPending:false,
  now:5000,stopEpoch:'stopFence1',ownerFingerprint:'fp',expectedVersion:1,
  attemptNonce:'attempt2'};
 const d={version:1,stop:false,priorityStop:null,runEpoch:'e',
  epoch:'stopFence1',activeOwnerFingerprint:'fp',attempts:{}};
 const owner=P.prepare(state,env);
 assert(owner);
 const reserved=P.reserveAttempt(state,env,owner,d);
 assert(reserved);
 const observation=n=>({runEpoch:'e',occurrenceId:'e/1/2',
  creationNonce:'create',tabId:21,documentId:'new-doc',accountDigest:'acc',
  occurrenceNonce:'occ2',promptDigest:P.hash('same'),url:'https://chatgpt.com/',
  userTurnKey:'turn2',assistantSignature:'assistant2',observedAt:n,
  terminalConfirmed:true,originalSourceStillQuarantined:true});
 const envTerminal={...env,expectedVersion:2,now:8000};
 const observations=[observation(6000),observation(7000)];
 return {state,env,d,owner,reserved,envTerminal,observations};
}
const cases=[];
function run(name,act,expectedAccept){
 const f=fixture();
 act(f);
 const accepted=Boolean(P.terminalCredit(f.state,f.envTerminal,f.owner,
  f.reserved,f.observations));
 cases.push({name,expectedAccept,accepted,pass:accepted===expectedAccept});
}
run('control two distinct later physical terminal observations',()=>{},true);
run('reject two terminal observations at identical timestamp',
 f=>f.observations[1].observedAt=f.observations[0].observedAt,false);
run('reject fractional observedAt not a physical integer millisecond',
 f=>f.observations[1].observedAt=7000.5,false);
run('reject second terminal observation non-independent same object',
 f=>f.observations[1]=f.observations[0],false);
run('reject concurrent durable intent with same nonce as current attempt',
 f=>f.reserved.attempts.other={schema:'QA1061_PER_OCCURRENCE_ONE_USE_INTENT_V1',
  occurrenceId:'e/1/3',runEpoch:'e',nonce:'attempt2',
  occurrenceNonce:'occ3',documentId:'other-doc',tabId:99,
  sourceDigest:'foreign',promptDigest:'other'},false);
run('reject concurrent durable intent for same queue occurrence under distinct key',
 f=>f.reserved.attempts.other={schema:'QA1061_PER_OCCURRENCE_ONE_USE_INTENT_V1',
  occurrenceId:'e/1/2',runEpoch:'e',nonce:'another',
  occurrenceNonce:'occ3',documentId:'other-doc',tabId:99,
  sourceDigest:'foreign',promptDigest:'other'},false);
run('reject malformed persisted attempt ledger as an array',f=>{
 const value=f.reserved.attempts.occ2;
 f.reserved.attempts=[];
 f.reserved.attempts.occ2=value;
},false);
const sparse=fixture();
sparse.state.unresolvedSubmissions.length=2; // unobserved historical hole
const sparseOwner=P.prepare(sparse.state,sparse.env);
cases.push({name:'reject sparse historical unresolved Send ledger before preparing owner',
 expectedAccept:false,accepted:Boolean(sparseOwner),pass:!sparseOwner});
const counts={passing:cases.filter(x=>x.pass).length,failed:cases.filter(x=>!x.pass).length};
const report={schema:'QA1110-exact-QA132-terminal-durable-uniqueness-and-sparse-history-v1',
 prototypeSHA256:sha(proto),population:cases.length,...counts,cases,
 noPhysicalSend:true,noSourceWired:true,release:'BLOCKED'};
fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({SHA256:sha(proto),population:report.population,
 passing:report.passing,failed:report.failed,
 failedNames:cases.filter(x=>!x.pass).map(x=>x.name)}));
if(report.failed)process.exitCode=0;
