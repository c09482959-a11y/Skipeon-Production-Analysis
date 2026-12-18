'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const bytes=fs.readFileSync(process.argv[2]),src=bytes.toString('utf8'),out=process.argv[3];
const sourceSHA256=crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase();
function exact(start){const a=src.indexOf(start),b=src.indexOf('\n}\n',a)+2;
 assert(a>=0&&b>a,'current source region missing '+start);return src.slice(a,b);}
const realOwner=[
exact('function durableStateFingerprint(state, running) {'),
exact('function sameDurableSerializedOwners(left, right) {'),
exact('async function exactReadyPostwriteOwner(next, stillOwned) {')].join('\n');
const handlers={
 terminal:exact('async function commitTerminalResponseOutcome(state, outcome) {'),
 baseline:exact('async function establishSubmissionBaseline(state, safeWindow) {')};
assert(/persistState\(next, true(?:, true)?\)/.test(handlers.terminal));
assert(/persistState\(next, true(?:, true)?\)/.test(handlers.baseline));
let cases=[];
async function check(which,name,options={}){
 let writes=0,strict=false,localReads=0,sessionReads=0;
 const state={status:'RUNNING',phase:which==='terminal'?'WAITING':'READY',
  runEpoch:'qa1506-synthetic-owner',tabId:22,targetUrl:'https://chatgpt.com/c/qa1506',
  queue:['qa1506 inert item','preserved saved item'],
  currentMessage:which==='terminal'?'qa1506 inert item':null,
  sendAttempt:which==='terminal'?1:0,
  responseStartedAt:which==='terminal'?1000:null,
  submittedUserTurnKey:which==='terminal'?'qa1506-physical-key':null,
  lastAttemptOutcome:null};
 const oldState=JSON.parse(JSON.stringify(state));
 const local={automationRunEpoch:'qa1506-synthetic-owner',automationUserStop:false,
  skipeonStopPriorityIntentV1:null};
 const session={skipeonStopRecoveryFenceV1:null};
 if(options.missingPriority)delete local.skipeonStopPriorityIntentV1;
 if(options.missingSession)delete session.skipeonStopRecoveryFenceV1;
 const ctx={state,Object,Array,Math,Date,JSON,Number,Boolean,isRunning:true,
  AUTOMATION_STATE_KEY:'automationState',AUTOMATION_EPOCH_KEY:'automationRunEpoch',
  AUTOMATION_STOP_KEY:'automationUserStop',lastPersistenceGate:'TEST_ONLY',
  recoveryOwnerFence:s=>()=>s.status==='RUNNING' && s.runEpoch==='qa1506-synthetic-owner' &&
   s.queue[0]==='qa1506 inert item'&&s.tabId===22,
  clearRecovery:()=>{},inspectConversation:async()=>({
   href:'https://chatgpt.com/c/qa1506',busy:false,conversationHasTurns:false,
   errorText:null,conversationLengthLimit:false,assistantCount:0,userCount:0,
   latestAssistantSignature:'',userTurnKeys:[],userCountBefore:0}),
  reconcileObservedChatTarget:()=>true,
  adoptSubmissionIdentityBaseline:(s,snapshot)=>{s.userCountBefore=0;s.userTurnKeysBefore=[];},
  chrome:{storage:{
    local:{get:async keys=>{
     localReads++;
     const item=Object.fromEntries(keys.filter(k=>Object.hasOwn(local,k))
       .map(k=>[k,JSON.parse(JSON.stringify(local[k]))]));
     if(options.latePriority&&localReads===1)local.skipeonStopPriorityIntentV1={nonce:'late'};
     if(options.lateSessionFinalLocal&&localReads===3)session.skipeonStopRecoveryFenceV1={nonce:'late'};
     return item;
    }},
    session:{get:async key=>{
     sessionReads++;
     const item=Object.fromEntries([key].filter(k=>Object.hasOwn(session,k))
      .map(k=>[k,JSON.parse(JSON.stringify(session[k]))]));
     if(options.lateSession&&sessionReads===1)session.skipeonStopRecoveryFenceV1={nonce:'late'};
     return item;
    }}
  }},
  persistState:async (next,running,strictStop=false)=>{
   writes++;strict=strictStop===true;
   local.automationState=JSON.parse(JSON.stringify(next));
   if(options.manualStop)local.automationUserStop=true;
   if(options.priorityStop)local.skipeonStopPriorityIntentV1={nonce:'priority'};
   if(options.emergencyStop)session.skipeonStopRecoveryFenceV1={nonce:'emergency'};
   if(options.successorEpoch)local.automationRunEpoch='qa1506-successor';
   if(options.changedTail)local.automationState.queue[1]='changed source occurrence';
   if(options.noSessionAPI)delete ctx.chrome.storage.session;
   return !strictStop||await ctx.qaOwner(next,()=>state.status==='RUNNING'
    &&state.runEpoch==='qa1506-synthetic-owner');
  }
 };
 const shouldPass=Object.keys(options).length===0;
 try{
  const name=which==='terminal'?'commitTerminalResponseOutcome':'establishSubmissionBaseline';
  vm.runInNewContext(realOwner+'\n'+handlers[which]+
   '\nglobalThis.qaOwner=exactReadyPostwriteOwner;globalThis.qaTransition='+name+';',ctx);
  const accepted=Boolean(await ctx.qaTransition(state,
    which==='terminal'?{kind:'RESPONSE',text:'inert response'}:{kind:'NEW_CHAT',signature:'NEW_CHAT'}));
  assert.equal(accepted,shouldPass,'post-write revoked owner cannot accept response credit/Send baseline');
  assert.equal(strict,true,'must request independent final post-write Stop and queue-owner proof');
  if(shouldPass){
   assert.equal(writes,1);assert.equal(localReads,3);assert.equal(sessionReads,3);
   if(which==='terminal'){
    assert.equal(state.lastAttemptOutcome.kind,'RESPONSE');
    assert.equal(state.phase,'WAITING');
   }else{
    assert.equal(state.phase,'SUBMITTING');
    assert.equal(state.sendAttempt,1);
   }
  }else{
   assert.equal(state.phase,oldState.phase,'no stale phase adoption');
   assert.equal(state.sendAttempt,oldState.sendAttempt,'no false send credit');
   assert.deepEqual([...state.queue],[...oldState.queue]);
   assert.equal(state.lastAttemptOutcome,null,'no false response credit');
  }
  cases.push({path:which,name:arguments.length,variant:name,passed:true,
    localReads,sessionReads,strict,writes});
 }catch(e){
  cases.push({path:which,variant:name,passed:false,error:String(e).slice(0,440),
   localReads,sessionReads,strict,writes});
 }
}
(async()=>{
 const variants=[
 ['valid exact owner may accept single durable transition',{}],
 ['manual Stop after durable write',{manualStop:true}],
 ['priority Stop after durable write',{priorityStop:true}],
 ['session emergency Stop after durable write',{emergencyStop:true}],
 ['successor epoch after durable write',{successorEpoch:true}],
 ['altered remaining queue tail after durable write',{changedTail:true}],
 ['missing priority Stop tombstone',{missingPriority:true}],
 ['missing session Stop tombstone',{missingSession:true}],
 ['missing session Stop API',{noSessionAPI:true}],
 ['late priority Stop during owner reads',{latePriority:true}],
 ['late session Stop during session owner read',{lateSession:true}],
 ['late session Stop at final local owner read',{lateSessionFinalLocal:true}]
 ];
 for(const which of ['terminal','baseline'])for(const [name,options] of variants)
   await check(which,name,options);
 const passing=cases.filter(x=>x.passed).length,failed=cases.length-passing;
 fs.writeFileSync(out,JSON.stringify({schema:'QA1506-terminal-response-and-baseline-source-exact-postwrite-Stop-owner-24-v1',
  sourceSHA256,passing,failed,cases,physicalSends:0,realTabCreates:0},null,2)+'\n');
 for(const c of cases)if(!c.passed)console.log('FAIL',c.path,c.variant,c.error||'');
 console.log('RESULT',passing,failed);
 if(failed)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=2});
