'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..');
const source=fs.readFileSync(path.join(root,'application/background.js'),'utf8');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
const candidate=process.env.QA1670_EXPECTED_SHA||'F29B2E0D28F5A462CD71F85FE5FFFC115B5223284E5E33986775DCA87649B5D4';
assert.equal(sha(source),candidate);
const between=(a,b)=>{
 const x=source.indexOf(a),y=source.indexOf(b,x+a.length);
 assert.ok(x>=0&&y>x,JSON.stringify({a,b,x,y}));
 return source.slice(x,y)
};
const fragments=[
 between('function sameCanonicalPromptArray(', 'function recoveryOwnerFence('),
 between('function recoveryOwnerFence(', 'async function commitPreparedSubmissionIntent('),
 between('function durableStateFingerprint(', '// Normalize developer-visible failures'),
 between('function rolloverSafeReady(', '// No successful response'),
 between('const READY_BUSY_UNCHANGED_ROLLOVER_MS =', 'async function waitForSafeSubmissionWindow(')
];
assert.equal(source.split('async function recordBusyReadyObservation(state, snapshot)').length-1,1);
assert.equal(source.split('async function recordUnstableReadyAssistantObservation(state, first)').length-1,1);
assert.equal(source.includes('function stageUnchangedBusyReadyRollover('),false);
assert.equal(source.includes('function stageUnstableReadyAssistantRollover('),false);
const origin='https://chatgpt.com/c/qa1670-exact';
const shot=()=>({href:origin,busy:true,composerExists:true,composerText:'',
  latestAssistantSignature:'uninterrupted original generation',
  userCount:2,assistantCount:2,latestTurnRole:'assistant',
  latestUserTurnKey:'verified-user-turn-2',latestUserText:'preceding user prompt'});
const state=()=>({
 status:'RUNNING',phase:'READY',runEpoch:'qa1670-live-owner',
 tabId:33,targetUrl:origin,queue:['unsent first prompt','unsent second prompt'],
 sourceSequence:['unsent first prompt','unsent second prompt'],
 repeatSequence:['unsent first prompt','unsent second prompt'],
 currentMessage:null,sendAttempt:0,submissionClickLatchedAt:null,
 submittedUserTurnCommitted:false,submittedUserTurnKey:null,
 unresolvedSubmissions:[],conversationRollover:null,repeatContinuously:false,
 cyclesCompleted:0,readyBusyStableSince:Date.now()-6*60*1000,
 readyWaitStartedAt:Date.now()-7*60*1000,
 readyBusyFingerprint:null,readyBusyTurnFingerprint:null
});
const cases=[
 ['accepted stable original generation',{},true,'PRE_SEND_UNCHANGED_GENERATION'],
 ['accepted same-turn changing assistant output',{changingAssistant:true},true,'PRE_SEND_CONTINUOUS_GENERATION'],
 ['two minute previous generation is not abandoned',{recent:true},false],
 ['possible Send attempt forbids rollover',{sendAttempt:true},false],
 ['live composer draft forbids rollover',{draft:true},false],
 ['foreign first observed conversation forbids rollover',{foreignFirst:true},false],
 ['wrong exact physical tab id forbids rollover',{wrongTab:true},false],
 ['pending foreign navigation forbids rollover',{pendingUrl:true},false],
 ['new user turn in second observation forbids rollover',{changedTurn:true},false],
 ['new draft in second observation forbids rollover',{lateDraft:true},false],
 ['generation becomes idle in second observation',{idleSecond:true},false],
 ['Manual Stop after first physical tab read',{atTab:'manual-stop'},false],
 ['emergency session Stop during physical tab observation',{atTab:'session-stop'},false],
 ['successor run after first physical tab read',{atTab:'successor'},false],
 ['queue tail changes during physical tab read',{atTab:'queue-tail'},false],
 ['queue tail changes during observation sleep',{duringSleep:'queue-tail'},false],
 ['priority Stop during observation sleep',{duringSleep:'priority-stop'},false],
 ['new controller generation during observation sleep',{duringSleep:'controller-generation'},false],
 ['durable Manual Stop after persistence acknowledgement',{afterPersist:'manual-stop'},false],
 ['emergency session Stop after persistence acknowledgement',{afterPersist:'session-stop'},false],
 ['durable successor epoch after persistence acknowledgement',{afterPersist:'successor'},false],
 ['durable queue rewrite after persistence acknowledgement',{afterPersist:'queue-tail'},false],
 ['independent local owner proof unreadable after persistence',{afterPersist:'local-fails'},false],
 ['independent session Stop proof unreadable after persistence',{afterPersist:'session-fails'},false],
 ['canonical persistence rejected',{afterPersist:'write-rejected'},false]
];
async function run(opts){
 const curr=state(),snapshot=shot();
 const control={automationState:structuredClone(curr),
  automationRunEpoch:curr.runEpoch,automationUserStop:false,isRunning:true,
  skipeonStopPriorityIntentV1:null};
 const session={skipeonStopRecoveryFenceV1:null};
 let tabReads=0,inspections=0,writes=0,localReads=0,sessionReads=0,sleeps=0;
 const change=type=>{
  switch(type){
   case 'manual-stop':control.automationUserStop=true;break;
   case 'priority-stop':control.skipeonStopPriorityIntentV1={stop:true};break;
   case 'session-stop':session.skipeonStopRecoveryFenceV1={stop:true};break;
   case 'successor':control.automationRunEpoch='successor';break;
   case 'queue-tail':control.automationState.queue[1]='successor new tail';break;
   case 'controller-generation':ctx.controllerGeneration=4;break;
  }
 };
 const norm=v=>{try{
   const u=new URL(v);
   return u.origin==='https://chatgpt.com'
     &&(u.pathname==='/'||/^\/c\/[a-z0-9-]+\/?$/i.test(u.pathname))
    ?u.origin+u.pathname.replace(/\/$/,''):null
 }catch{return null}};
 const ctx=vm.createContext({
  isRunning:true,controllerGeneration:3,
  AUTOMATION_STATE_KEY:'automationState',AUTOMATION_EPOCH_KEY:'automationRunEpoch',
  AUTOMATION_STOP_KEY:'automationUserStop',
  normalizeText:v=>String(v||'').trim(),normalizeChatTargetUrl:norm,
  readAutomationTabWithDeadline:async()=>{
   tabReads++;
   if(tabReads===1&&opts.atTab)change(opts.atTab);
   return{id:opts.wrongTab?99:33,
    url:origin,pendingUrl:opts.pendingUrl?'https://example.org/':undefined,
    status:'complete',windowId:1,incognito:false}
  },
  stableChatTabRoute:tab=>tab.status==='complete'&&!tab.pendingUrl&&tab.incognito!==true,
  sleep:async()=>{sleeps++;if(sleeps===1&&opts.duringSleep)change(opts.duringSleep)},
  inspectConversation:async()=>{
    inspections++;
    return {...snapshot,
      latestAssistantSignature:opts.changingAssistant?'still streaming tokens':'uninterrupted original generation',
      latestUserTurnKey:opts.changedTurn?'foreign-turn':'verified-user-turn-2',
      latestUserText:opts.changedTurn?'foreign message':'preceding user prompt',
      composerText:opts.lateDraft?'unsent draft':'',
      busy:!opts.idleSecond}
  },
  persistState:async next=>{
   writes++;
   if(opts.afterPersist==='write-rejected')return false;
   control.automationState=structuredClone(next);
   if(opts.afterPersist&&!opts.afterPersist.endsWith('-fails'))change(opts.afterPersist);
   return true
  },
  chrome:{storage:{
   local:{get:async()=>{
     localReads++;
     if(writes>0&&opts.afterPersist==='local-fails')throw Error('LOCAL_UNAVAILABLE');
     return structuredClone(control);
   }},
   session:{get:async()=>{
     sessionReads++;
     if(writes>0&&opts.afterPersist==='session-fails')throw Error('SESSION_UNAVAILABLE');
     return structuredClone(session);
   }}
  }},
  Object,Array,Date,Math,Set,Map,Number,Boolean,JSON,URL,parseInt,encodeURIComponent
 });
 for(const fragment of fragments)vm.runInContext(fragment,ctx,{filename:'qa1670-original-production-busy-READY-source.js'});
 curr.readyBusyFingerprint=ctx.readyBusyFingerprint(snapshot);
 curr.readyBusyTurnFingerprint=ctx.readyBusyTurnFingerprint(snapshot);
 control.automationState=structuredClone(curr);
 if(opts.recent)curr.readyBusyStableSince=Date.now()-2*60*1000;
 if(opts.sendAttempt)curr.sendAttempt=1;
 if(opts.draft)snapshot.composerText='held user draft';
 if(opts.foreignFirst)snapshot.href='https://chatgpt.com/c/foreign';
 try{
 const accepted=await ctx.recordBusyReadyObservation(curr,snapshot);
 return{accepted,reason:curr.conversationRollover?.reason||null,phase:curr.phase,
  queue:curr.queue.slice(),sendAttempt:curr.sendAttempt,tabReads,inspections,
  writes,localReads,sessionReads,sleeps,originalTabStillBound:curr.tabId===33,
  noPhysicalChromeTabCreated:true};
 }catch(e){return{error:e.message,accepted:false,
  phase:curr.phase,reason:curr.conversationRollover?.reason||null,writes,
  tabReads,inspections,localReads,sessionReads,sleeps}}
}
(async()=>{
 const fails=[],samples=[];
 for(const [name,opts,want,reason] of cases){
  const x=await run(opts),valid=Boolean(x.accepted)===want&&
   (want?x.reason===reason&&x.writes===1:x.reason===null)&&
   (x.writes===0||x.writes===1)&&x.phase==='READY';
  if(!valid)fails.push({name,want,reason,got:x});
  samples.push({name,expected:want,actual:x.accepted,reason:x.reason,
   writes:x.writes,tabReads:x.tabReads,sessionReads:x.sessionReads,
   error:x.error||null});
 }
 const receipt={schema:'QA1670_CURRENT_REAL_BUSY_READY_FULL_DURABLE_OWNER_v1',
  actualSourceSHA256:sha(source),cases:cases.length,passed:cases.length-fails.length,
  failures:fails,samples,immutableFrozenG16Credit:0,
  physicalTabsCreated:0,authenticatedSends:0,
  actualProductionModified:false,release:'BLOCKED'};
 console.log('QA1670_ACTUAL_BUSY_READY_REPLACEMENT_OWNER '+JSON.stringify(receipt));
 assert.equal(fails.length,0,'Actual current busy READY owner regression');
})().catch(e=>{console.error(e.stack);process.exitCode=1});
