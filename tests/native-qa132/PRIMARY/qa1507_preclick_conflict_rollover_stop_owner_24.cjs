'use strict';
const fs=require('node:fs'),crypto=require('node:crypto'),assert=require('node:assert/strict'),vm=require('node:vm');
const bytes=fs.readFileSync(process.argv[2]),src=bytes.toString('utf8'),out=process.argv[3];
const sourceSHA256=crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase();
function exact(marker){const i=src.indexOf(marker),j=src.indexOf('\n}\n',i)+2;assert(i>=0&&j>i,'missing '+marker);return src.slice(i,j);}
const guards=['function durableStateFingerprint(state, running) {',
'function sameDurableSerializedOwners(left, right) {',
'async function exactReadyPostwriteOwner(next, stillOwned) {'].map(exact).join('\n');
const funcs={conflict:exact('async function reconcilePreclickTurnConflict(state) {'),
rollover:exact('async function persistOwnedRolloverTransition(state,next) {')};
assert(/persistState\(next,true(?:,true)?\)/.test(funcs.conflict));
assert(/persistState\(next,true(?:,true)?\)/.test(funcs.rollover));
const cases=[];
async function run(kind,name,option={}){
 const state={status:'RUNNING',phase:kind==='conflict'?'SUBMITTING':'READY',
  runEpoch:'qa1507-owner',tabId:91,targetUrl:'https://chatgpt.com/c/qa1507',
  queue:['qa1507 inert unsent','saved second'],sourceSequence:['qa1507 inert unsent','saved second'],
  repeatSequence:['qa1507 inert unsent','saved second'],currentMessage:'qa1507 inert unsent',
  sendAttempt:1,userCountBefore:1,userTurnKeysBefore:['old-key'],
  submissionClickLatchedAt:null,lastAttemptOutcome:null,preclickBaselineRefreshCount:0,
  conversationRollover:kind==='rollover'?{phase:'STAGED',owner:'qa1507'}:null};
 const old=JSON.parse(JSON.stringify(state));
 const local={automationRunEpoch:'qa1507-owner',automationUserStop:false,skipeonStopPriorityIntentV1:null};
 const sess={skipeonStopRecoveryFenceV1:null};
 if(option.missingPriority)delete local.skipeonStopPriorityIntentV1;
 if(option.missingSession)delete sess.skipeonStopRecoveryFenceV1;
 let writes=0,strict=false,localReads=0,sessionReads=0;
 const snapshot={ok:true,href:'https://chatgpt.com/c/qa1507',busy:false,
  accountChangedNotice:false,platformFailureBlocksSend:false,errorText:null,
  userCount:1,userTexts:['older unrelated'],userTurnKeys:['old-key'],
  userTurnOrdinals:[1],composerExists:true,composerText:'qa1507 inert unsent',
  assistantCount:1,latestAssistantSignature:'old assistant'};
 const ctx={Object,Array,JSON,Date,Math,Number,Boolean,state,isRunning:true,
  AUTOMATION_STATE_KEY:'automationState',AUTOMATION_STOP_KEY:'automationUserStop',
  AUTOMATION_EPOCH_KEY:'automationRunEpoch',
  recoveryOwnerFence:s=>()=>s.status==='RUNNING'&&s.runEpoch==='qa1507-owner'&&s.tabId===91&&s.queue[0]==='qa1507 inert unsent',
  rolloverExactOwnerFence:s=>()=>s.status==='RUNNING'&&s.runEpoch==='qa1507-owner'&&s.tabId===91&&s.conversationRollover?.owner==='qa1507',
  normalizeText:s=>String(s||'').replace(/\s+/g,' ').trim(),normalizeChatTargetUrl:s=>s,
  inspectConversation:async()=>snapshot,sleep:async()=>{},findSubmissionEvidence:()=>null,
  adoptSubmissionIdentityBaseline:(next,s)=>{next.userCountBefore=s.userCount;next.userTurnKeysBefore=[...s.userTurnKeys];},
  appendSendPipelineStages:(next,stages)=>{next.pipelineStages=[...(next.pipelineStages||[]),...stages]},
  commitSubmissionAcknowledgment:async()=>{throw Error('Unexpected physical Send witness')},
  chrome:{storage:{local:{get:async keys=>{
   localReads++;
   const v=Object.fromEntries(keys.filter(k=>Object.hasOwn(local,k)).map(k=>[k,JSON.parse(JSON.stringify(local[k]))]));
   if(option.latePriority&&localReads===1)local.skipeonStopPriorityIntentV1={nonce:'late'};
   if(option.lateSessionFinalLocal&&localReads===3)sess.skipeonStopRecoveryFenceV1={nonce:'late'};
   return v;}},
   session:{get:async key=>{
    sessionReads++;
    const v=Object.fromEntries([key].filter(k=>Object.hasOwn(sess,k)).map(k=>[k,JSON.parse(JSON.stringify(sess[k]))]));
    if(option.lateSession&&sessionReads===1)sess.skipeonStopRecoveryFenceV1={nonce:'late'};
    return v;}}
   }},
  persistState:async(next,running,final=false)=>{
   writes++;strict=final===true;
   local.automationState=JSON.parse(JSON.stringify(next));
   if(option.manualStop)local.automationUserStop=true;
   if(option.priorityStop)local.skipeonStopPriorityIntentV1={nonce:'priority'};
   if(option.emergencyStop)sess.skipeonStopRecoveryFenceV1={nonce:'emergency'};
   if(option.successorEpoch)local.automationRunEpoch='successor';
   if(option.changedTail)local.automationState.queue[1]='replacement';
   if(option.sessionAPIAbsent)delete ctx.chrome.storage.session;
   return !final||await ctx.qaRealOwner(next,()=>state.status==='RUNNING'&&state.runEpoch==='qa1507-owner');
  }
 };
 const expected=Object.keys(option).length===0;
 try{
  const target=kind==='conflict'?'reconcilePreclickTurnConflict':'persistOwnedRolloverTransition';
  vm.runInNewContext(guards+'\n'+funcs[kind]+'\nglobalThis.qaRealOwner=exactReadyPostwriteOwner;globalThis.fn='+target+';',ctx);
  const next={...state,conversationRollover:{phase:'COMMITTED',owner:'qa1507'}};
  const got=kind==='conflict'?await ctx.fn(state):await ctx.fn(state,next);
  if(kind==='conflict')assert.equal(got,expected?'BASELINE_REFRESHED':'STOPPED','no stale pre-click baseline');
  else assert.equal(Boolean(got),expected,'no stale rollover adoption');
  assert.equal(strict,true,'strict final independent postwrite Stop proof required');
  if(expected){
   assert.equal(writes,1);assert.equal(localReads,3);assert.equal(sessionReads,3);
   if(kind==='conflict')assert.equal(state.preclickBaselineRefreshCount,1);
   else assert.equal(state.conversationRollover.phase,'COMMITTED');
  }else{
   assert.equal(state.phase,old.phase);
   assert.equal(state.preclickBaselineRefreshCount,old.preclickBaselineRefreshCount);
   assert.equal(state.conversationRollover?.phase,old.conversationRollover?.phase);
   assert.deepEqual([...state.queue],[...old.queue]);
  }
  cases.push({kind,name,passed:true,writes,strict,localReads,sessionReads});
 }catch(e){cases.push({kind,name,passed:false,error:String(e).slice(0,360),writes,strict,localReads,sessionReads});}
}
(async()=>{
 const variants=[
 ['valid owner',{}],['Manual Stop',{manualStop:true}],['priority Stop',{priorityStop:true}],
 ['session emergency Stop',{emergencyStop:true}],['successor epoch',{successorEpoch:true}],
 ['replaced queue tail',{changedTail:true}],['missing priority marker',{missingPriority:true}],
 ['missing session marker',{missingSession:true}],['unavailable session API',{sessionAPIAbsent:true}],
 ['late priority Stop',{latePriority:true}],['late emergency Stop',{lateSession:true}],
 ['last-minute emergency Stop',{lateSessionFinalLocal:true}]
 ];
 for(const kind of ['conflict','rollover'])for(const [name,opt] of variants)await run(kind,name,opt);
 const passing=cases.filter(x=>x.passed).length,failed=cases.length-passing;
 fs.writeFileSync(out,JSON.stringify({schema:'QA1507-source-extracted-preclick-rollover-final-Stop-owner-24-v1',
 sourceSHA256,passing,failed,cases,authenticatedSends:0},null,2)+'\n');
 for(const c of cases)if(!c.passed)console.log('FAIL',c.kind,c.name,c.error||'');
 console.log('TOTAL',passing,failed);
 if(failed)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=2});
