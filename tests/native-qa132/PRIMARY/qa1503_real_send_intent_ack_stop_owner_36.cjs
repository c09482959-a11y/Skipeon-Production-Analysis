'use strict';
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const path=process.argv[2],out=process.argv[3],bytes=fs.readFileSync(path),source=bytes.toString('utf8');
const sourceSHA256=crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase();
function exact(name){
 const i=source.indexOf(name),j=source.indexOf('\n}\n',i)+2;
 assert(i>=0&&j>i,'exact source function missing '+name);
 return source.slice(i,j);
}
const helperNames=[
 'function durableStateFingerprint(state, running) {',
 'function sameDurableSerializedOwners(left, right) {',
 'async function exactReadyPostwriteOwner(next, stillOwned) {'];
const actualHelpers=helperNames.map(exact).join('\n');
const targets={
 prepared:'async function commitPreparedSubmissionIntent(state, preparation) {',
 legacy:'async function commitSubmissionIntent(state) {',
 ack:'async function commitSubmissionAcknowledgment(state, evidence) {'};
const funcs=Object.fromEntries(Object.entries(targets).map(([key,val])=>[key,exact(val)]));
assert(funcs.prepared.includes('persistState(candidate,true)')||funcs.prepared.includes('persistState(candidate,true,true)'));
assert(funcs.legacy.includes('persistState(candidate, true)')||funcs.legacy.includes('persistState(candidate, true, true)'));
assert(funcs.ack.includes('persistState(next, true)')||funcs.ack.includes('persistState(next, true, true)'));
const cases=[];
async function run(which,name,options={}){
 let writes=0,localReads=0,sessionReads=0,strict=false,physicalSends=0,admitted=false;
 const state={status:'RUNNING',phase:'SUBMITTING',runEpoch:'qa1503-epoch',tabId:41,
  targetUrl:'https://chatgpt.com/c/same',queue:['pending exact prompt','another saved prompt'],
  sourceSequence:['pending exact prompt','another saved prompt'],
  repeatSequence:['pending exact prompt','another saved prompt'],
  sendAttempt:1,currentMessage:'pending exact prompt',
  submissionClickLatchedAt:which==='ack'?100:null,
  submittedUserTurnCommitted:false,submittedUserTurnKey:null,
  userTurnKeysBefore:['older-turn'],
  lastAttemptOutcome:null,submissionClickSawBusy:false};
 const previous=JSON.parse(JSON.stringify(state));
 const local={automationRunEpoch:'qa1503-epoch',automationUserStop:false,skipeonStopPriorityIntentV1:null};
 const session={skipeonStopRecoveryFenceV1:null};
 if(options.missingPriority)delete local.skipeonStopPriorityIntentV1;
 if(options.missingEmergency)delete session.skipeonStopRecoveryFenceV1;
 const ctx={Object,Array,JSON,Date,Math,Number,Boolean,state,isRunning:true,
  controllerGeneration:1,stopRequestRevision:0,
  AUTOMATION_STATE_KEY:'automationState',AUTOMATION_STOP_KEY:'automationUserStop',
  AUTOMATION_EPOCH_KEY:'automationRunEpoch',
  recoveryOwnerFence:st=>()=>st.status==='RUNNING'&&st.runEpoch==='qa1503-epoch'&&
   st.queue[0]==='pending exact prompt'&&st.tabId===41,
  appendSendPipelineStages:(st,stages)=>{st.sendPipelineStages=[...(st.sendPipelineStages||[]),...(stages||[])];},
  verifyArchivalSourceGuard:async()=>true,
  chrome:{storage:{
   local:{get:async keys=>{
    localReads++;
    const obj=Object.fromEntries(keys.filter(k=>Object.hasOwn(local,k)).map(k=>[k,JSON.parse(JSON.stringify(local[k]))]));
    if(options.latePriority&&localReads===1)local.skipeonStopPriorityIntentV1={nonce:'late-priority'};
    if(options.lateEmergencyAtFinalLocal&&localReads===3)session.skipeonStopRecoveryFenceV1={nonce:'late-session'};
    return obj;
   }},
   session:{get:async key=>{
    sessionReads++;
    const obj=Object.fromEntries([key].filter(k=>Object.hasOwn(session,k)).map(k=>[k,JSON.parse(JSON.stringify(session[k]))]));
    if(options.lateEmergency&&sessionReads===1)session.skipeonStopRecoveryFenceV1={nonce:'late-session'};
    return obj;
   }}
  }},
  persistState:async(candidate,running,requireFinalStop=false)=>{
   writes++;strict=requireFinalStop===true;
   local.automationState=JSON.parse(JSON.stringify(candidate));
   if(options.manualStop)local.automationUserStop=true;
   if(options.priorityStop)local.skipeonStopPriorityIntentV1={nonce:'priority-stop'};
   if(options.emergencyStop)session.skipeonStopRecoveryFenceV1={nonce:'emergency-stop'};
   if(options.replacedEpoch)local.automationRunEpoch='successor-epoch';
   if(options.replacedTail)local.automationState.queue[1]='different saved prompt';
   if(options.sessionAPIAbsent)delete ctx.chrome.storage.session;
   return !requireFinalStop||await ctx.qaActualFinalOwner(candidate,()=>state.status==='RUNNING'&&state.runEpoch==='qa1503-epoch');
  }
 };
 const expected=Object.keys(options).length===0;
 try{
  const js=actualHelpers+'\n'+funcs[which]+'\nglobalThis.qaActualFinalOwner=exactReadyPostwriteOwner;'+
    '\nglobalThis.qaAction='+targets[which].match(/function\s+(\w+)/)[1]+';';
  vm.runInNewContext(js,ctx);
  const preparation={prepared:true,submitted:false,clicked:false,uncertain:false,preSendStage:'COMPOSER_VERIFIED',
   diagnosticStages:['TEXT_VERIFIED','COMPOSER_VERIFIED']};
  const evidence={submitted:true,userTurnKey:'new-physical-user-turn',userCount:2,busy:true};
  admitted=Boolean(which==='prepared'?await ctx.qaAction(state,preparation):
    which==='ack'?await ctx.qaAction(state,evidence):await ctx.qaAction(state));
  assert.equal(admitted,expected,'revoked durable Stop/epoch/queue may not grant Send intent or response credit');
  assert.equal(strict,true,'exact source must require independent final Stop/epoch/session-owner proof');
  if(expected){
   assert.equal(writes,1);assert.equal(localReads,which==='ack'?6:3);assert.equal(sessionReads,which==='ack'?6:3);
   if(which==='ack'){
    assert.equal(state.submittedUserTurnCommitted,true);
    assert.equal(state.submittedUserTurnKey,'new-physical-user-turn');
    assert.equal(state.phase,'WAITING');
   } else {
    assert.equal(state.lastAttemptOutcome.kind,'SUBMISSION_INTENT_PENDING');
    assert(Number.isFinite(state.submissionClickLatchedAt));
   }
  }else{
   assert.deepEqual([...state.queue],[...previous.queue],'denied Send may not reorder or consume prompt');
   assert.equal(state.submittedUserTurnCommitted,false,'no false Send acceptance');
   assert.equal(state.submittedUserTurnKey,null);
   assert.notEqual(state.phase,'WAITING','no false response-credit transition');
   if(which!=='ack')assert.equal(state.submissionClickLatchedAt,null,'no stale Send-intent latch may be adopted');
  }
  assert.equal(physicalSends,0);
  cases.push({path:which,name,passed:true,reads:localReads,sessionReads,strict});
 }catch(e){
  cases.push({path:which,name,passed:false,detail:String(e).slice(0,370),
   reads:localReads,sessionReads,strict,admitted});
 }
}
(async()=>{
 const variants=[
  ['valid owner admits exactly one durable transition',{}],
  ['Manual Stop after Send-intent storage write',{manualStop:true}],
  ['priority Stop after intent write',{priorityStop:true}],
  ['emergency Stop after intent write',{emergencyStop:true}],
  ['new run epoch after intent write',{replacedEpoch:true}],
  ['modified saved queue tail after intent write',{replacedTail:true}],
  ['missing priority Stop tombstone',{missingPriority:true}],
  ['missing emergency Stop tombstone',{missingEmergency:true}],
  ['missing session Stop API',{sessionAPIAbsent:true}],
  ['late priority Stop after first local owner read',{latePriority:true}],
  ['late emergency Stop after session owner read',{lateEmergency:true}],
  ['late emergency Stop at final local read',{lateEmergencyAtFinalLocal:true}]
 ];
 for(const which of ['prepared','legacy','ack'])for(const [name,opt] of variants)await run(which,name,opt);
 const passed=cases.filter(x=>x.passed).length,failed=cases.length-passed;
 fs.writeFileSync(out,JSON.stringify({schema:'QA1503-real-source-prepared-legacy-send-intent-and-ack-final-Stop-owner-36-v1',
  sourceSHA256,passed,failed,cases,authenticatedPhysicalSends:0,realPhysicalTabCreates:0},null,2)+'\n');
 for(const x of cases)if(!x.passed)console.log('FAILED',x.path,x.name,x.detail||'');
 console.log('QA1503_TOTAL',passed,failed);
 if(failed)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=2});
