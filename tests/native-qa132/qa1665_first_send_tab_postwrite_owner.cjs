'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const crypto=require('node:crypto'),vm=require('node:vm');
const root=path.resolve(__dirname,'../..');
const source=fs.readFileSync(path.join(root,'application/background.js'),'utf8');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex').toUpperCase();
const baseline='A8111E18FAA20AA24DF818717D47E8B8B76DF9C449486CFC73C2A1664F1AA133';
assert.equal(hash(source),process.env.QA1665_EXPECTED_SHA||baseline,'Wrong exact runnable source');
const begin='async function repairRecordedFirstSendTabBinding(state) {';
const end='async function reconcileTargetTabBindingFromStorage() {';
const a=source.indexOf(begin),b=source.indexOf(end,a+begin.length);
assert.ok(a>=0&&b>a,'Original function must be uniquely source-extractable');
const fn=source.slice(a,b);
assert.equal(source.split(begin).length-1,1);
const uri=u=>{try {let url=new URL(u);return url.origin==='https://chatgpt.com' && (url.pathname==='/'||/^\/c\/[^/]+$/.test(url.pathname))?url.origin+url.pathname:null}catch{return null}};
const state=()=>({
 status:'RUNNING',phase:'WAITING',runEpoch:'epoch1665',tabId:33,
 targetUrl:'https://chatgpt.com/',currentMessage:'first user prompt',
 submittedUserTurnCommitted:true,submittedUserTurnKey:'user-turn-2',
 submittedUserCount:2,userCountBefore:1,userTurnKeysBefore:['user-turn-1'],
 sendAttempt:1,responseStartedAt:6000,queue:['first user prompt','next prompt'],
 sourceSequence:['first user prompt','next prompt'],
 repeatSequence:['first user prompt','next prompt'],
 lastConversationRollover:{sourceTabId:33,newTabId:44,completedAt:5000}
});
const cases=[
 ['normal stable first-Send exact physical tab',{},true],
 ['local Manual Stop after accepted persistent tab rebinding',{afterPersist:'manual-stop'},false],
 ['durable isRunning false after persisted tab rebinding',{afterPersist:'running-false'},false],
 ['emergency session Stop after accepted write',{afterPersist:'session-stop'},false],
 ['priority Stop after accepted write',{afterPersist:'priority-stop'},false],
 ['successor run epoch after accepted write',{afterPersist:'successor-epoch'},false],
 ['successor same-epoch queue changed after accepted write',{afterPersist:'queue-mutated'},false],
 ['new durable terminal state after accepted write',{afterPersist:'terminal-owner'},false],
 ['last local control check rejects after persisted write',{afterPersist:'local-get-fails'},false],
 ['last session control check rejects after persisted write',{afterPersist:'session-get-fails'},false],
 ['persistence explicitly rejected',{afterPersist:'deny-persist'},false],
 ['first physical tab has pending alternate URL',{pendingUrl:'https://example.org/'},false],
 ['first physical tab id wrong',{wrongTabId:true},false],
 ['new tab response turn cannot be verified',{badSubmission:true},false]
];
function exercise(options){
 let reads=0,checks=0,writes=0,tabReads=0,inspections=0;
 const s=state(),control={
 automationState:structuredClone(s),automationRunEpoch:s.runEpoch,
 automationUserStop:false,skipeonStopPriorityIntentV1:null,isRunning:true
 },session={skipeonStopRecoveryFenceV1:null};
 const nextTab=()=>({
   id:options.wrongTabId?99:44,url:'https://chatgpt.com/c/real-first-send',
   ...(options.pendingUrl?{pendingUrl:options.pendingUrl}:{})
 });
 const ctx=vm.createContext({
  chrome:{storage:{
    local:{get:async()=>{
      reads++;
      if(options.afterPersist==='local-get-fails'&&writes>0)throw Error('INJECTED_LOCAL_UNAVAILABLE');
      return structuredClone(control);
    }},
    session:{get:async()=>{
      if(options.afterPersist==='session-get-fails'&&writes>0)throw Error('INJECTED_SESSION_UNAVAILABLE');
      return structuredClone(session);
    }}
  }},
  AUTOMATION_STATE_KEY:'automationState',
  AUTOMATION_EPOCH_KEY:'automationRunEpoch',
  AUTOMATION_STOP_KEY:'automationUserStop',
  normalizeChatTargetUrl:uri,normalizeText:v=>String(v||'').trim(),
  stableChatTabRoute:tab=>!tab.pendingUrl && tab.id===44,
  recoveryOwnerFence:()=>()=>true,
  submissionAlreadyObserved:()=>options.badSubmission!==true,
  readAutomationTabWithDeadline:async()=>{tabReads++;return nextTab();},
  inspectConversation:async()=>{inspections++;return{
    href:'https://chatgpt.com/c/real-first-send',
    userCount:2,userTurnKeys:['user-turn-1','user-turn-2'],
    userTexts:['previous','first user prompt']
  }},
  sleep:async()=>{},
  persistState:async next=>{
    writes++;
    if(options.afterPersist==='deny-persist')return false;
    control.automationState=structuredClone(next);
    switch(options.afterPersist){
      case 'manual-stop':control.automationUserStop=true;break;
      case 'running-false':control.isRunning=false;break;
      case 'priority-stop':control.skipeonStopPriorityIntentV1={intent:'STOP'};break;
      case 'session-stop':session.skipeonStopRecoveryFenceV1={intent:'STOP'};break;
      case 'successor-epoch':control.automationRunEpoch='successor';break;
      case 'queue-mutated':control.automationState.queue[1]='different';break;
      case 'terminal-owner':control.automationState.status='STOPPED';control.isRunning=false;break;
    }
    return true;
  },
  // Independent postwrite guard oracle: actual exactReadyPostwriteOwner already
  // separately qualified on 18 preserved source-bound READY owner adversarial cases.
  // This matrix proves the first-Send rebinder must invoke the same guard.
  exactReadyPostwriteOwner:async(next,stillOwned)=>{
    checks++;
    try{
      const a=await ctx.chrome.storage.local.get();
      const b=await ctx.chrome.storage.session.get();
      return Boolean(stillOwned() && a.automationUserStop===false && a.isRunning===true &&
        a.skipeonStopPriorityIntentV1===null && a.automationRunEpoch===next.runEpoch &&
        a.automationState?.runEpoch===next.runEpoch &&
        a.automationState?.status==='RUNNING' &&
        JSON.stringify(a.automationState)===JSON.stringify(next) &&
        b.skipeonStopRecoveryFenceV1===null);
    }catch{return false;}
  },
  lockedTabId:33,
  Object,JSON,Boolean,Number,Array,Date,URL
 });
 vm.runInContext(fn,ctx,{filename:'qa1665-original-first-Send-tab-binding-source.js'});
 return ctx.repairRecordedFirstSendTabBinding(s).then(result=>({
   result:Boolean(result),tabId:s.tabId,targetUrl:s.targetUrl,
   lockedTabId:ctx.lockedTabId,writes,checks,reads,tabReads,inspections
 }));
}
(async()=>{
 const fails=[],passes=[],observations=[];
 for(const [name,options,expected] of cases){
  const r=await exercise(options);
  const correct=r.result===expected&&
    ((expected&&r.tabId===44&&r.lockedTabId===44)||
     (!expected&&r.tabId===33&&r.lockedTabId===33));
  observations.push({name,expected,actual:r.result,tabId:r.tabId,
   physicalTabCommitted:r.lockedTabId===44,
   durablePostwriteOwnerChecks:r.checks,storageWrites:r.writes});
  if(correct)passes.push(name);else fails.push({name,expected,r});
 }
 const result={schema:'QA1665_ORIGINAL_FIRST_SEND_TAB_POSTWRITE_STOP_FENCE_v1',
   actualSourceSHA256:hash(source),extractedSourceSHA256:hash(fn),
   testCases:cases.length,passing:passes.length,failures:fails,
   observations,immutableG16Credit:0,
   authenticatedSends:0,actualProductionModified:false,release:'BLOCKED'};
 console.log('QA1665_FIRST_SEND_BINDING_STOP_RACE_RED_GREEN '+JSON.stringify(result));
 assert.equal(fails.length,0,'First-Send physical binding accepted stale durable Stop owner');
})().catch(e=>{console.error(e.stack);process.exitCode=1});
