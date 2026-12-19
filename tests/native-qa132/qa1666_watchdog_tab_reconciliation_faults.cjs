'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),file=path.join(root,'application/background.js');
const source=fs.readFileSync(file,'utf8'),sha=v=>crypto.createHash('sha256').update(v).digest('hex').toUpperCase();
const baseline='20D387D2E7D3BC5B64A34F30E3C4FC5355BC7BF6B63F204FE5396BDF2205C5D1';
assert.equal(sha(source),process.env.QA1666_EXPECTED_SHA||baseline,'Wrong source');
const first='async function reconcileTargetTabBindingFromStorage() {',last='// Serialize popup Start intents.';
const a=source.indexOf(first),b=source.indexOf(last,a+first.length);
assert.ok(a>0&&b>a,'Watchdog function must be source-extractable');
const exact=source.slice(a,b);
assert.equal(source.split(first).length-1,1,'Duplicate watchdog');
const cases=[
 ['valid unchanged exact physical tab',{},true],
 ['valid normalized same-tab canonical update',{needsUpdate:true},true],
 ['Manual Stop published while awaited physical tab read',{duringTab:'manual-stop'},false],
 ['emergency session Stop published while awaited physical tab read',{duringTab:'session-stop'},false],
 ['priority Stop published while awaited physical tab read',{duringTab:'priority-stop'},false],
 ['successor epoch published while awaited physical tab read',{duringTab:'successor-epoch'},false],
 ['same-epoch queue tail replaced while awaited physical tab read',{duringTab:'queue-tail'},false],
 ['durable running mirror withdrawn while awaited tab read',{duringTab:'running-false'},false],
 ['terminal durable owner published while awaited tab read',{duringTab:'terminal-owner'},false],
 ['read-only local owner proof unavailable after tab read',{duringTab:'local-proof-fails'},false],
 ['read-only emergency session proof unavailable after tab read',{duringTab:'session-proof-fails'},false],
 ['Manual Stop publishes during canonical target storage write',{needsUpdate:true,afterWrite:'manual-stop'},false],
 ['priority Stop publishes during canonical target storage write',{needsUpdate:true,afterWrite:'priority-stop'},false],
 ['emergency session Stop publishes during canonical target storage write',{needsUpdate:true,afterWrite:'session-stop'},false],
 ['successor Start changes durable run during canonical target storage write',{needsUpdate:true,afterWrite:'successor-epoch'},false],
 ['successor queue rewrites durable state during canonical storage write',{needsUpdate:true,afterWrite:'queue-tail'},false],
 ['storage write rejection never publishes volatile bound tab',{needsUpdate:true,afterWrite:'write-reject'},false],
 ['worker starts owning execution while tab read awaits',{duringTab:'controller-start'},false],
 ['exact physical tab ID mismatch never rebinding',{wrongTab:true},false],
 ['tab target URL differs from exact canonical target',{foreignURL:true},false]
];
function fresh(needsUpdate){
 return {
  status:'RUNNING',phase:'READY',runEpoch:'epoch1666',tabId:33,
  targetUrl:needsUpdate?'https://chatgpt.com/c/exact-owner/?some=temporary':'https://chatgpt.com/c/exact-owner',
  queue:['next queued prompt','following prompt'],currentMessage:null,
  sourceSequence:['next queued prompt','following prompt'],repeatSequence:['next queued prompt','following prompt'],
  sendAttempt:0,submissionClickLatchedAt:null,submittedUserTurnCommitted:false,
  submittedUserTurnKey:null,conversationRollover:null,repeatContinuously:false,cyclesCompleted:0,
  unresolvedSubmissions:[],archivedFirstSendCumulativeCount:0
 };
}
function norm(input){
 try{
  const u=new URL(input);
  if(u.origin!=='https://chatgpt.com'||!/^\/c\/[a-z0-9-]+\/?$/i.test(u.pathname))return null;
  return u.origin+u.pathname.replace(/\/$/,'');
 }catch{return null}
}
async function run(options){
 const saved=fresh(options.needsUpdate===true);
 const control={
  automationState:structuredClone(saved),
  automationUserStop:false,automationRunEpoch:saved.runEpoch,
  isRunning:true,skipeonStopPriorityIntentV1:null,
  skipeonUpdateAdmissionFenceV1:null
 },session={skipeonStopRecoveryFenceV1:null};
 let reads=0,tabReads=0,writes=0,proofs=0,lockCalls=0;
 const mutate=event=>{
  switch(event){
   case 'manual-stop':control.automationUserStop=true;break;
   case 'session-stop':session.skipeonStopRecoveryFenceV1={intent:'STOP'};break;
   case 'priority-stop':control.skipeonStopPriorityIntentV1={intent:'STOP'};break;
   case 'successor-epoch':control.automationRunEpoch='epoch-successor';break;
   case 'queue-tail':control.automationState.queue[1]='successor prompt';break;
   case 'running-false':control.isRunning=false;break;
   case 'terminal-owner':control.automationState.status='STOPPED';control.isRunning=false;break;
  }
 };
 const ctx=vm.createContext({
  isRunning:false,executionPromise:null,startInFlight:false,lockedTabId:null,
  lastStateFingerprint:'cached',lastStateWrittenAt:12000,
  AUTOMATION_STATE_KEY:'automationState',
  AUTOMATION_STOP_KEY:'automationUserStop',
  AUTOMATION_EPOCH_KEY:'automationRunEpoch',
  normalizeChatTargetUrl:norm,
  updateFenceBlocksAdmission:()=>false,
  serializedStorageMutation:async fn=>{lockCalls++;return await fn()},
  readAutomationTabWithDeadline:async()=>{
    tabReads++;
    if(options.duringTab){
      if(options.duringTab==='controller-start')ctx.isRunning=true;
      else mutate(options.duringTab);
    }
    return {id:options.wrongTab?99:33,
      url:options.foreignURL?'https://chatgpt.com/c/foreign-conversation':
       'https://chatgpt.com/c/exact-owner'};
  },
  findTargetChatTab:async()=>null,
  exactReadyPostwriteOwner:async(next,stillOwner)=>{
    proofs++;
    try{
      const x=await ctx.chrome.storage.local.get();
      const y=await ctx.chrome.storage.session.get();
      return Boolean(stillOwner() && x.automationUserStop===false &&
        x.isRunning===true && x.skipeonStopPriorityIntentV1===null &&
        x.automationRunEpoch===next.runEpoch &&
        JSON.stringify(x.automationState)===JSON.stringify(next) &&
        y.skipeonStopRecoveryFenceV1===null);
    }catch{return false}
  },
  chrome:{storage:{
    local:{
      get:async()=>{
        reads++;
        if(options.duringTab==='local-proof-fails'&&tabReads>0)throw Error('LOCAL_READ_UNAVAILABLE');
        return structuredClone(control);
      },
      set:async obj=>{
        writes++;
        if(options.afterWrite==='write-reject')throw Error('REJECTED');
        Object.assign(control,structuredClone(obj));
        mutate(options.afterWrite);
      }
    },
    session:{get:async()=>{
      if(options.duringTab==='session-proof-fails'&&tabReads>0)throw Error('SESSION_READ_UNAVAILABLE');
      return structuredClone(session);
    }}
  }},
  console:{warn:()=>{}},
  Object,Boolean,Array,Number,Date,JSON,URL
 });
 vm.runInContext(exact,ctx,{filename:'qa1666-real-watchdog-source.js'});
 const result=await ctx.reconcileTargetTabBindingFromStorage();
 return {accepted:Boolean(result),lockedTabId:ctx.lockedTabId,
   reads,tabReads,writes,proofs,lockCalls,lastStateFingerprint:ctx.lastStateFingerprint};
}
(async()=>{
 const failures=[],observations=[];
 for(const [name,options,expected] of cases){
  const r=await run(options);
  const good=r.accepted===expected &&
    (expected?r.lockedTabId===33:r.lockedTabId===null);
  observations.push({name,expected,actual:r.accepted,
    lockedTabId:r.lockedTabId,proofs:r.proofs,writes:r.writes});
  if(!good)failures.push({name,expected,r});
 }
 const output={schema:'QA1666_WATCHDOG_EXACT_PHYSICAL_TAB_POSTREAD_POSTWRITE_OWNER_v1',
  sourceSHA256:sha(source),extractedFunctionSHA256:sha(exact),
  cases:cases.length,pass:cases.length-failures.length,failed:failures,
  observations,exactSourceExtracted:true,realChromeExternalStorage:false,
  originalG16Credit:0,physicalSends:0,release:'BLOCKED'};
 console.log('QA1666_WATCHDOG_STOP_OWNER_RED_GREEN '+JSON.stringify(output));
 assert.equal(failures.length,0,'Watchdog adopted physical tab after Stop or successor');
})().catch(e=>{console.error(e.stack);process.exitCode=1});
