'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const bytes=fs.readFileSync(process.argv[2]),source=bytes.toString('utf8'),out=process.argv[3];
const sourceSHA256=crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase();
function exact(marker){const a=source.indexOf(marker),b=source.indexOf('\n}\n',a)+2;
 assert(a>=0&&b>a,'exact function missing '+marker);return source.slice(a,b);}
const helper=[
 exact('function durableStateFingerprint(state, running) {'),
 exact('function sameDurableSerializedOwners(left, right) {'),
 exact('async function exactReadyPostwriteOwner(next, stillOwned) {')].join('\n');
const funcs={
 presend:exact('async function commitPreSendObservation(state, result) {'),
 click:exact('async function commitPageClickObservation(state, result) {')};
assert(/persistState\(candidate,true(?:,true)?\)/.test(funcs.presend));
assert(/persistState\(candidate, true(?:, true)?\)/.test(funcs.click));
const cases=[];
async function test(which,name,option={}){
 const state={
  status:'RUNNING',phase:'SUBMITTING',runEpoch:'qa1504-epoch',tabId:43,targetUrl:'https://chatgpt.com/c/source',
  queue:['first unsent message','second saved message'],currentMessage:'first unsent message',sendAttempt:1,
  submissionClickLatchedAt:null,submittedUserTurnCommitted:false,submittedUserTurnKey:null,
  sourceSequence:['first unsent message','second saved message'],repeatSequence:['first unsent message','second saved message']};
 const original=JSON.parse(JSON.stringify(state));
 const local={automationRunEpoch:'qa1504-epoch',automationUserStop:false,skipeonStopPriorityIntentV1:null};
 const session={skipeonStopRecoveryFenceV1:null};
 if(option.noPriority)delete local.skipeonStopPriorityIntentV1;
 if(option.noSession)delete session.skipeonStopRecoveryFenceV1;
 let writes=0,strict=false,localReads=0,sessionReads=0,sends=0;
 const ctx={Object,Array,Date,JSON,Math,Number,Boolean,state,
  isRunning:true,controllerGeneration:1,stopRequestRevision:0,
  AUTOMATION_STATE_KEY:'automationState',AUTOMATION_STOP_KEY:'automationUserStop',AUTOMATION_EPOCH_KEY:'automationRunEpoch',
  PRE_SEND_STAGES:new Set(['COMPOSER_VERIFIED','COMPOSER_NOT_FOUND','TEXT_VERIFICATION_FAILED']),
  recoveryOwnerFence:s=>()=>s.status==='RUNNING'&&s.runEpoch==='qa1504-epoch'&&s.queue[0]==='first unsent message',
  appendSendPipelineStages:(c,stages)=>{c.stageReceipts=[...(c.stageReceipts||[]),...(stages||[])];},
  provenPreClickNoSend:()=>false,
  chrome:{storage:{
   local:{get:async keys=>{
     localReads++;
     const v=Object.fromEntries(keys.filter(k=>Object.hasOwn(local,k)).map(k=>[k,JSON.parse(JSON.stringify(local[k]))]));
     if(option.latePriority&&localReads===1)local.skipeonStopPriorityIntentV1={nonce:'late-priority'};
     if(option.lateSessionFinalLocal&&localReads===3)session.skipeonStopRecoveryFenceV1={nonce:'late-emergency'};
     return v;
   }},
   session:{get:async key=>{
     sessionReads++;
     const v=Object.fromEntries([key].filter(k=>Object.hasOwn(session,k)).map(k=>[k,JSON.parse(JSON.stringify(session[k]))]));
     if(option.lateSession&&sessionReads===1)session.skipeonStopRecoveryFenceV1={nonce:'late-emergency'};
     return v;
   }}
  }},
  persistState:async(next,running,strictStop=false)=>{
    writes++;strict=strictStop===true;
    local.automationState=JSON.parse(JSON.stringify(next));
    if(option.manualStop)local.automationUserStop=true;
    if(option.priorityStop)local.skipeonStopPriorityIntentV1={nonce:'priority'};
    if(option.sessionStop)session.skipeonStopRecoveryFenceV1={nonce:'emergency'};
    if(option.successorEpoch)local.automationRunEpoch='newer-epoch';
    if(option.changedTail)local.automationState.queue[1]='different saved prompt';
    if(option.noSessionAPI)delete ctx.chrome.storage.session;
    return !strictStop||await ctx.qaRealStopOwner(next,()=>state.status==='RUNNING'&&state.runEpoch==='qa1504-epoch');
  }
 };
 const expected=Object.keys(option).length===0;
 try{
  vm.runInNewContext(helper+'\n'+funcs[which]+
   '\nglobalThis.qaRealStopOwner=exactReadyPostwriteOwner;globalThis.qaFn='+
   (which==='presend'?'commitPreSendObservation':'commitPageClickObservation')+';',ctx);
  const result=which==='presend'?{prepared:true,submitted:false,clicked:false,preSendStage:'COMPOSER_VERIFIED',diagnosticStages:['TEXT_VERIFIED']}:
   {clicked:true,clickedAt:123456789,busyAfterClick:false,diagnosticStages:['CLICK_INVOKED']};
  const admitted=Boolean(await ctx.qaFn(state,result));
  assert.equal(admitted,expected,'durable Stop/epoch/queue revoke must prohibit stale pre-Send or click receipt');
  assert.equal(strict,true,'source must request independent exact final Stop proof');
  if(expected){
   assert.equal(writes,1);assert.equal(localReads,3);assert.equal(sessionReads,3);
   if(which==='presend')assert.equal(state.preSendStage.kind,'COMPOSER_VERIFIED');
   if(which==='click')assert.equal(state.submissionClickLatchedAt,123456789);
  }else{
   assert.equal(state.submissionClickLatchedAt,null,'revoked click cannot be adopted');
   assert.equal(state.preSendStage,undefined,'revoked preparation cannot be adopted');
   assert.deepEqual([...state.queue],[...original.queue]);
   assert.equal(state.submittedUserTurnCommitted,false);
  }
  assert.equal(sends,0);
  cases.push({path:which,name,passed:true,writes,strict,localReads,sessionReads});
 }catch(error){cases.push({path:which,name,passed:false,error:String(error).slice(0,320),
  writes,strict,localReads,sessionReads});}
}
(async()=>{
 const options=[
 ['unchanged durable owner admits genuine evidence',{}],
 ['Manual Stop after persistence',{manualStop:true}],
 ['priority Stop after persistence',{priorityStop:true}],
 ['emergency session Stop after persistence',{sessionStop:true}],
 ['successor run epoch after persistence',{successorEpoch:true}],
 ['different queued tail after persistence',{changedTail:true}],
 ['missing priority tombstone',{noPriority:true}],
 ['missing emergency tombstone',{noSession:true}],
 ['missing Chrome session Stop API',{noSessionAPI:true}],
 ['priority Stop after first read',{latePriority:true}],
 ['session Stop after first session read',{lateSession:true}],
 ['session Stop before last final owner read',{lateSessionFinalLocal:true}]
 ];
 for(const which of ['presend','click'])for(const [name,opt] of options)await test(which,name,opt);
 const passed=cases.filter(x=>x.passed).length,failed=cases.length-passed;
 fs.writeFileSync(out,JSON.stringify({schema:'QA1504-extracted-real-source-PreSend-and-Click-durable-Stop-owner-24-v1',
 sourceSHA256,passed,failed,cases,authenticatedPhysicalSends:0},null,2)+'\n');
 for(const x of cases)if(!x.passed)console.log('FAIL',x.path,x.name,x.error||'');
 console.log('QA1504',passed,failed);
 if(failed)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=2;});
