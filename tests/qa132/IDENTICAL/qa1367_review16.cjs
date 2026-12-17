'use strict';
// QA1367 independent negative protocol: never loads the Chrome app or sends.
const fs=require('node:fs'),crypto=require('node:crypto'),assert=require('node:assert/strict'),path=require('node:path');
const filename=process.argv[2],output=process.argv[3];
assert(filename&&output);
const P=require(path.resolve(filename));
const SHA=crypto.createHash('sha256').update(fs.readFileSync(filename)).digest('hex').toUpperCase();
function fixtures(){
 const original='original',prompt='same';
 const guard={schema:'ARCHIVE_SOURCE_PRE_SEND_GUARD_V1',runEpoch:'run-1',
  sourceMessage:original,sourceTabId:11,sourceUrl:'https://chatgpt.com/c/abc',
  documentId:'document-original',clickLatchedAt:100};
 const u={runEpoch:'run-1',message:original,replayAllowed:false,
  possibleSubmission:true,sourceTabId:11,sourceUrlAtSend:guard.sourceUrl,
  sourceClickIntentAt:100};
 const state={status:'RUNNING',phase:'READY',runEpoch:'run-1',
  cyclesCompleted:0,repeatSequence:[original,prompt,prompt],
  queue:[prompt,prompt],currentMessage:null,sendAttempt:0,
  submissionClickLatchedAt:null,submittedUserTurnCommitted:false,
  submittedUserTurnKey:null,archiveSourceGuard:guard,
  unresolvedSubmissions:[u],
  recentOccurrenceReceipts:[{id:'run-1/1/1',runEpoch:'run-1',
   cycle:1,ordinal:1,kind:'UNRESOLVED'}]};
 const p={stop:false,priorityStop:null,runEpoch:'run-1',
  isRunning:true,tabId:21,windowId:2,documentId:'new-document-2',
  accountDigest:'account-D',sourceAccountDigest:'account-D',
  creationNonce:'new-create-2',sourceCreationNonce:'old-create',
  occurrenceNonce:'occurrence-2',previousOccurrenceNonce:'occurrence-1',
  extensionCreated:true,authenticatedDocument:true,url:'https://chatgpt.com/',
  clickLatched:false,duplicateAttemptExists:false,manualStopPending:false,
  now:5000,stopEpoch:'session-fence-1',ownerFingerprint:'owner-fp-1',
  expectedVersion:1,attemptNonce:'native-attempt-2'};
 return {state,p};
}
const mutations=[
 ['safetyHold-object',s=>s.safetyHold={kind:'ORIGINAL_POSSIBLE_SEND'}],
 ['safetyHold-false-migrated',s=>s.safetyHold=false],
 ['requiresReview-true',s=>s.requiresReview=true],
 ['requiresReview-malformed',s=>s.requiresReview='pending'],
 ['acknowledgementReviewHold',s=>s.acknowledgementReviewHold=true],
 ['activeRollover-intent',s=>s.conversationRollover={reason:'SOURCE_REVIEW_PENDING'}],
 ['activeRollover-malformed',s=>s.conversationRollover=false],
 ['heldReservation',s=>s.heldIdleDistinctSuccessorReservation={nonce:'old'}],
 ['heldReservation-null-sticky',s=>s.heldIdleDistinctSuccessorReservation=null],
 ['heldPrepared',s=>s.heldIdleDistinctSuccessorPrepared={nonce:'old'}],
 ['heldOwner',s=>s.heldIdleDistinctSuccessorOwner={nonce:'old'}],
 ['archivalProvisionalIntent',s=>s.archivalProvisionalIntent={nonce:'old'}],
 ['nativePhysicalSendAttempt',s=>s.nativePhysicalSendAttempt={nonce:'old'}],
 ['preClickFailureWitness',s=>s.preClickFailureWitness={kind:'SEND_CONTROL_UNAVAILABLE',count:3}],
 ['lastAttemptOutcome',s=>s.lastAttemptOutcome={kind:'SUBMISSION_INTENT_PENDING'}],
 ['pendingTabRecreation',s=>s.tabRecreationPending={originalTabId:11}]
];
const {state,p}=fixtures();
assert(P.currentOccurrence(state),'Positive source occurrence must remain eligible for later proof');
assert(P.prepare(state,p),'Positive non-dispatchable preparation must remain eligible');
const rows=[];
for(const [name,mutate] of mutations) {
 const variant=structuredClone(state);
 mutate(variant);
 let error=null;
 try {
  assert.equal(P.currentOccurrence(variant),null,'must deny current occurrence: '+name);
  assert.equal(P.prepare(variant,p),null,'must deny native preparation: '+name);
  assert.equal(P.reserveAttempt(variant,p,P.prepare(state,p),
   {version:1,stop:false,priorityStop:null,runEpoch:state.runEpoch,
    epoch:p.stopEpoch,activeOwnerFingerprint:p.ownerFingerprint,attempts:{}}),
   null,'must deny durable Send reservation: '+name);
 } catch(e) {error=String(e.stack||e);}
 rows.push({name,pass:error===null,error});
}
const result={schema:'QA1367-16-hold-claim-rollback-and-CAS-denial-v1',
prototypeSHA256:SHA,sourceWiredIntoApplication:false,
nativeSendPerformed:0,caseCount:16,population:16,
passing:rows.filter(r=>r.pass).length,failed:rows.filter(r=>!r.pass).length,
rows};
fs.writeFileSync(output,JSON.stringify(result,null,2));
if(result.failed){console.error(JSON.stringify(rows.filter(x=>!x.pass)));process.exitCode=1;}
else console.log('QA1367_NEGATIVE16 '+result.passing);
