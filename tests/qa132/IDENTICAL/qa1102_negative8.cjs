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
function check(name,action,expectAccept){
 const f=fixture();action(f);
 const result=P.terminalCredit(f.state,f.envTerminal,f.owner,f.reserved,f.observations);
 const accepted=Boolean(result);
 cases.push({name,expectedAccept:expectAccept,actualAccept:accepted,
  pass:accepted===expectAccept});
}
check('control exact durable attempt and physical terminal',()=>{},true);
check('reject environment attempting a DIFFERENT physical attempt nonce',
 f=>f.envTerminal.attemptNonce='unrelated-attempt',false);
check('reject mutated persisted physical attempt nonce',
 f=>f.reserved.attempts.occ2.nonce='stale-other-attempt',false);
check('reject persisted physical attempt moved to unrelated tab ID',
 f=>f.reserved.attempts.occ2.tabId=777,false);
check('reject persisted attempt reassigned to unrelated run epoch',
 f=>f.reserved.attempts.occ2.runEpoch='foreign',false);
check('reject malformed nonpositive intent timestamp',
 f=>f.reserved.attempts.occ2.createdAt=0,false);
const historical=fixture();
historical.state.recentOccurrenceReceipts[0].userTurnKey='turn2';
historical.owner=P.prepare(historical.state,historical.env);
assert(historical.owner);
historical.reserved=P.reserveAttempt(historical.state,historical.env,
 historical.owner,historical.d);
assert(historical.reserved);
const priorAccepted=Boolean(P.terminalCredit(historical.state,historical.envTerminal,
 historical.owner,historical.reserved,historical.observations));
cases.push({name:'reject exact physical user-turn key already used by prior receipt',
 expectedAccept:false,actualAccept:priorAccepted,pass:!priorAccepted});
const separate=fixture();
const reused={schema:'QA1061_PER_OCCURRENCE_ONE_USE_INTENT_V1',runEpoch:'prior',
  occurrenceId:'prior/1/1',occurrenceNonce:'otherOccurrence',documentId:'other',
  promptDigest:'other',nonce:'attempt2'};
separate.d.attempts.otherOccurrence=reused;
const reusedReservation=P.reserveAttempt(separate.state,separate.env,separate.owner,separate.d);
cases.push({name:'reject reusing physical attempt nonce across distinct occurrences',
 expectedAccept:false,actualAccept:Boolean(reusedReservation),
 pass:!reusedReservation});
const report={schema:'QA1102-QA132-one-use-source-contract-negative-exploit-regression-v1',
 sourcePrototypeSHA256:sha(proto),priorLegacySource:sha(proto)===expectedLegacy,
 population:cases.length,passing:cases.filter(x=>x.pass).length,
 failing:cases.filter(x=>!x.pass).length,
 cases,sourceWiredIntoChrome:false,physicalSends:0,release:'BLOCKED'};
fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({SHA256:sha(proto),population:report.population,passing:report.passing,
 failing:report.failing,failedNames:cases.filter(x=>!x.pass).map(x=>x.name)}));
if(!report.priorLegacySource&&report.failing)process.exitCode=2;
