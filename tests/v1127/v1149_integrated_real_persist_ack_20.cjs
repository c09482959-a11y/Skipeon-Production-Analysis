'use strict';
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto'),
 assert=require('node:assert/strict');
const input=process.argv[2],output=process.argv[3];
assert(input&&output,'SOURCE_AND_RECEIPT_REQUIRED');
const bytes=fs.readFileSync(input),source=bytes.toString('utf8'),
 sourceSHA256=crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase();
function fn(name) {
 const i=source.indexOf(name),j=source.indexOf('\n}\n',i);
 assert(i>=0&&j>i,'SOURCE_FUNCTION_MISSING_'+name);
 return source.slice(i,j+3);
}
const funcs=[
 'function durableStateFingerprint(',
 'function sameDurableSerializedOwners(',
 'function sameCanonicalPromptArray(',
 'function serializedStorageMutation(',
 'function updateFencePhase(',
 'function recoveryOwnerFence(',
 'async function exactReadyPostwriteOwner(',
 'async function persistState(',
 'async function commitSubmissionAcknowledgment('
].map(fn).join('\n');
const results=[];
async function one(name,opts,expected){
 const counters={locks:0,reads:0,writes:0,session:0,remove:0,physicalSend:0,queueShift:0};
 const state={
   status:'RUNNING',phase:'SUBMITTING',runEpoch:'r-e1',tabId:19,
   targetUrl:'https://chatgpt.com/c/owned',queue:['native successor'],
   currentMessage:'native successor',sendAttempt:1,
   submissionClickLatchedAt:Date.now()-2500,
   submittedUserTurnCommitted:false,submittedUserTurnKey:null,
   userTurnKeysBefore:[],userCountBefore:0,
   sourceSequence:['native successor'],
   repeatSequence:['native successor'],repeatContinuously:false,
   cyclesCompleted:0,updatedAt:Date.now()-10000,
   dispatchObservationIntentAt:Date.now()-3000,
   dispatchObservationToken:'click-token-1',
   unresolvedSubmissions:[],acknowledgementReviewHold:false,
   requiresReview:false,lastAttemptOutcome:{kind:'NATIVE_RETURNED_UNCONFIRMED'}
 };
 const originalLatch=state.submissionClickLatchedAt,queueOriginal=JSON.stringify(state.queue);
 const saved=structuredClone(state);
 const local={automationState:saved,automationRunEpoch:'r-e1',automationUserStop:false,
   skipeonStopPriorityIntentV1:null,isRunning:true};
 const session={skipeonStopRecoveryFenceV1:null};
 if(opts.startStop)local.automationUserStop=true;
 if(opts.startSessionStop)session.skipeonStopRecoveryFenceV1={nonce:'emergency-stop'};
 if(opts.missingSessionFence)delete session.skipeonStopRecoveryFenceV1;
 if(opts.epochMismatch)local.automationRunEpoch='wrong-epoch';
 let gate='INIT';
 const navigator={locks:{request:async (_name,_mode,callback)=>{
    counters.locks++;return callback({name:'skipeon-canonical-storage-v1'});}}};
 const chrome={storage:{local:{
   get:async (_keys)=>{
     counters.reads++;
     if(opts.changeEpochDuringRead&&counters.reads===opts.changeEpochDuringRead)
      local.automationRunEpoch='successor-epoch';
     if(opts.changeStopDuringRead&&counters.reads===opts.changeStopDuringRead)
      local.automationUserStop=true;
     if(opts.savedMessageSwapDuringRead&&counters.reads===opts.savedMessageSwapDuringRead)
      local.automationState.currentMessage='forged-after-durable-ack';
     if(opts.savedTurnKeySwapDuringRead&&counters.reads===opts.savedTurnKeySwapDuringRead)
      local.automationState.submittedUserTurnKey='forged-turn-key-after-write';
     if(opts.failLocalRead&&counters.reads===opts.failLocalRead)
      throw Error('LOCAL_CONTROL_READ_UNAVAILABLE');
     return structuredClone(local);
   },
   set:async update=>{
     counters.writes++;
     if(opts.failWrite&&counters.writes===opts.failWrite)throw Error('SET_INJECTED_FAILURE');
     Object.assign(local,structuredClone(update));
     if(opts.sessionStopAfterWrite&&counters.writes===opts.sessionStopAfterWrite)
       session.skipeonStopRecoveryFenceV1={nonce:'stop-race-after-write'};
     if(opts.localStopAfterWrite&&counters.writes===opts.localStopAfterWrite)
       local.automationUserStop=true;
   },
   remove:async()=>{counters.remove++;}
  },session:{get:async ()=>{
   counters.session++;
   if(opts.sessionStopFromRead&&counters.session>=opts.sessionStopFromRead)
     session.skipeonStopRecoveryFenceV1={nonce:'stop-race'};
   if(opts.failSessionRead&&counters.session===opts.failSessionRead)
     throw Error('STOP_SESSION_UNAVAILABLE');
   return structuredClone(session);
  }}}};
 const ctx=vm.createContext({console,Date,Object,Array,Promise,JSON,Number,String,
  Set,Map,Boolean,Reflect,RegExp,Error,navigator,chrome});
 vm.runInContext([
  "const AUTOMATION_STATE_KEY='automationState';",
  "const AUTOMATION_EPOCH_KEY='automationRunEpoch';",
  "const AUTOMATION_STOP_KEY='automationUserStop';",
  "let lastPersistenceGate='INITIAL';",
  "let lastStateFingerprint=null;",
  "let lastStateWrittenAt=0;",
  "let redundantMessageCacheRemoved=true;",
  "let storageMutationChain=Promise.resolve();",
  "const TRANSIENT_STATE_WRITE_INTERVAL_MS=1000;",
  "let isRunning=true;",
  "let controllerGeneration=1;",
  "function queueDevelopmentTurnFileMirror(){}"
 ].join('\n')+'\n'+funcs,ctx);
 ctx.state=state;
 vm.runInContext('lastStateFingerprint=durableStateFingerprint(state,true)',ctx);
 let result,err;
 try{
  result=await ctx.commitSubmissionAcknowledgment(state,{
   submitted:true,userTurnKey:'verified-native-user-turn',userCount:1,
   busy:false,progressAssumed:false
  });
 }catch(e){err=String(e&&e.stack||e)}
 const activeState=state.phase,storedState=local.automationState?.phase;
 const afterFingerprint=vm.runInContext('lastStateFingerprint',ctx);
 const lastGate=vm.runInContext('lastPersistenceGate',ctx);
 const row={
   name,expected,actual:result??null,error:err??null,
   activePhase:activeState,savedPhase:storedState,activeStatus:state.status,
   savedStatus:local.automationState?.status,
   writes:counters.writes,reads:counters.reads,sessionReads:counters.session,
   lockCalls:counters.locks,
   savedQueue:JSON.stringify(local.automationState?.queue),queueStable:JSON.stringify(state.queue)===queueOriginal,
   activeLatch:state.submissionClickLatchedAt,
   savedLatch:local.automationState?.submissionClickLatchedAt,
   originalLatch,activeKey:state.submittedUserTurnKey??null,
   savedKey:local.automationState?.submittedUserTurnKey??null,
   emergencyStopDurable:Boolean(session.skipeonStopRecoveryFenceV1),
   localStopDurable:local.automationUserStop,
   originalSavedStateHadLatch:saved.submissionClickLatchedAt===originalLatch,
   gate:lastGate,
   physicalSends:counters.physicalSend,queueShifts:counters.queueShift
 };
 try{
  assert.ifError(err);
  assert.equal(result,expected);
  assert.equal(row.queueStable,true);
  assert.equal(row.savedQueue,queueOriginal);
  assert.equal(row.physicalSends,0);
  assert.equal(row.queueShifts,0);
  if(expected){
   assert.equal(row.activePhase,'WAITING');
   assert.equal(row.savedPhase,'WAITING');
   assert.equal(row.activeKey,'verified-native-user-turn');
   assert.equal(row.savedKey,'verified-native-user-turn');
   assert.equal(row.activeLatch,null);
   assert.equal(row.savedLatch,null);
   assert.equal(row.writes,1);
   assert.equal(row.lockCalls,1);
  }else if(opts.startSessionStop || opts.missingSessionFence || opts.failSessionRead ||
           opts.sessionStopFromRead && opts.sessionStopFromRead<=3){
   assert.equal(row.activePhase,'SUBMITTING');
   assert.equal(row.savedPhase,'SUBMITTING');
   assert.equal(row.savedLatch,originalLatch);
   assert.equal(row.writes,0);
  }else if(opts.startStop || opts.epochMismatch ||
           opts.sessionStopFromRead && opts.sessionStopFromRead<=3 ||
           opts.changeEpochDuringRead && opts.changeEpochDuringRead<=3 ||
           opts.changeStopDuringRead && opts.changeStopDuringRead<=3 ||
           opts.failLocalRead && opts.failLocalRead<=3){
   assert.equal(row.savedPhase,'SUBMITTING');
   assert.equal(row.writes,0);
   assert.equal(row.savedLatch,originalLatch);
   assert.equal(row.savedKey,null);
  }else if(opts.sessionStopAfterWrite || opts.localStopAfterWrite ||
           opts.sessionStopFromRead && opts.sessionStopFromRead>=4 ||
           opts.savedMessageSwapDuringRead || opts.savedTurnKeySwapDuringRead){
   assert.equal(row.savedPhase,'WAITING');
   assert.equal(row.activePhase,'SUBMITTING');
   assert.equal(row.writes,1);
   if(opts.savedTurnKeySwapDuringRead)
    assert.equal(row.savedKey,'forged-turn-key-after-write');
   else assert.equal(row.savedKey,'verified-native-user-turn');
   assert.equal(row.savedLatch,null);
   assert.equal(row.activeKey,null);
   assert.equal(row.activeLatch,originalLatch);
  }
  row.pass=true;
 }catch(e){row.pass=false;row.failure=String(e&&e.stack||e)}
 results.push(row);
}
(async()=>{
 await one('positive genuine user-turn evidence and durable WAITING',{},true);
 await one('existing session emergency Stop denies before WAITING',{startSessionStop:true},false);
 await one('missing emergency session key denies before WAITING',{missingSessionFence:true},false);
 await one('unavailable session read denies before WAITING',{failSessionRead:1},false);
 await one('Stop injected after initial proof but before commit',{sessionStopFromRead:4},false);
 await one('Stop materializes between final prewrite reads',{sessionStopFromRead:6},false);
 await one('Stop injected immediately after canonical WAITING write',{sessionStopAfterWrite:1},false);
 await one('local emergency Stop injected immediately after write',{localStopAfterWrite:1},false);
 await one('wrong durable run epoch rejected',{epochMismatch:true},false);
 await one('pre-existing local Manual Stop blocks WAITING',{startStop:true},false);
 await one('emergency session Stop becomes durable at first read',{sessionStopFromRead:1},false);
 await one('emergency session Stop becomes durable at second read',{sessionStopFromRead:2},false);
 await one('emergency session Stop becomes durable at third read',{sessionStopFromRead:3},false);
 await one('successor epoch wins before exact first proof',{changeEpochDuringRead:2},false);
 await one('local Stop wins before exact first proof',{changeStopDuringRead:2},false);
 await one('unavailable local read before exact proof',{failLocalRead:2},false);
 await one('Stop arrives during final acceptance read',{sessionStopFromRead:7},false);
 await one('Stop arrives at final acceptance session check',{sessionStopFromRead:9},false);
 await one('postwrite durable owner message tamper before final acknowledgement',
  {savedMessageSwapDuringRead:9},false);
 await one('postwrite durable user-turn key tamper before final acknowledgement',
  {savedTurnKeySwapDuringRead:10},false);
 const failing=results.filter(x=>!x.pass);
 const report={schema:'skipeon-v1145-exact-persistState-ack-WebLock-Stop-source-integration-v1',
   sourceSHA256,total:results.length,passed:results.length-failing.length,
   failing:failing.map(x=>({name:x.name,failure:x.failure,error:x.error})),
   results,noPhysicalSends:true,originalSourceUnmodified:true,
   releaseAuthority:false};
 fs.writeFileSync(output,JSON.stringify(report,null,2));
 console.log(JSON.stringify({sourceSHA256,total:report.total,passed:report.passed,
  failing:report.failing,receipt:output,release:'BLOCKED'}));
 if(failing.length)process.exitCode=2;
})().catch(e=>{console.error(e.stack||String(e));process.exitCode=3;});
