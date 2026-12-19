'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..');
const source=fs.readFileSync(path.join(root,'application/background.js'),'utf8');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex').toUpperCase();
const parent='01E07E0811263F1BF4F1AFC76483080F490CCCD2854D1410DE6D7AA91AEFC49C';
assert.equal(sha(source),process.env.QA1671_EXPECTED_SHA||parent);
const between=(a,b)=>{
 const x=source.indexOf(a),y=source.indexOf(b,x+a.length);
 assert.ok(x>=0&&y>x,JSON.stringify({a,b,x,y}));return source.slice(x,y)
};
const fragments=[
 between('function sameCanonicalPromptArray(', 'function recoveryOwnerFence('),
 between('function recoveryOwnerFence(', 'async function commitPreparedSubmissionIntent('),
 between('function durableStateFingerprint(', '// Normalize developer-visible failures'),
 between('function rolloverSafeReady(', '// No successful response'),
 between('const READY_BUSY_UNCHANGED_ROLLOVER_MS =','async function waitForSafeSubmissionWindow(')
];
assert.equal(source.split('async function recordUnstableReadyAssistantObservation(state, first)').length-1,1);
const url='https://chatgpt.com/c/qa1671-owner';
const view=()=>({
 href:url,busy:false,composerExists:true,composerText:'',
 latestAssistantHasContent:true,errorText:null,conversationLengthLimit:false,
 latestAssistantSignature:'response still changing',
 userCount:2,assistantCount:2,latestTurnRole:'assistant',
 latestUserTurnKey:'prior-exact-turn',latestUserText:'prior exact user prompt'
});
const state=()=>({
 status:'RUNNING',phase:'READY',runEpoch:'qa1671-epoch',
 tabId:44,targetUrl:url,
 queue:['unsent new prompt','unsent next prompt'],
 sourceSequence:['unsent new prompt','unsent next prompt'],
 repeatSequence:['unsent new prompt','unsent next prompt'],
 currentMessage:null,sendAttempt:0,submissionClickLatchedAt:null,
 submittedUserTurnCommitted:false,submittedUserTurnKey:null,
 conversationRollover:null,unresolvedSubmissions:[],
 repeatContinuously:false,cyclesCompleted:0,
 readyWaitStartedAt:Date.now()-45*60*1000,readyStableSince:null,readyStableSignature:'older response'
});
const cases=[
 ['verified same-turn unstable assistant stays on original tab',{},true],
 ['not old enough to stage observation',{recent:true},false],
 ['possible user Send prevents unstabilized observation',{sendAttempt:true},false],
 ['committed Send prevents pre-Send fallback',{submitted:true},false],
 ['first snapshot busy is not finished assistant',{firstBusy:true},false],
 ['first snapshot has an unsent composer draft',{draftFirst:true},false],
 ['first snapshot has foreign URL',{foreignFirst:true},false],
 ['first snapshot has no valid user-turn key',{badKey:true},false],
 ['first physical Chrome tab wrong id',{wrongTab:true},false],
 ['first physical tab has pending foreign URL',{pendingUrl:true},false],
 ['second inspection changed user turn',{changedTurn:true},false],
 ['second inspection entered busy generation',{secondBusy:true},false],
 ['second inspection foreign conversation',{foreignSecond:true},false],
 ['second inspection found unsent draft',{draftSecond:true},false],
 ['durable Manual Stop during original tab read',{atTab:'manual-stop'},false],
 ['emergency session Stop during original tab read',{atTab:'session-stop'},false],
 ['new durable queue tail during original tab read',{atTab:'queue-tail'},false],
 ['new durable queue tail during confirmation sleep',{duringSleep:'queue-tail'},false],
 ['priority Stop during confirmation sleep',{duringSleep:'priority-stop'},false],
 ['successor controller generation during sleep',{duringSleep:'controller-generation'},false],
 ['Manual Stop after accepted persisted observation',{afterWrite:'manual-stop'},false],
 ['emergency session Stop after accepted persisted observation',{afterWrite:'session-stop'},false],
 ['successor queue tail after accepted persisted observation',{afterWrite:'queue-tail'},false],
 ['successor epoch after accepted persisted observation',{afterWrite:'successor'},false],
 ['unavailable canonical local read after observation write',{afterWrite:'local-fails'},false],
 ['unavailable session Stop read after observation write',{afterWrite:'session-fails'},false],
 ['persistence failure does not publish new observation',{afterWrite:'write-rejected'},false]
];
async function execute(opts){
 const curr=state(),first=view(),control={
  automationState:structuredClone(curr),automationRunEpoch:curr.runEpoch,
  automationUserStop:false,isRunning:true,skipeonStopPriorityIntentV1:null
 },session={skipeonStopRecoveryFenceV1:null};
 let writes=0,tabs=0,inspections=0,sleeps=0,localReads=0,sessionReads=0;
 const mutate=tag=>{
  switch(tag){
   case 'manual-stop':control.automationUserStop=true;break;
   case 'session-stop':session.skipeonStopRecoveryFenceV1={intent:'STOP'};break;
   case 'priority-stop':control.skipeonStopPriorityIntentV1={intent:'STOP'};break;
   case 'queue-tail':control.automationState.queue[1]='different durable queued occurrence';break;
   case 'successor':control.automationRunEpoch='different epoch';break;
   case 'controller-generation':ctx.controllerGeneration++;break;
  }
 };
 const normalize=v=>{try{
   const x=new URL(v);
   return x.origin==='https://chatgpt.com'&&/^\/c\/[a-z0-9-]+\/?$/i.test(x.pathname)
    ?x.origin+x.pathname.replace(/\/$/,''):null
 }catch{return null}};
 const ctx=vm.createContext({
  isRunning:true,controllerGeneration:10,
  AUTOMATION_STATE_KEY:'automationState',
  AUTOMATION_STOP_KEY:'automationUserStop',
  AUTOMATION_EPOCH_KEY:'automationRunEpoch',
  normalizeText:v=>String(v||'').trim(),
  normalizeChatTargetUrl:normalize,
  readAutomationTabWithDeadline:async()=>{
   tabs++;
   if(tabs===1&&opts.atTab)mutate(opts.atTab);
   return {id:opts.wrongTab?77:44,url,
    pendingUrl:opts.pendingUrl?'https://example.org/':undefined,
    status:'complete',windowId:2,incognito:false}
  },
  stableChatTabRoute:tab=>tab.status==='complete'&&!tab.pendingUrl&&!tab.incognito,
  inspectConversation:async()=>{
   inspections++;
   return {...first,
    latestUserTurnKey:opts.changedTurn?'foreign-user-turn':first.latestUserTurnKey,
    latestUserText:opts.changedTurn?'foreign prompt':first.latestUserText,
    composerText:opts.draftSecond?'conflicting draft':'',
    href:opts.foreignSecond?'https://chatgpt.com/c/foreign':url,
    busy:Boolean(opts.secondBusy)}
  },
  sleep:async()=>{
   sleeps++;
   if(sleeps===1&&opts.duringSleep)mutate(opts.duringSleep)
  },
  persistState:async next=>{
   writes++;
   if(opts.afterWrite==='write-rejected')return false;
   control.automationState=structuredClone(next);
   if(opts.afterWrite&&!opts.afterWrite.endsWith('-fails'))mutate(opts.afterWrite);
   return true;
  },
  chrome:{storage:{
   local:{get:async()=>{
    localReads++;
    if(writes>0&&opts.afterWrite==='local-fails')throw Error('LOCAL_OWNER_UNAVAILABLE');
    return structuredClone(control);
   }},
   session:{get:async()=>{
    sessionReads++;
    if(writes>0&&opts.afterWrite==='session-fails')throw Error('SESSION_STOP_UNAVAILABLE');
    return structuredClone(session);
   }}
  }},
  Object,Array,Date,Math,Set,Map,Number,Boolean,JSON,URL,
  encodeURIComponent,parseInt
 });
 vm.runInContext('const PRE_SUBMISSION_IDLE_STALL_MS=15*60*1000;',ctx);
 for(const code of fragments)vm.runInContext(code,ctx,{filename:'qa1671-actual-current-READY-source.js'});
 if(opts.recent)curr.readyWaitStartedAt=Date.now()-1000;
 if(opts.sendAttempt)curr.sendAttempt=1;
 if(opts.submitted)curr.submittedUserTurnCommitted=true;
 if(opts.firstBusy)first.busy=true;
 if(opts.draftFirst)first.composerText='conflicting draft';
 if(opts.foreignFirst)first.href='https://chatgpt.com/c/foreign';
 if(opts.badKey)first.latestUserTurnKey='fallback-turn-1';
 control.automationState=structuredClone(curr);
 try{
  const accepted=await ctx.recordUnstableReadyAssistantObservation(curr,first);
  return{accepted,reason:curr.lastPreSubmissionOutcome?.kind||null,
   queue:curr.queue.slice(),phase:curr.phase,tabId:curr.tabId,
   writes,tabs,inspections,sleeps,localReads,sessionReads,
   noPhysicalSendAttempt:true};
 }catch(e){return{accepted:false,error:e.message,
   reason:curr.lastPreSubmissionOutcome?.kind||null,writes,tabs,inspections,
   sleeps,localReads,sessionReads}}
}
(async()=>{
 const fails=[],observations=[];
 for(const [name,opts,expected] of cases){
  const r=await execute(opts);
  const correct=Boolean(r.accepted)===expected &&
    (expected?r.reason==='PRE_SUBMISSION_UNSTABLE_ASSISTANT'&&r.writes===1:
     r.reason===null) && r.writes<=1 && r.tabId===44 || false;
  if(!correct)fails.push({name,expected,actual:r});
  observations.push({name,expected,actual:Boolean(r.accepted),reason:r.reason,
   writes:r.writes,tabReads:r.tabs,localReads:r.localReads,sessionReads:r.sessionReads,
   error:r.error||null});
 }
 const report={schema:'QA1671_ACTUAL_UNSTABLE_READY_ASSISTANT_DURABLE_PREWRITE_OWNER_v1',
  sourceSHA256:sha(source),cases:cases.length,passed:cases.length-fails.length,
  failures:fails,observations,actualFunction:'recordUnstableReadyAssistantObservation',
  originalG16Credit:0,physicalSends:0,productionModified:false,release:'BLOCKED'};
 console.log('QA1671_UNSTABLE_ASSISTANT_CURRENT_SOURCE_RED_GREEN '+JSON.stringify(report));
 assert.equal(fails.length,0,'Stale durable queue-tail accepted during unstable READY observation');
})().catch(e=>{console.error(e.stack);process.exitCode=1});
