'use strict';
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto'),
assert=require('node:assert/strict');
const path=process.argv[2],out=process.argv[3];
if(!path||!out)throw Error('EXACT_SOURCE_AND_RECEIPT_REQUIRED');
const buf=fs.readFileSync(path),source=buf.toString('utf8');
const hash=crypto.createHash('sha256').update(buf).digest('hex').toUpperCase();
function cut(a,z){const i=source.indexOf(a),j=source.indexOf(z,i+a.length);
 assert(i>=0&&j>i,a+' -> '+z);return source.slice(i,j);}
const actualAck=cut('async function commitSubmissionAcknowledgment(','// Text insertion evidence is separate from Send intent');
const bridge=cut('async function qa988PrototypeNativeOnceTerminalToCanonicalWaiting(','// QA708: READ-ONLY provenance recheck');
const exactReadyOwner=(()=>{const begin=source.indexOf('async function exactReadyPostwriteOwner('); const finish=source.indexOf('\n}\n',begin);assert(begin>=0&&finish>begin);return source.slice(begin,finish+2);})();
const reference='native successor';
function setup(o={}){
 const nonce='nonce987';
 const current={
  status:'RUNNING',phase:'READY',runEpoch:'run-stage',tabId:19,
  targetUrl:'https://chatgpt.com/',queue:[reference],
  currentMessage:null,sendAttempt:0,submissionClickLatchedAt:null,
  submittedUserTurnCommitted:false,submittedUserTurnKey:null,
  admittedStopPriorityNonce:null,
  archiveSourceGuard:{schema:'ARCHIVE_SOURCE_PRE_SEND_GUARD_V1',runEpoch:'run-stage',
   sourceMessage:'old possible Send'},
  heldIdleDistinctSuccessorOwner:{
   schema:'HELD_IDLE_DISTINCT_SUCCESSOR_OWNER_V1',
   runEpoch:'run-stage',newTabId:19,newDocumentId:'doc987',
   creationReceiptNonce:nonce,dispatchAuthorized:false,
   sourceAndNewAccountDigest:'account-match'},
  lastConversationRollover:{creationReceiptNonce:nonce},
  unresolvedSubmissions:[{message:'old possible Send',possibleSubmission:true,replayAllowed:false}]
 };
 const attemptKey='skipeon-qa630-physical-once-v1:'+nonce;
 const reportKey='skipeon-qa850-postclick-uncertain-v1:'+nonce;
 const now=Date.now()-10000;
 const attempt={
  schema:'QA630_PREPARED_SUCCESSOR_NATIVE_ONCE_V1',runEpoch:'run-stage',
  tabId:19,documentId:'doc987',creationReceiptNonce:nonce,
  nonce:'native-attempt-id',nextPromptDigest:'digest:'+reference,
  reservedAt:now-200
 };
 const report={
  schema:'QA850_NATIVE_CALL_REPORTED_UNCONFIRMED_V1',runEpoch:'run-stage',
  tabId:19,documentId:'doc987',creationReceiptNonce:nonce,
  attemptNonce:attempt.nonce,nextPromptDigest:attempt.nextPromptDigest,
  nativeAt:now,recordedAt:now+200,delivery:'UNCONFIRMED',
  reason:'NATIVE_CALL_RETURNED_DELIVERY_UNPROVEN'
 };
 const local={
  automationState:structuredClone(current),automationUserStop:false,
  automationRunEpoch:'run-stage',isRunning:true,
  skipeonStopPriorityIntentV1:null,[attemptKey]:attempt,[reportKey]:report
 };
 const counters={probes:0,reads:0,writes:0,acks:0,sourceChecks:0,accountChecks:0,sessionReads:0};
 const durableWrites=[];
 let active=true;
 const proof={
  schema:'QA867_READ_ONLY_NATIVE_TERMINAL_OBSERVATION_V1',
  kind:'READ_ONLY_TERMINAL_CANDIDATE_NOT_CREDIT',
  deliveryAcknowledged:false,dispatchAuthorized:false,queueAdvanceAuthorized:false,
  runEpoch:'run-stage',tabId:19,documentId:'doc987',
  creationReceiptNonce:nonce,nextPromptDigest:'digest:'+reference,
  userTurnKey:'physical-user-turn',assistantSignature:'response-signature',
  observedUrl:'https://chatgpt.com/c/123',observedAt:Date.now()
 };
 const ctx=vm.createContext({
  Date,Array,Object,Boolean,Number,String,RegExp,Set,JSON,console,
  AUTOMATION_STATE_KEY:'automationState',
  AUTOMATION_STOP_KEY:'automationUserStop',
  AUTOMATION_EPOCH_KEY:'automationRunEpoch',
  isRunning:true,
  archivedTabSessionProofKey:val=>val===nonce,
  readyBusyTurnFingerprint:values=>'digest:'+values.join('|'),
  recoveryOwnerFence:()=>()=>active,
  qa867PrototypeObserveNativeOnceTerminalNoAdvance:async ()=>{
   counters.probes++;
   if(o.stopOnProbe===counters.probes){active=false;local.automationUserStop=true;}
   if(o.changeRunOnProbe===counters.probes)local.automationRunEpoch='other-epoch';
   if(o.changeQueueOnProbe===counters.probes)local.automationState.queue=['different','later'];
   if(o.probeUnavailable===counters.probes)return null;
   const p={...proof};
   if(counters.probes===2&&!o.forceEqualTimestamp&&!o.aliasProof) p.observedAt=proof.observedAt+1;
   if(o.firstProofPatch&&counters.probes===1)Object.assign(p,o.firstProofPatch);
   if(o.secondProofPatch&&counters.probes===2)Object.assign(p,o.secondProofPatch);
   return o.aliasProof?proof:p;
  },
  chrome:{storage:{session:{get:async ()=>{counters.sessionReads++;return o.sessionGetReject?Promise.reject(Error('SESSION_STOP_READ_UNAVAILABLE')):(o.sessionFenceMissing?{}:{skipeonStopRecoveryFenceV1:o.sessionStopFencePresent||(o.sessionStopFromRead&&counters.sessionReads>=o.sessionStopFromRead)?{nonce:'STOP'}:null});}},local:{get:async ()=>{
   counters.reads++;
   if(o.storageThrowsAt===counters.reads)throw Error('storage blocked');
   if(o.stopOnRead===counters.reads){local.automationUserStop=true;active=false;}
   if(o.changePriorityOnRead===counters.reads)local.skipeonStopPriorityIntentV1={nonce:'new-stop'};
   if(o.changeSavedQueueOnRead===counters.reads)local.automationState.queue=['changed'];
   return local;
  }}}},
  sameDurableSerializedOwners:(a,b)=>a===b,
  durableStateFingerprint:s=>JSON.stringify(s),
  readBoundChatGPTSessionIdentity:async()=>{
   counters.accountChecks++;
   return o.accountMismatch?'different-account':'account-match';
  },
  verifyArchivalSourceGuard:async ()=>{
   counters.sourceChecks++;
   return !o.sourceNotQuiet && !(!active);
  },
  persistState:async candidate=>{
   counters.writes++;
   if(o.rejectWrite===counters.writes)return false;
   local.automationState=structuredClone(candidate);
   durableWrites.push(structuredClone(candidate));
   if(o.stopAfterWrite===counters.writes){active=false;local.automationUserStop=true;}
   return true;
  }
 });
 vm.runInContext(exactReadyOwner,ctx);
 vm.runInContext(actualAck,ctx);
 vm.runInContext(bridge,ctx);
 return {ctx,state:current,counters,local,durableWrites,proof,attempt,report,
  stop:()=>{active=false;local.automationUserStop=true;}};
}
const cases=[];
async function test(name,opts,mutate,expected,extra){
 const x=setup(opts||{});
 if(mutate)mutate(x);
 const initial=JSON.stringify(x.state),queue=JSON.stringify(x.state.queue),
   originalGuard=JSON.stringify(x.state.archiveSourceGuard),
   oldLedger=JSON.stringify(x.state.unresolvedSubmissions);
 let outcome,err;
 try{outcome=await x.ctx.qa988PrototypeNativeOnceTerminalToCanonicalWaiting(x.state);}
 catch(e){err=String(e.stack||e);}
 let pass=false,why='';
 try{
  assert.ifError(err);
  assert.equal(outcome,expected,name);
  assert.equal(JSON.stringify(x.state.queue),queue);
  assert.equal(JSON.stringify(x.state.archiveSourceGuard),originalGuard);
  assert.equal(JSON.stringify(x.state.unresolvedSubmissions),oldLedger);
  if(expected){
   assert.equal(x.state.phase,'WAITING');
   assert.equal(x.state.currentMessage,reference);
   assert.equal(x.state.sendAttempt,1);
   assert.equal(x.state.targetUrl,'https://chatgpt.com/c/123');
   assert.equal(x.state.submittedUserTurnKey,'physical-user-turn');
   assert.equal(x.state.submissionClickLatchedAt,null);
   assert.equal(x.counters.writes,2);
   assert.equal(x.durableWrites[0].phase,'SUBMITTING');
   assert.equal(x.durableWrites[0].submissionClickLatchedAt,x.report.nativeAt);
   assert.equal(x.durableWrites[1].phase,'WAITING');
  }else if(x.counters.writes===0){
   assert.equal(JSON.stringify(x.state),initial);
  }
  if(extra)extra(x);
  pass=true;
 }catch(e){why=String(e.stack||e).slice(0,1100);}
 cases.push({name,pass,expected,actual:outcome,error:err||why,
  probes:x.counters.probes,reads:x.counters.reads,writes:x.counters.writes,
  savedPhase:x.local.automationState.phase,activePhase:x.state.phase,
  savedSendLatch:x.local.automationState.submissionClickLatchedAt||null,
  clickCalls:0,queueShiftCalls:0});
}
(async()=>{
 await test('positive exact native once to committed WAITING',{},null,true);
 await test('preflight no source archive',{},x=>{x.state.archiveSourceGuard=null;},false);
 await test('preflight missing physical owner',{},x=>{x.state.heldIdleDistinctSuccessorOwner=null;},false);
 await test('preflight owner dispatch flag must stay false',{},x=>{x.state.heldIdleDistinctSuccessorOwner.dispatchAuthorized=true;},false);
 await test('preflight wrong phase WAITING',{},x=>{x.state.phase='WAITING';},false);
 await test('preflight stale currentMessage',{},x=>{x.state.currentMessage='stale';},false);
 await test('preflight positive prior attempt',{},x=>{x.state.sendAttempt=1;},false);
 await test('preflight latched old click',{},x=>{x.state.submissionClickLatchedAt=13;},false);
 await test('preflight wrong account target',{},x=>{x.state.targetUrl='https://chatgpt.com/c/old';},false);
 await test('preflight no pending queue',{},x=>{x.state.queue=[];},false);
 await test('preflight old committed user turn',{},x=>{x.state.submittedUserTurnCommitted=true;},false);
 await test('first observer cannot prove native terminal',{probeUnavailable:1},null,false);
 await test('second observer cannot prove native terminal',{probeUnavailable:2},null,false);
 await test('first forged proof cannot grant dispatch',{firstProofPatch:{dispatchAuthorized:true}},null,false);
 await test('second forged response key rejected',{secondProofPatch:{userTurnKey:'foreign-key'}},null,false);
 await test('second different assistant response rejected',{secondProofPatch:{assistantSignature:'foreign-response'}},null,false);
 await test('second moved conversation rejected',{secondProofPatch:{observedUrl:'https://chatgpt.com/c/different'}},null,false);
 await test('second fallback key rejected',{secondProofPatch:{userTurnKey:'fallback-turn-22'}},null,false);
 await test('Stop while first DOM probe pending',{stopOnProbe:1},null,false);
 await test('Stop while second DOM probe pending',{stopOnProbe:2},null,false);
 await test('queue replacement during second probe',{changeQueueOnProbe:2},null,false);
 await test('epoch replacement during second probe',{changeRunOnProbe:2},null,false);
 await test('first durable storage read refused',{storageThrowsAt:1},null,false);
 await test('last durable storage read refused',{storageThrowsAt:2},null,false);
 await test('new Stop while final durable read pending',{stopOnRead:2},null,false);
 await test('new Stop priority while final durable read pending',{changePriorityOnRead:2},null,false);
 await test('changed saved queue before final writer',{changeSavedQueueOnRead:2},null,false);
 await test('physical account changed',{accountMismatch:true},null,false);
 await test('old uncertain source is no longer quiet',{sourceNotQuiet:true},null,false);
 await test('no native report exists',{},x=>{delete x.local['skipeon-qa850-postclick-uncertain-v1:nonce987'];},false);
 await test('native attempt belonged to different document',{},x=>{x.attempt.documentId='wrong-document';},false);
 await test('native report nonce does not match attempt',{},x=>{x.report.attemptNonce='foreign-attempt';},false);
 await test('native report from future is denied',{},x=>{x.report.nativeAt=Date.now()+500000;},false);
 await test('first canonical SUBMITTING durability write rejects',{rejectWrite:1},null,false,
  x=>{assert.equal(x.state.phase,'READY');assert.equal(x.counters.writes,1);});
 await test('Stop after durable SUBMITTING before memory commit',{stopAfterWrite:1},null,false,
  x=>{assert.equal(x.state.phase,'READY');assert.equal(x.local.automationState.phase,'SUBMITTING');assert.equal(x.counters.writes,1);});
 await test('canonical WAITING durability write rejects',{rejectWrite:2},null,false,
  x=>{assert.equal(x.state.phase,'SUBMITTING');assert.equal(x.state.submissionClickLatchedAt,x.report.nativeAt);
   assert.equal(x.local.automationState.phase,'SUBMITTING');assert.equal(x.counters.writes,2);});
 await test('two observations with same physical timestamp must fail closed',{forceEqualTimestamp:true},null,false);
 await test('same observation object reused cannot constitute second independent observation',{aliasProof:true},null,false);
 await test('session Stop-fence marker denies exact durable WAITING postwrite',{sessionStopFencePresent:true},null,false,
  x=>{assert.equal(x.state.phase,'SUBMITTING');assert.equal(x.local.automationState.phase,'SUBMITTING');assert.equal(x.counters.writes,1);});
 await test('missing session Stop-fence key denies exact durable WAITING postwrite',{sessionFenceMissing:true},null,false,
  x=>{assert.equal(x.state.phase,'SUBMITTING');assert.equal(x.local.automationState.phase,'SUBMITTING');assert.equal(x.counters.writes,1);});
 await test('failed session Stop-fence read denies exact durable WAITING postwrite',{sessionGetReject:true},null,false,
  x=>{assert.equal(x.state.phase,'SUBMITTING');assert.equal(x.local.automationState.phase,'SUBMITTING');assert.equal(x.counters.writes,1);});
 await test('emergency Stop becomes durable during second prewrite session read',
  {sessionStopFromRead:2},null,false,
  x=>{assert.equal(x.counters.writes,1);assert.equal(x.local.automationState.phase,'SUBMITTING');
      assert.equal(x.state.phase,'SUBMITTING');assert.equal(x.counters.sessionReads,2);});
 await test('emergency Stop becomes durable during final prewrite session read',
  {sessionStopFromRead:3},null,false,
  x=>{assert.equal(x.counters.writes,1);assert.equal(x.local.automationState.phase,'SUBMITTING');
      assert.equal(x.state.phase,'SUBMITTING');assert.equal(x.counters.sessionReads,3);});
 await test('postwrite racing Stop holds active in-memory owner and never replays',
  {sessionStopFromRead:4},null,false,
  x=>{assert.equal(x.counters.writes,2);assert.equal(x.local.automationState.phase,'WAITING');
      assert.equal(x.state.phase,'SUBMITTING');assert.equal(x.state.submittedUserTurnKey,null);
      assert.equal(x.state.submissionClickLatchedAt,x.report.nativeAt);
      assert.equal(x.state.queue.length,1);assert.ok(x.counters.sessionReads>=4);});
 await test('late Stop at final postwrite session read retains one native-once latch',
  {sessionStopFromRead:6},null,false,
  x=>{assert.equal(x.counters.writes,2);assert.equal(x.local.automationState.phase,'WAITING');
      assert.equal(x.state.phase,'SUBMITTING');assert.equal(x.state.submittedUserTurnKey,null);
      assert.equal(x.state.submissionClickLatchedAt,x.report.nativeAt);
      assert.equal(x.state.queue.length,1);assert.equal(x.counters.sessionReads,6);});
 const failed=cases.filter(x=>!x.pass);
 const summary={schema:'QA1126-exact-current-single-occurrence-native-terminal-same-time-negative-v1',
  sourceSHA256:hash,testCount:cases.length,passing:cases.length-failed.length,
  failed:failed.length,physicalSends:0,queueShifts:0,sourceUnwired:true,
  cases};
 fs.writeFileSync(out,JSON.stringify(summary,null,2));
 console.log(JSON.stringify({receipt:out,sourceSHA256:hash,
 testCount:summary.testCount,passing:summary.passing,
 failing:failed.map(x=>({name:x.name,error:x.error,actual:x.actual})),
 release:'BLOCKED'}));
 if(failed.length)process.exitCode=2;
})().catch(e=>{console.error(e.stack||String(e));process.exitCode=2;});
