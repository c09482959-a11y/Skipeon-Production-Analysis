'use strict';
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const file=process.argv[2],output=process.argv[3],bytes=fs.readFileSync(file),src=bytes.toString('utf8');
const sourceSHA256=crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase();
function extract(start,end){
 const a=src.indexOf(start),b=src.indexOf(end,a+start.length);
 assert(a>=0&&b>a,'exact current source region missing '+start);
 return src.slice(a,b);
}
function exact(name){
 const a=src.indexOf(name),b=src.indexOf('\n}\n',a)+2;
 assert(a>=0&&b>a,'missing source helper '+name);return src.slice(a,b);
}
const actualHelpers=[
 exact('function durableStateFingerprint(state, running) {'),
 exact('function sameDurableSerializedOwners(left, right) {'),
 exact('async function exactReadyPostwriteOwner(next, stillOwned) {')
].join('\n');
const paths={
 observation:extract('    const persistOwnedResponseObservation = async (next,deleteTerminal=false) => {',
  '\n\n    let ownedTurnSeen ='),
 clock:extract('    const responseStartedAt =\n        state.responseStartedAt || Date.now();',
  '\n\n    while (state.status === \'RUNNING\' && isRunning &&')
};
assert(/persistState\(next,true(?:,true)?\)/.test(paths.observation));
assert(/persistState\(next, true(?:, true)?\)/.test(paths.clock));
const cases=[];
async function check(which,name,options={}){
 let reads=0,sessionReads=0,writes=0,strict=false,tabCreates=0,sends=0;
 const state={status:'RUNNING',phase:'WAITING',runEpoch:'response-1502',tabId:28,
  targetUrl:'https://chatgpt.com/c/response',queue:['committed prompt','untouched prompt'],
  currentMessage:'committed prompt',sendAttempt:1,
  responseStartedAt:which==='clock'?null:123,submittedUserTurnCommitted:true,
  submittedUserTurnKey:'real-turn-key',responseBusySeen:false,responseTerminalCandidate:null};
 const snapshot=JSON.stringify(state);
 const next={...state,responseBusySeen:true,lastProgressAt:1234567};
 const local={automationRunEpoch:'response-1502',automationUserStop:false,skipeonStopPriorityIntentV1:null};
 const session={skipeonStopRecoveryFenceV1:null};
 if(options.absentPriority)delete local.skipeonStopPriorityIntentV1;
 if(options.absentSession)delete session.skipeonStopRecoveryFenceV1;
 const ctx={Object,JSON,Array,Boolean,Date,Math,Number,state,next,
  isRunning:true,controllerGeneration:1,stopRequestRevision:0,
  AUTOMATION_STATE_KEY:'automationState',AUTOMATION_STOP_KEY:'automationUserStop',
  AUTOMATION_EPOCH_KEY:'automationRunEpoch',
  captureResponseWriteOwner:()=>()=>true,
  chrome:{storage:{
   local:{get:async keys=>{
    reads++;
    const result=Object.fromEntries(keys.filter(k=>Object.hasOwn(local,k)).map(k=>[k,JSON.parse(JSON.stringify(local[k]))]));
    if(options.latePriority&&reads===1)local.skipeonStopPriorityIntentV1={nonce:'late-priority'};
    if(options.lateSessionFinalLocal&&reads===3)session.skipeonStopRecoveryFenceV1={nonce:'late-emergency'};
    return result;
   }},
   session:{get:async key=>{
    sessionReads++;
    const result=Object.fromEntries([key].filter(k=>Object.hasOwn(session,k)).map(k=>[k,JSON.parse(JSON.stringify(session[k]))]));
    if(options.lateSession&&sessionReads===1)session.skipeonStopRecoveryFenceV1={nonce:'late-session'};
    return result;
   }}
  }},
  persistState:async (value,running,strictOption=false)=>{
   writes++;
   strict=strictOption===true;
   local.automationState=JSON.parse(JSON.stringify(value));
   if(options.manualStop)local.automationUserStop=true;
   if(options.priorityStop)local.skipeonStopPriorityIntentV1={nonce:'priority'};
   if(options.sessionStop)session.skipeonStopRecoveryFenceV1={nonce:'emergency'};
   if(options.successorEpoch)local.automationRunEpoch='newer-epoch';
   if(options.modifiedQueue)local.automationState.queue[1]='replacement prompt';
   if(options.sessionAPIRemoved)delete ctx.chrome.storage.session;
   return !strict||ctx.qaExactOwner(value,()=>state.status==='RUNNING'&&state.runEpoch==='response-1502');
  }
 };
 const expected=Object.keys(options).length===0;
 try{
  const segment=which==='observation'
    ? paths.observation+'\nreturn await persistOwnedResponseObservation(next,false);'
    : paths.clock+'\nreturn true;';
  const source=actualHelpers+'\nasync function qaTransition(){\n'+segment+
   '\n}\nglobalThis.qaExactOwner=exactReadyPostwriteOwner;globalThis.qaTransition=qaTransition;';
  vm.runInNewContext(source,ctx);
  const accepted=await ctx.qaTransition();
  assert.equal(Boolean(accepted),expected,'response WAITING cannot publish from revoked durable owner');
  assert.equal(strict,true,'exact source must use final independent Stop/session proof');
  if(expected){
   assert.equal(writes,1);assert.equal(reads,3);assert.equal(sessionReads,3);
   if(which==='observation')assert.equal(state.responseBusySeen,true);
   else assert(Number.isFinite(state.responseStartedAt)&&state.responseStartedAt>0);
  }else{
   assert.equal(JSON.stringify(state),snapshot,'revoked durable owner cannot adopt in-memory response evidence');
  }
  assert.equal(tabCreates,0);assert.equal(sends,0);
  cases.push({path:which,name,passed:true,reads,sessionReads,strict});
 }catch(error){
  cases.push({path:which,name,passed:false,error:String(error).slice(0,350),reads,sessionReads,strict});
 }
}
(async()=>{
 const variants=[
 ['durable unchanged response owner may publish',{}],
 ['Manual Stop after persistence',{manualStop:true}],
 ['priority Stop after persistence',{priorityStop:true}],
 ['session emergency Stop after persistence',{sessionStop:true}],
 ['successor run epoch after persistence',{successorEpoch:true}],
 ['changed queued tail after persistence',{modifiedQueue:true}],
 ['missing priority tombstone',{absentPriority:true}],
 ['missing session tombstone',{absentSession:true}],
 ['missing session Stop API',{sessionAPIRemoved:true}],
 ['late priority Stop after first local read',{latePriority:true}],
 ['late emergency Stop after session read',{lateSession:true}],
 ['late session Stop during final local owner read',{lateSessionFinalLocal:true}]
 ];
 for(const which of ['observation','clock'])for(const [name,opt] of variants)await check(which,name,opt);
 const passing=cases.filter(x=>x.passed).length,failing=cases.length-passing;
 fs.writeFileSync(output,JSON.stringify({schema:'QA1502-exact-current-WAITING-response-observation-clock-durable-owner-24-v1',
 sourceSHA256,passing,failing,cases,originalSourceUnchangedBoth:
 paths.observation.includes('persistState(next,true)')&&paths.clock.includes('persistState(next, true)'),
 authenticatedSends:0,physicalCreates:0},null,2)+'\n');
 for(const x of cases)if(!x.passed)console.log('FAIL',x.path,x.name,x.error||'');
 console.log('RESULT',passing,failing);
 if(failing)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=2});
