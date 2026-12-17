'use strict';
// QA1059 NOT-WIRED design prototype. No Chrome APIs, Sends, installs or app imports.
const crypto=require('node:crypto');
const hash=x=>crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex');
const id=(epoch,cycle,ordinal)=>epoch+'/'+cycle+'/'+ordinal;
function denseStrings(xs){
 return Array.isArray(xs)&&xs.length>0&&Array.from(xs).every(
  (v,i)=>Object.hasOwn(xs,i)&&typeof v==='string'&&v.length>0);
}
function safeEqual(a,b){
 return Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&
 Array.from(a).every((v,i)=>Object.hasOwn(a,i)&&Object.hasOwn(b,i)&&v===b[i]);
}
function currentOccurrence(s){
 if(!s||s.status!=='RUNNING'||s.phase!=='READY'||
  // QA1367: no later queue occurrence may inherit the archived first
  // Send while any other active review, possible Send or rollover owner
  // remains unresolved. Presence of a legacy owner is sticky even if
  // an older JSON snapshot encoded it as false/null.
  (s.requiresReview!=null && s.requiresReview!==false)||
  (s.acknowledgementReviewHold!=null &&
    s.acknowledgementReviewHold!==false)||
  (s.safetyHold!==undefined && s.safetyHold!==null)||
  (s.conversationRollover!==undefined && s.conversationRollover!==null)||
  (s.tabRecreationPending!==undefined && s.tabRecreationPending!==null)||
  (s.preClickFailureWitness!==undefined && s.preClickFailureWitness!==null)||
  (s.lastAttemptOutcome!==undefined && s.lastAttemptOutcome!==null)||
  ['heldIdleDistinctSuccessorReservation',
   'heldIdleDistinctSuccessorPrepared',
   'heldIdleDistinctSuccessorOwner','archivalProvisionalIntent',
   'nativePhysicalSendAttempt'].some(key=>Object.hasOwn(s,key))||
  typeof s.runEpoch!=='string'||!s.runEpoch||
  !Number.isSafeInteger(s.cyclesCompleted)||s.cyclesCompleted<0||
  s.currentMessage!==null||s.sendAttempt!==0||
  s.submissionClickLatchedAt!==null||
  s.submittedUserTurnCommitted===true||Boolean(s.submittedUserTurnKey)||
  !denseStrings(s.repeatSequence)||!denseStrings(s.queue)||
  !safeEqual(s.queue,s.repeatSequence.slice(s.repeatSequence.length-s.queue.length))||
  !Array.isArray(s.unresolvedSubmissions)||!Array.isArray(s.recentOccurrenceReceipts)||
  // A sparse original Send ledger is missing history, not empty evidence.
  !Array.from(s.unresolvedSubmissions).every((x,i)=>
   Object.hasOwn(s.unresolvedSubmissions,i)&&x&&
   typeof x==='object'&&!Array.isArray(x)))
  return null;
 const cycle=s.cyclesCompleted+1,ordinal=s.repeatSequence.length-s.queue.length+1;
 if(ordinal<2||ordinal>s.repeatSequence.length)return null;
 const g=s.archiveSourceGuard;
 if(!g||g.schema!=='ARCHIVE_SOURCE_PRE_SEND_GUARD_V1'||
  g.runEpoch!==s.runEpoch||g.sourceMessage!==s.repeatSequence[0]||
  typeof g.sourceUrl!=='string'||!g.sourceUrl.startsWith('https://chatgpt.com/')||
  !Number.isSafeInteger(g.sourceTabId)||g.sourceTabId<1||
  typeof g.documentId!=='string'||!g.documentId||
  !Number.isSafeInteger(g.clickLatchedAt)||g.clickLatchedAt<=0)return null;
 // Every record attributed to the same physical source click must be
 // unambiguous. Do not ignore a contradictory message or replayable twin.
 const original=s.unresolvedSubmissions.filter(x=>x&&
  x.runEpoch===g.runEpoch&&x.sourceTabId===g.sourceTabId&&
  x.sourceUrlAtSend===g.sourceUrl&&
  x.sourceClickIntentAt===g.clickLatchedAt);
 if(original.length!==1||original[0].replayAllowed!==false||
    original[0].possibleSubmission!==true||
    original[0].message!==g.sourceMessage)return null;
 const cohort=s.recentOccurrenceReceipts.filter(x=>x&&x.runEpoch===s.runEpoch&&x.cycle===cycle);
 if(cohort.length!==ordinal-1||!Array.from(s.recentOccurrenceReceipts).every((x,i)=>Object.hasOwn(s.recentOccurrenceReceipts,i)&&x))return null;
 for(let o=1;o<ordinal;o++){
  const hits=s.recentOccurrenceReceipts.filter(x=>x&&
   x.runEpoch===s.runEpoch&&x.cycle===cycle&&
   x.ordinal===o&&x.id===id(s.runEpoch,cycle,o));
  if(hits.length!==1||!['UNRESOLVED','VERIFIED_RESPONSE'].includes(hits[0].kind))return null;
  if(o===1&&cycle===1&&hits[0].kind!=='UNRESOLVED')return null;
  if(o===1&&cycle>1&&hits[0].kind!=='VERIFIED_RESPONSE')return null;
  if((o>1||cycle>1)&&(hits[0].kind!=='VERIFIED_RESPONSE'||
   hits[0].messageSha256!==hash(s.repeatSequence[o-1])))return null;
 }
 return {runEpoch:s.runEpoch,cycle,ordinal,
  occurrenceId:id(s.runEpoch,cycle,ordinal),sourceDigest:hash(g),
  sourceUnresolvedDigest:hash(original[0]),templateDigest:hash(s.repeatSequence),
  suffixDigest:hash(s.queue),previousReceiptsDigest:hash(
    s.recentOccurrenceReceipts.filter(x=>x&&x.runEpoch===s.runEpoch&&
     x.cycle===cycle&&x.ordinal<ordinal)),
  promptDigest:hash(s.queue[0])};
}
function prepare(s,p){
 const x=currentOccurrence(s);
 if(!x||!p||p.stop!==false||p.priorityStop!==null||
  p.runEpoch!==x.runEpoch||p.isRunning!==true||
  !Number.isSafeInteger(p.tabId)||p.tabId<1||
  p.tabId===s.archiveSourceGuard.sourceTabId||
  !Number.isSafeInteger(p.windowId)||p.windowId<0||
  typeof p.documentId!=='string'||!p.documentId||
  typeof p.accountDigest!=='string'||!p.accountDigest||
  p.accountDigest!==p.sourceAccountDigest||
  typeof p.creationNonce!=='string'||!p.creationNonce||
  p.creationNonce===p.sourceCreationNonce||
  typeof p.occurrenceNonce!=='string'||!p.occurrenceNonce||
  p.occurrenceNonce===p.previousOccurrenceNonce||
  p.extensionCreated!==true||p.authenticatedDocument!==true||
  p.url!=='https://chatgpt.com/'||
  p.clickLatched||p.duplicateAttemptExists||p.manualStopPending||
  !Number.isSafeInteger(p.now)||p.now<1)
  return null;
 return {schema:'QA1061_MULTI_OCCURRENCE_NONDISPATCHABLE_V1',...x,
  tabId:p.tabId,windowId:p.windowId,documentId:p.documentId,
  creationNonce:p.creationNonce,occurrenceNonce:p.occurrenceNonce,accountDigest:p.accountDigest,
  stopEpoch:p.stopEpoch||null,preparedAt:p.now,
  dispatchAuthorized:false,terminalAccepted:false,creditAuthorized:false};
}
function ownerIntact(s,p,owner){
 const expected=prepare(s,p);
 return Boolean(expected&&owner&&Object.keys(expected).length===Object.keys(owner).length&&
  Object.keys(expected).every(k=>Object.hasOwn(owner,k)&&
   (k==='preparedAt'?Number.isSafeInteger(owner[k])&&owner[k]>0&&owner[k]<=p.now:
    owner[k]===expected[k])));
}
// QA1148: A new physical attempt cannot be admitted atop ambiguous,
 // replayable, malformed, future-dated, or duplicated durable history.
 // This remains a non-dispatchable protocol prototype.
function historicalIntentLedgerSafe(attempts, now) {
 if (!attempts || typeof attempts!=='object' || Array.isArray(attempts) ||
     !Number.isSafeInteger(now) || now<1) return false;
 const ids=new Set(),nonces=new Set();
 const fields=['schema','occurrenceId','runEpoch','documentId','tabId',
  'creationNonce','occurrenceNonce','nonce','promptDigest','suffixDigest',
  'sourceDigest','createdAt','possibleSend','replayAllowed'];
 for(const [key,x] of Object.entries(attempts)){
  if(!x || typeof x!=='object' || Array.isArray(x) ||
     Object.keys(x).length!==fields.length ||
     fields.some(k=>!Object.hasOwn(x,k)) ||
     x.schema!=='QA1061_PER_OCCURRENCE_ONE_USE_INTENT_V1' ||
     typeof x.occurrenceId!=='string' || !x.occurrenceId ||
     typeof x.runEpoch!=='string' || !x.runEpoch ||
     typeof x.documentId!=='string' || !x.documentId ||
     !Number.isSafeInteger(x.tabId) || x.tabId<1 ||
     typeof x.creationNonce!=='string' || !x.creationNonce ||
     typeof x.occurrenceNonce!=='string' || x.occurrenceNonce!==key ||
     typeof x.nonce!=='string' || !x.nonce || x.nonce!==x.nonce.trim() ||
     typeof x.promptDigest!=='string' || !x.promptDigest ||
     typeof x.suffixDigest!=='string' || !x.suffixDigest ||
     typeof x.sourceDigest!=='string' || !x.sourceDigest ||
     !Number.isSafeInteger(x.createdAt) || x.createdAt<1 ||
     x.createdAt>now || x.possibleSend!==true ||
     x.replayAllowed!==false ||
     ids.has(x.occurrenceId) || nonces.has(x.nonce))
   return false;
  ids.add(x.occurrenceId);
  nonces.add(x.nonce);
 }
 return true;
}
function reserveAttempt(s,p,owner,durable){
 if(!ownerIntact(s,p,owner)||!durable||
  typeof p.attemptNonce!=='string'||!p.attemptNonce||
  p.attemptNonce!==p.attemptNonce.trim()||
  !Number.isSafeInteger(durable.version)||durable.version<0||
  durable.version>=Number.MAX_SAFE_INTEGER||
  !Number.isSafeInteger(p.expectedVersion)||
  durable.version!==p.expectedVersion||
  !durable.attempts||typeof durable.attempts!=='object'||
  Array.isArray(durable.attempts)||
  !historicalIntentLedgerSafe(durable.attempts,p.now)||
  durable.stop!==false||durable.priorityStop!==null||
  durable.runEpoch!==owner.runEpoch||
  durable.epoch!==p.stopEpoch||
  durable.activeOwnerFingerprint!==p.ownerFingerprint||
  Object.hasOwn(durable.attempts||{},owner.occurrenceNonce)||
  Object.values(durable.attempts||{}).some(x=>
   !x||typeof x!=='object'||typeof x.occurrenceId!=='string'||
   typeof x.runEpoch!=='string'||typeof x.nonce!=='string'||!x.nonce||
   x.nonce===p.attemptNonce||
   x.occurrenceId===owner.occurrenceId||
   (x.runEpoch===owner.runEpoch&&
   (x.occurrenceId===owner.occurrenceId||
    x.occurrenceNonce===owner.occurrenceNonce||
    (x.documentId===owner.documentId&&
     !s.recentOccurrenceReceipts.some(r=>r&&
      r.id===x.occurrenceId&&r.runEpoch===owner.runEpoch&&
      r.kind==='VERIFIED_RESPONSE'&&
      r.messageSha256===x.promptDigest))))))
  return null;
 const receipt={schema:'QA1061_PER_OCCURRENCE_ONE_USE_INTENT_V1',
  occurrenceId:owner.occurrenceId,runEpoch:owner.runEpoch,
  documentId:owner.documentId,tabId:owner.tabId,
  creationNonce:owner.creationNonce,occurrenceNonce:owner.occurrenceNonce,nonce:p.attemptNonce,
  promptDigest:owner.promptDigest,suffixDigest:owner.suffixDigest,
  sourceDigest:owner.sourceDigest,createdAt:p.now,
  possibleSend:true,replayAllowed:false};
 if(typeof receipt.nonce!=='string'||!receipt.nonce)return null;
 // Mock of the mandatory atomic canonical storage intent write. No click.
 return {attempts:{...durable.attempts,[owner.occurrenceNonce]:receipt},
  version:durable.version+1,stop:false,priorityStop:null,
  epoch:durable.epoch,runEpoch:durable.runEpoch,
  activeOwnerFingerprint:durable.activeOwnerFingerprint};
}
function terminalCredit(s,p,owner,durable,observations){
 if(!ownerIntact(s,p,owner)||!durable||
  durable.stop!==false||durable.priorityStop!==null||
  durable.runEpoch!==owner.runEpoch||durable.epoch!==p.stopEpoch||
  !Number.isSafeInteger(durable.version)||durable.version<1||
  durable.version>=Number.MAX_SAFE_INTEGER||
  !Number.isSafeInteger(p.expectedVersion)||
  durable.version!==p.expectedVersion||
  durable.activeOwnerFingerprint!==p.ownerFingerprint||
  !Array.isArray(observations)||observations.length!==2||
  // The intent ledger must be an object and may never contain a second
  // occurrence that can claim this nonce or physical queue ordinal.
  !durable.attempts||typeof durable.attempts!=='object'||
  Array.isArray(durable.attempts)||
  !historicalIntentLedgerSafe(durable.attempts,p.now)||
  Object.entries(durable.attempts).some(([key,x])=>
   key!==owner.occurrenceNonce&&
   (!x||typeof x!=='object'||Array.isArray(x)||
    x.schema!=='QA1061_PER_OCCURRENCE_ONE_USE_INTENT_V1'||
    typeof x.nonce!=='string'||!x.nonce||
    typeof x.occurrenceId!=='string'||!x.occurrenceId||
    typeof x.runEpoch!=='string'||!x.runEpoch||
    typeof x.documentId!=='string'||!x.documentId||
    typeof x.occurrenceNonce!=='string'||x.occurrenceNonce!==key||
    !Number.isSafeInteger(x.createdAt)||x.createdAt<1||
    x.replayAllowed!==false||x.possibleSend!==true||
    x.nonce===p.attemptNonce||x.occurrenceId===owner.occurrenceId)))
  return null;
 const attempt=durable.attempts[owner.occurrenceNonce];
 if(!attempt||attempt.schema!=='QA1061_PER_OCCURRENCE_ONE_USE_INTENT_V1'||
  attempt.occurrenceId!==owner.occurrenceId||
  attempt.runEpoch!==owner.runEpoch||
  attempt.tabId!==owner.tabId||
  attempt.nonce!==p.attemptNonce||
  !Number.isSafeInteger(attempt.createdAt)||attempt.createdAt<1||
  attempt.createdAt>p.now||
  attempt.sourceDigest!==owner.sourceDigest||
  attempt.promptDigest!==owner.promptDigest||
  attempt.suffixDigest!==owner.suffixDigest||
  attempt.documentId!==owner.documentId||
  attempt.creationNonce!==owner.creationNonce||
  attempt.occurrenceNonce!==owner.occurrenceNonce||
  attempt.replayAllowed!==false||attempt.possibleSend!==true)return null;
 for(let i=0;i<2;i++){
  const o=observations[i];
  if(!o||o.runEpoch!==owner.runEpoch||
   o.occurrenceId!==owner.occurrenceId||
   o.creationNonce!==owner.creationNonce||
   o.occurrenceNonce!==owner.occurrenceNonce||
   o.tabId!==owner.tabId||o.documentId!==owner.documentId||
   o.accountDigest!==owner.accountDigest||o.promptDigest!==owner.promptDigest||
   o.url!=='https://chatgpt.com/'||
   typeof o.userTurnKey!=='string'||!o.userTurnKey||
   o.userTurnKey!==o.userTurnKey.trim()||
   /^fallback-turn-/i.test(o.userTurnKey)||
   typeof o.assistantSignature!=='string'||!o.assistantSignature||
   !Number.isSafeInteger(o.observedAt)||o.observedAt<attempt.createdAt||
   o.observedAt>p.now||o.terminalConfirmed!==true||
   o.originalSourceStillQuarantined!==true)return null;
 }
 if(observations[0].userTurnKey!==observations[1].userTurnKey||
  observations[0].assistantSignature!==observations[1].assistantSignature||
  observations[0]===observations[1]||
  observations[0].observedAt>=observations[1].observedAt||
  // Each physical turn can certify exactly one queue occurrence.
  // Reject a key already retained in immutable occurrence history.
  s.recentOccurrenceReceipts.some(r=>r&&r.userTurnKey===observations[0].userTurnKey))
  return null;
 const next=structuredClone(s);
 next.recentOccurrenceReceipts.push({
  id:owner.occurrenceId,runEpoch:owner.runEpoch,
  cycle:owner.cycle,ordinal:owner.ordinal,kind:'VERIFIED_RESPONSE',
  messageSha256:owner.promptDigest,
  userTurnKey:observations[0].userTurnKey,
  responseObservedAt:observations[1].observedAt,
  committedAt:p.now});
 next.queue=next.queue.slice(1);
 next.phase='READY';next.currentMessage=null;next.sendAttempt=0;
 next.submissionClickLatchedAt=null;next.submittedUserTurnCommitted=false;
 next.submittedUserTurnKey=null;next.lastAttemptOutcome=null;
 if(hash(next.archiveSourceGuard)!==owner.sourceDigest)return null;
 // Detached candidate; application would need full canonical CAS write.
 return {next,attemptNonce:attempt.nonce,
  expectedDurableVersion:durable.version,ownerFingerprint:p.ownerFingerprint};
}
module.exports={currentOccurrence,prepare,ownerIntact,
 reserveAttempt,terminalCredit,denseStrings,safeEqual,hash};
