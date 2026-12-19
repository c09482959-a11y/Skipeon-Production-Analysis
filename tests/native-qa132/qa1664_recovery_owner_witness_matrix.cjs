'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..');
const source=fs.readFileSync(path.join(root,'application/background.js'),'utf8');
const hash=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
const baseline='349D109F9CFD4C79D40E2F80E3ED13F33CEE1078642F900A5D79C678FB504CC3';
assert.equal(hash(source),process.env.QA1664_EXPECTED_SHA||baseline,'Unexpected source subject');
const begin='function sameCanonicalPromptArray(',
 end='async function commitPreparedSubmissionIntent(';
const i=source.indexOf(begin),j=source.indexOf(end,i+begin.length);
assert.ok(i>=0&&j>i);
const extracted=source.slice(i,j);
assert.ok(extracted.includes('function recoveryOwnerFence('));
function state(){
 return {
  status:'RUNNING',phase:'SUBMITTING',runEpoch:'epoch-1664',
  tabId:33,targetUrl:'https://chatgpt.com/c/owned',
  queue:['message zero','message one'],
  sourceSequence:['message zero','message one'],
  repeatSequence:['message zero','message one'],
  repeatContinuously:false,cyclesCompleted:0,currentMessage:'message zero',
  sendAttempt:1,submissionClickLatchedAt:4567,
  userCountBefore:2,userTurnKeysBefore:['u1','u2'],
  maxUserTurnOrdinalBefore:2,dispatchObservationToken:'token-1664',
  dispatchObservationIntentAt:4580,
  unresolvedSubmissions:[{kind:'POSSIBLE_SEND',message:'message zero',possibleSubmission:true}],
  recentOccurrenceReceipts:[{id:'r1',kind:'POSSIBLE_SEND'}],
  sendPipelineHistory:[{kind:'INTENT_PENDING'}],
  archiveSourceGuard:null,archivalProvisionalIntent:null,archivedHoldResolution:null,
  heldIdleDistinctSuccessorReservation:null,heldIdleDistinctSuccessorOwner:null,
  heldIdleDistinctSuccessorPrepared:null,acknowledgementReviewHold:true,
  requiresReview:false,tabRecreationPending:null,conversationRollover:null,
  lastConversationRollover:null,archivedObservationReceipts:null,
  archivedObservationProbeCursor:0,
  lastAttemptOutcome:{kind:'SUBMISSION_INTENT_PENDING',clickedAt:4567},
  safetyHold:null,submittedUserTurnCommitted:false,submittedUserTurnKey:null,
  responseBusySeen:false
 };
}
const cases=[
 ['unchanged owner',(s,c)=>{},true],
 ['volatile controller stopped',(s,c)=>{c.isRunning=false},false],
 ['controller generation replaced',(s,c)=>{c.controllerGeneration++},false],
 ['status stopped',(s,c)=>{s.status='STOPPED'},false],
 ['run epoch replaced',(s,c)=>{s.runEpoch='successor'},false],
 ['tab rebound',(s,c)=>{s.tabId=44},false],
 ['target URL replaced',(s,c)=>{s.targetUrl='https://chatgpt.com/c/other'},false],
 ['current message replaced',(s,c)=>{s.currentMessage='other'},false],
 ['queue tail rewritten in place',(s,c)=>{s.queue[1]='different'},false],
 ['queue first element deleted',(s,c)=>{delete s.queue[0]},false],
 ['queue appended',(s,c)=>{s.queue.push('new')},false],
 ['source template altered',(s,c)=>{s.sourceSequence[1]='foreign'},false],
 ['repeat template altered',(s,c)=>{s.repeatSequence[1]='foreign'},false],
 ['unresolved receipt nested altered',(s,c)=>{s.unresolvedSubmissions[0].message='foreign'},false],
 ['recent occurrence nested altered',(s,c)=>{s.recentOccurrenceReceipts[0].kind='FOREIGN'},false],
 ['send pipeline nested altered',(s,c)=>{s.sendPipelineHistory[0].kind='FOREIGN'},false],
 ['last outcome nested altered',(s,c)=>{s.lastAttemptOutcome.kind='FOREIGN'},false],
 ['review hold revoked',(s,c)=>{s.acknowledgementReviewHold=false},false],
 ['submission click latch changed',(s,c)=>{s.submissionClickLatchedAt=5678},false],
 ['send attempt changed',(s,c)=>{s.sendAttempt=2},false],
 ['response busy changed',(s,c)=>{s.responseBusySeen=true},false],
 ['source guard adopted',(s,c)=>{s.archiveSourceGuard={nonce:'other'}},false],
 ['tab recreation owner adopted',(s,c)=>{s.tabRecreationPending={nonce:'other'}},false],
 ['rollover committed',(s,c)=>{s.conversationRollover={nonce:'other'}},false],
 ['user baseline count rewritten',(s,c)=>{s.userCountBefore++},false],
 ['user baseline keys changed in place',(s,c)=>{s.userTurnKeysBefore[1]='foreign-user'},false],
 ['user baseline keys replaced',(s,c)=>{s.userTurnKeysBefore=['u1','foreign-user']},false],
 ['pre-Send maximum user ordinal rewritten',(s,c)=>{s.maxUserTurnOrdinalBefore++},false],
 ['dispatch witness token replaced',(s,c)=>{s.dispatchObservationToken='different-token'},false],
 ['dispatch witness intent timestamp replaced',(s,c)=>{s.dispatchObservationIntentAt++},false],
 ['submission observed user key replaced',(s,c)=>{s.submittedUserTurnKey='foreign-user'},false]
];
const failed=[],passed=[];
for(const [name,mutate,expected] of cases){
 const s=state(),ctx=vm.createContext({isRunning:true,controllerGeneration:101,
  Object,Boolean,JSON,Number,Array});
 vm.runInContext(extracted,ctx,{filename:'qa1664-unmodified-real-recovery-owner-source.js'});
 const fence=ctx.recoveryOwnerFence(s);
 assert.equal(fence(),true,'Valid input should own recovery before '+name);
 mutate(s,ctx);
 const observed=Boolean(fence());
 if(observed!==expected)failed.push({name,expected,observed});
 else passed.push(name);
}
const output={
 schema:'QA1664_RECOVERY_OWNER_CANONICAL_SEND_WITNESS_DIFF_v1',
 exactSourceSHA256:hash(source),
 extractedSourceSHA256:hash(extracted),
 actualProductionFunction:'recoveryOwnerFence',
 cases:cases.length,passes:passed.length,failures:failed,
 sourceBoundNoMocks:true,physicalSends:0,
 mandatoryFrozenG16Credit:0,release:'BLOCKED'
};
console.log('QA1664_RECOVERY_OWNER_WITNESS_RED_GREEN '+JSON.stringify(output));
assert.equal(failed.length,0,'Stale owner guard failed to revoke on Send receipt identity mutation');
