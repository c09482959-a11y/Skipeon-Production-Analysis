'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const sourcePath=process.argv[2],outPath=process.argv[3];
const bytes=fs.readFileSync(sourcePath),text=bytes.toString('utf8');
const sourceSHA256=crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase();
const between=(start,end)=>{const i=text.indexOf(start),j=text.indexOf(end,i+start.length);
 assert(i>=0&&j>i,'Exact current source marker missing: '+start);return text.slice(i,j);};
const func=name=>{const i=text.indexOf(name),j=text.indexOf('\n}\n',i)+2;assert(i>=0&&j>i,name);return text.slice(i,j);};
const fingerprintFunctions=between('const READY_BUSY_UNCHANGED_ROLLOVER_MS =','function readyObservationOwner(state) {');
const readyOwner=func('function readyObservationOwner(state) {');
const durable=func('function durableStateFingerprint(state, running) {');
const compare=func('function sameDurableSerializedOwners(left, right) {');
const postwrite=func('async function exactReadyPostwriteOwner(next, stillOwned) {');
const producer=func('async function recordUnstableReadyAssistantObservation(state, first) {');
const cases=[];
async function verify(name,allow,options={}){
 let writes=0,creates=0,sends=0,tabReads=0,inspects=0,localReads=0,sessionReads=0;
 const first={href:'https://chatgpt.com/c/physical',busy:false,composerExists:true,composerText:'',
  latestAssistantHasContent:true,errorText:'',conversationLengthLimit:false,
  latestAssistantSignature:'long answer part a',latestTurnRole:'assistant',assistantCount:3,
  userCount:2,latestUserTurnKey:'physical-user-turn-2',latestUserText:'prior actual user turn'};
 const state={status:'RUNNING',phase:'READY',runEpoch:'epoch-1498',tabId:88,
  targetUrl:first.href,queue:['fresh unsent prompt A','fresh unsent prompt B'],
  sendAttempt:0,currentMessage:null,conversationRollover:null,
  readyWaitStartedAt:Date.now()-35*60*1000,readyBusyStableSince:null,
  lastPreSubmissionOutcome:null,submittedUserTurnCommitted:false};
 const local={automationRunEpoch:'epoch-1498',automationUserStop:false,
  skipeonStopPriorityIntentV1:null};
 const session={skipeonStopRecoveryFenceV1:null};
 if(options.omitPriorityTombstone)delete local.skipeonStopPriorityIntentV1;
 if(options.omitSessionTombstone)delete session.skipeonStopRecoveryFenceV1;
 if(options.invalidFirstKey)first.latestUserTurnKey='fallback-turn-2';
 if(options.noFirstKey)delete first.latestUserTurnKey;
 if(options.noFirstText)delete first.latestUserText;
 if(options.firstBusy)first.busy=true;
 if(options.firstDraft)first.composerText='draft from human';
 if(options.firstError)first.errorText='request failed';
 if(options.firstNoContent)first.latestAssistantHasContent=false;
 if(options.firstLimit)first.conversationLengthLimit=true;
 if(options.firstNoUsers)first.userCount=0;
 if(options.firstForeignURL)first.href='https://chatgpt.com/c/foreign';
 if(options.recentDeadline)state.readyWaitStartedAt=Date.now()-300;
 if(options.sendPending)state.sendAttempt=1;
 if(options.submittedKey)state.submittedUserTurnKey='already committed';
 if(options.otherRollover)state.conversationRollover={reason:'UNRESOLVED'};
 if(options.stoppedState)state.status='STOPPED';
 if(options.noQueue)state.queue=[];
 let setupState=JSON.stringify(state);
 const ctx={
  Object,JSON,Array,Math,Number,Boolean,String,Date,
  isRunning:true,controllerGeneration:1,
  AUTOMATION_STATE_KEY:'automationState',AUTOMATION_EPOCH_KEY:'automationRunEpoch',
  AUTOMATION_STOP_KEY:'automationUserStop',
  PRE_SUBMISSION_IDLE_STALL_MS:15*60*1000,
  normalizeText:x=>String(x??'').replace(/\s+/g,' ').trim(),
  normalizeChatTargetUrl:x=>x,
  rolloverSafeReady:x=>Boolean(x&&x.status==='RUNNING'&&x.phase==='READY'&&Array.isArray(x.queue)&&!x.currentMessage&&!x.submissionClickLatchedAt&&!x.submittedUserTurnCommitted&&!x.submittedUserTurnKey),
  recoveryOwnerFence:x=>()=>x.status==='RUNNING'&&x.runEpoch==='epoch-1498',
  stableChatTabRoute:x=>x?.status==='complete'&&Number.isInteger(x.id),
  sleep:async()=>{},
  readAutomationTabWithDeadline:async()=>{
   tabReads++;
   return {id:88,status:'complete',url:options.foreignTabOnSecondRead&&tabReads===2?'https://chatgpt.com/c/replaced':state.targetUrl};
  },
  inspectConversation:async()=>{
   inspects++;
   const v={...first};
   if(options.changedUserTurn)v.latestUserTurnKey='new-foreign-user-turn';
   if(options.changedUserText)v.latestUserText='another user message';
   if(options.changedAssistantText)v.latestAssistantSignature='long answer part b';
   if(options.secondDraft)v.composerText='human is typing';
   if(options.secondBusy)v.busy=true;
   if(options.secondLimit)v.conversationLengthLimit=true;
   return v;
  },
  persistState:async next=>{
   writes++;
   local.automationState=JSON.parse(JSON.stringify(next));
   if(options.manualStopAfterPersist)local.automationUserStop=true;
   if(options.priorityStopAfterPersist)local.skipeonStopPriorityIntentV1={nonce:'priority-stop'};
   if(options.sessionStopAfterPersist)session.skipeonStopRecoveryFenceV1={nonce:'emergency-stop'};
   if(options.successorEpochAfterPersist)local.automationRunEpoch='epoch-new';
   if(options.changedQueueAfterPersist)local.automationState.queue[1]='replaced tail';
   return true;
  },
  chrome:{storage:{
   local:{get:async keys=>{
    localReads++;
    const v=Object.fromEntries(keys.filter(k=>Object.hasOwn(local,k)).map(k=>[k,JSON.parse(JSON.stringify(local[k]))]));
    if(options.latePriorityStopAtFirstRead&&localReads===1)local.skipeonStopPriorityIntentV1={nonce:'late-priority'};
    if(options.lateSessionStopOnFinalLocal&&localReads===3)session.skipeonStopRecoveryFenceV1={nonce:'late-final-session'};
    return v;
   }},
   session:{get:async key=>{
    sessionReads++;
    const v=Object.fromEntries([key].filter(k=>Object.hasOwn(session,k)).map(k=>[k,JSON.parse(JSON.stringify(session[k]))]));
    if(options.lateSessionStopAtFirstRead&&sessionReads===1)session.skipeonStopRecoveryFenceV1={nonce:'late-session'};
    return v;
   }}
  }}
 };
 if(options.noSessionAPI)delete ctx.chrome.storage.session;
 try{
  vm.runInNewContext(fingerprintFunctions+'\n'+readyOwner+'\n'+durable+'\n'+compare+'\n'+postwrite+'\n'+producer+
  '\nglobalThis.qa1498Producer=recordUnstableReadyAssistantObservation;',ctx);
  const returned=await ctx.qa1498Producer(state,first);
  assert.equal(Boolean(returned),allow,'exact current-source unstable READY producer must honor owner and Stop');
  if(allow){
   assert.equal(writes,1);
   assert.equal(localReads,3);
   assert.equal(sessionReads,3);
   assert.equal(state.lastPreSubmissionOutcome.kind,'PRE_SUBMISSION_UNSTABLE_ASSISTANT');
   assert.equal(state.readyStableSignature,null);
   assert.equal(state.readyStableSince,null);
   assert.equal(state.conversationRollover,null,'unstable original assistant cannot silently create rollover intent');
   assert.deepEqual([...state.queue],['fresh unsent prompt A','fresh unsent prompt B']);
  }else{
   assert.equal(JSON.stringify(state),setupState,'ineligible or revoked owner must not adopt state');
  }
  assert.equal(creates,0);assert.equal(sends,0);
  cases.push({name,passed:true,writes,tabReads,inspects,localReads,sessionReads});
 }catch(error){
  cases.push({name,passed:false,error:String(error).slice(0,420),writes,tabReads,inspects,localReads,sessionReads});
 }
}
(async()=>{
 await verify('unchanged user-turn stable observations continue original tab',true);
 await verify('changing assistant text retains original-tab observation',true,{changedAssistantText:true});
 await verify('missing previous user turn key denies source READY update',false,{noFirstKey:true});
 await verify('synthetic fallback-turn is not durable prior user turn',false,{invalidFirstKey:true});
 await verify('missing previous user text denies READY update',false,{noFirstText:true});
 await verify('foreign user turn after native reinspection denies update',false,{changedUserTurn:true});
 await verify('foreign user text after native reinspection denies update',false,{changedUserText:true});
 await verify('foreign previous conversation URL denies update',false,{firstForeignURL:true});
 await verify('foreign native tab route on second read denies update',false,{foreignTabOnSecondRead:true});
 await verify('drafting human composer denies update',false,{firstDraft:true});
 await verify('new draft after reinspection denies update',false,{secondDraft:true});
 await verify('original generation still busy denies unstable-idle outcome',false,{firstBusy:true});
 await verify('second observation turns busy denies unstable-idle outcome',false,{secondBusy:true});
 await verify('visible error prohibits unstable idle outcome',false,{firstError:true});
 await verify('missing assistant output prohibits unstable idle outcome',false,{firstNoContent:true});
 await verify('explicit conversation length limit prohibits outcome',false,{firstLimit:true});
 await verify('second observation length limit prohibits outcome',false,{secondLimit:true});
 await verify('no previous physical user turn prohibits outcome',false,{firstNoUsers:true});
 await verify('waiting period not elapsed prohibits outcome',false,{recentDeadline:true});
 await verify('prior possible Send blocks unattended recovery',false,{sendPending:true});
 await verify('already committed user turn blocks unattended recovery',false,{submittedKey:true});
 await verify('previous rollover intent blocks duplicate staging',false,{otherRollover:true});
 await verify('manually stopped state blocks READY observation',false,{stoppedState:true});
 await verify('empty future queue cannot stage observation',false,{noQueue:true});
 await verify('Manual Stop after persist denies stale in-memory adoption',false,{manualStopAfterPersist:true});
 await verify('priority Stop after persist denies adoption',false,{priorityStopAfterPersist:true});
 await verify('emergency session Stop after persist denies adoption',false,{sessionStopAfterPersist:true});
 await verify('successor run epoch after persist denies adoption',false,{successorEpochAfterPersist:true});
 await verify('changed queue tail after persist denies adoption',false,{changedQueueAfterPersist:true});
 await verify('missing priority Stop tombstone denies adoption',false,{omitPriorityTombstone:true});
 await verify('missing session Stop tombstone denies adoption',false,{omitSessionTombstone:true});
 await verify('session Stop API absent denies adoption',false,{noSessionAPI:true});
 await verify('late priority Stop after first local read denies adoption',false,{latePriorityStopAtFirstRead:true});
 await verify('late session Stop after first session snapshot denies adoption',false,{lateSessionStopAtFirstRead:true});
 await verify('late emergency Stop during final local read denies adoption',false,{lateSessionStopOnFinalLocal:true});
 const passing=cases.filter(x=>x.passed).length,failing=cases.length-passing;
 fs.writeFileSync(outPath,JSON.stringify({schema:'QA1498-actual-source-unstable-assistant-READY-35-case-producer-v1',
 sourceSHA256,passing,failing,cases,physicalSends:0,tabCreates:0},null,2)+'\n');
 for(const x of cases)console.log(x.passed?'PASS':'FAIL',x.name,x.error||'');
 console.log('RESULT',passing,failing);
 if(failing)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=2;});
