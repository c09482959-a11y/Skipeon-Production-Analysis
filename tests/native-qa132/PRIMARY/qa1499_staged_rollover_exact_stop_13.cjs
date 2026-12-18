'use strict';
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const sourcePath=process.argv[2],receipt=process.argv[3];
const bytes=fs.readFileSync(sourcePath),text=bytes.toString('utf8');
const sourceSHA256=crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase();
const exact=name=>{const i=text.indexOf(name),j=text.indexOf('\n}\n',i)+2;assert(i>=0&&j>i,'missing source '+name);return text.slice(i,j);};
const stage=exact("async function stageConversationLengthRollover(state, reason = 'CONVERSATION_LENGTH_LIMIT') {");
const proof=exact("async function exactReadyPostwriteOwner(next, stillOwned) {");
const ready=exact("function rolloverSafeReady(state) {");
assert(stage.includes('await persistState(next, true)')||stage.includes('await persistState(next, true, true)'),"missing actual stage persistence");
const scenarios=[];
async function check(name,expect,opts={}){
 const state={status:'RUNNING',phase:'READY',runEpoch:'epoch-1499',queue:['untouched first prompt','untouched second prompt'],
  sourceSequence:['untouched first prompt','untouched second prompt'],repeatSequence:['untouched first prompt','untouched second prompt'],
  tabId:19,targetUrl:'https://chatgpt.com/c/owned',sendAttempt:0,currentMessage:null,submissionClickLatchedAt:null,
  submittedUserTurnCommitted:false,submittedUserTurnKey:null,conversationRollover:null};
 const before=JSON.stringify(state),local={automationUserStop:false,automationRunEpoch:state.runEpoch,skipeonStopPriorityIntentV1:null},session={skipeonStopRecoveryFenceV1:null};
 if(opts.noPriority)delete local.skipeonStopPriorityIntentV1;
 if(opts.noSession)delete session.skipeonStopRecoveryFenceV1;
 let writes=0,localReads=0,sessionReads=0,requestedStrict=false,physicalCreates=0,sends=0;
 const ctx={Object,JSON,Date,Array,Boolean,Number,Math,console,
  AUTOMATION_STATE_KEY:'automationState',AUTOMATION_EPOCH_KEY:'automationRunEpoch',AUTOMATION_STOP_KEY:'automationUserStop',
  normalizeChatTargetUrl:x=>x,durableStateFingerprint:(x,r)=>JSON.stringify([Boolean(r),x]),
  sameDurableSerializedOwners:(a,b)=>a===b,
  isRunning:true,controllerGeneration:1,
  recoveryOwnerFence:x=>()=>x.status==='RUNNING'&&x.runEpoch==='epoch-1499'&&x.queue.length===2&&x.queue[0]==='untouched first prompt',
  chrome:{storage:{
   local:{get:async keys=>{
    localReads++;
    const data=Object.fromEntries(keys.filter(k=>Object.hasOwn(local,k)).map(k=>[k,JSON.parse(JSON.stringify(local[k]))]));
    if(opts.latePriority&&localReads===1)local.skipeonStopPriorityIntentV1={nonce:'late-priority'};
    if(opts.lateSessionOnFinalLocal&&localReads===3)session.skipeonStopRecoveryFenceV1={nonce:'late-session'};
    return data;
   }},
   session:{get:async key=>{
    sessionReads++;
    const result=Object.fromEntries([key].filter(k=>Object.hasOwn(session,k)).map(k=>[k,JSON.parse(JSON.stringify(session[k]))]));
    if(opts.lateSession&&sessionReads===1)session.skipeonStopRecoveryFenceV1={nonce:'late-session'};
    return result;
   }}
  }},
  persistState:async (next,running,strict=false)=>{
   requestedStrict=strict===true;
   writes++;
   local.automationState=JSON.parse(JSON.stringify(next));
   if(opts.manualStop)local.automationUserStop=true;
   if(opts.priorityStop)local.skipeonStopPriorityIntentV1={nonce:'priority'};
   if(opts.sessionStop)session.skipeonStopRecoveryFenceV1={nonce:'session'};
   if(opts.epochReplaced)local.automationRunEpoch='successor-epoch';
   if(opts.tailReplaced)local.automationState.queue[1]='different second prompt';
   if(strict){
    return ctx.exactReadyPostwriteOwner(next,()=>state.status==='RUNNING'&&state.runEpoch==='epoch-1499'&&state.queue[0]==='untouched first prompt');
   }
   return true;
  }
 };
 if(opts.sessionAPIUnavailable)delete ctx.chrome.storage.session;
 try{
  vm.runInNewContext(ready+'\n'+proof+'\n'+stage+'\nglobalThis.stageExact=stageConversationLengthRollover;globalThis.exactReadyPostwriteOwner=exactReadyPostwriteOwner;',ctx);
  const result=await ctx.stageExact(state,opts.reason||'CONVERSATION_LENGTH_LIMIT');
  assert.equal(Boolean(result),expect,'stale durable owner must deny rollover staging');
  if(expect){
   assert.equal(writes,1);
   assert.equal(requestedStrict,true,'source must request actual strict serialized persistence mode');
   assert.equal(localReads,3);assert.equal(sessionReads,3);
   assert.equal(state.conversationRollover.reason,opts.reason||'CONVERSATION_LENGTH_LIMIT');
   assert.deepEqual([...state.queue],['untouched first prompt','untouched second prompt']);
  }else{
   assert.equal(JSON.stringify(state),before,'stop may not adopt pending rollover in memory');
  }
  assert.equal(physicalCreates,0);assert.equal(sends,0);
  scenarios.push({name,passed:true,strict:requestedStrict,localReads,sessionReads});
 }catch(e){
  scenarios.push({name,passed:false,error:String(e).slice(0,390),strict:requestedStrict,localReads,sessionReads});
 }
}
(async()=>{
 await check('unchanged owner can persist chat-length rollover intent',true);
 await check('unchanged owner can persist high-memory rollover intent',true,{reason:'HIGH_RENDERER_MEMORY'});
 await check('Manual Stop immediately following persistence rejects adopted rollover',false,{manualStop:true});
 await check('priority Stop immediately following persistence rejects rollover',false,{priorityStop:true});
 await check('emergency session Stop immediately following persistence rejects rollover',false,{sessionStop:true});
 await check('newer epoch immediately following persistence rejects rollover',false,{epochReplaced:true});
 await check('changed saved tail after persistence rejects rollover',false,{tailReplaced:true});
 await check('missing priority Stop tombstone rejects rollover',false,{noPriority:true});
 await check('missing session emergency tombstone rejects rollover',false,{noSession:true});
 await check('missing session API rejects rollover',false,{sessionAPIUnavailable:true});
 await check('late priority Stop after first local owner image rejects rollover',false,{latePriority:true});
 await check('late session Stop after first session image rejects rollover',false,{lateSession:true});
 await check('late session Stop on final local read rejects rollover',false,{lateSessionOnFinalLocal:true});
 const passing=scenarios.filter(x=>x.passed).length,failing=scenarios.length-passing;
 fs.writeFileSync(receipt,JSON.stringify({schema:'QA1499-exact-source-staged-rollover-strict-postwrite-13-cases-v1',sourceSHA256,
  strictCallPresent:stage.includes('await persistState(next, true, true)'),passing,failing,scenarios,
  physicalSends:0,physicalTabCreates:0},null,2)+'\n');
 for(const v of scenarios)console.log(v.passed?'PASS':'FAIL',v.name,v.error||'');
 console.log('RESULT',passing,failing);
 if(failing)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=2;});
