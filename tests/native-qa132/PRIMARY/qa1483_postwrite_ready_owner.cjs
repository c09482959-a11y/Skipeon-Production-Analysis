'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),
crypto=require('node:crypto');
const source=process.argv[2],out=process.argv[3];
const text=fs.readFileSync(source,'utf8'),sha=crypto.createHash('sha256').update(fs.readFileSync(source)).digest('hex').toUpperCase();
const start='async function recordUnstableReadyAssistantObservation(state, first) {';
const a=text.indexOf(start),b=text.indexOf('\n}\n',a+start.length);
assert(a>=0&&b>a,'exact source function missing');
const exact=text.slice(a,b+3);
const sharedStart='async function exactReadyPostwriteOwner(next, stillOwned) {';
const sharedAt=text.indexOf(sharedStart);
const sharedEnd=sharedAt<0?-1:text.indexOf('\n}\n\nasync function recordBusyReadyObservation',sharedAt);
const shared=sharedAt<0?'':text.slice(sharedAt,sharedEnd+3);
const tests=[];
async function test(name,expected,opts={}){
 let now=1200000,persistCount=0,tabReads=0,inspectReads=0,localReads=0,sessionReads=0;
 const target='https://chatgpt.com/c/old';
 const state={status:'RUNNING',phase:'READY',runEpoch:'owner-epoch',
  tabId:42,targetUrl:target,readyWaitStartedAt:1,
  queue:['untouched one','untouched two'],sendAttempt:0,
  currentMessage:null,submittedUserTurnCommitted:false};
 const view={href:target,busy:false,composerExists:true,composerText:'',
  latestAssistantHasContent:true,errorText:null,conversationLengthLimit:false,
  userCount:1,latestUserText:'human turn text',latestUserTurnKey:'turn-A'};
 const originalJSON=JSON.stringify(state);
 const control={automationState:structuredClone(state),automationRunEpoch:state.runEpoch,
  automationUserStop:false,skipeonStopPriorityIntentV1:null};
 const emergency={skipeonStopRecoveryFenceV1:null};
 if(opts.noPriority)delete control.skipeonStopPriorityIntentV1;
 if(opts.noSessionTombstone)delete emergency.skipeonStopRecoveryFenceV1;
 const ctx={Object,Array,Boolean,Number,JSON,Date:{now:()=>now},
  PRE_SUBMISSION_IDLE_STALL_MS:30000,
  AUTOMATION_STATE_KEY:'automationState',AUTOMATION_EPOCH_KEY:'automationRunEpoch',
  AUTOMATION_STOP_KEY:'automationUserStop',
  readyBusyTurnFingerprint:()=> 'exact-user-turn-digest',
  rolloverSafeReady:()=>true,readyObservationOwner:()=>()=>true,
  normalizeChatTargetUrl:x=>x||'',normalizeText:x=>String(x||'').trim(),
  stableChatTabRoute:()=>true,
  readAutomationTabWithDeadline:async id=>{tabReads++;return {id,url:target};},
  inspectConversation:async()=>{inspectReads++;return structuredClone(view);},
  sleep:async()=>{},
  persistState:async next=>{
    persistCount++;
    control.automationState=structuredClone(next);
    if(opts.afterPersist)opts.afterPersist(control,emergency);
    return opts.persistReject?false:true;
  },
  durableStateFingerprint:(x,running)=>JSON.stringify([Boolean(running),x]),
  sameDurableSerializedOwners:(a,b)=>a===b,
  chrome:{storage:{
   local:{get:async keys=>{
    localReads++;
    const copy=Object.fromEntries(keys.filter(k=>Object.hasOwn(control,k))
      .map(k=>[k,structuredClone(control[k])]));
    if(opts.afterLocalRead)opts.afterLocalRead(control,emergency,localReads);
    return copy;
   }},
   session:{get:async key=>{
    sessionReads++;
    const copy=Object.fromEntries([key].filter(k=>Object.hasOwn(emergency,k))
      .map(k=>[k,structuredClone(emergency[k])]));
    if(opts.afterSessionRead)opts.afterSessionRead(control,emergency,sessionReads);
    return copy;
   }}
  }}
 };
 if(opts.noSessionAPI)delete ctx.chrome.storage.session;
 let actual,err;
 try{
  vm.runInNewContext(shared+';'+exact+';globalThis.fn=recordUnstableReadyAssistantObservation;',ctx);
  actual=await ctx.fn(state,view);
  assert.equal(actual,expected?true:null,name+' rejection must abort READY caller');
  assert.equal(persistCount,1,name+' attempted one legal post-observation write');
  if(!expected)assert.equal(JSON.stringify(state),originalJSON,name+' no in-memory adoption');
  if(expected)assert.equal(state.lastPreSubmissionOutcome.kind,'PRE_SUBMISSION_UNSTABLE_ASSISTANT');
  tests.push({name,passed:true,actual,localReads,sessionReads,tabReads,inspectReads});
 }catch(e){tests.push({name,passed:false,error:String(e).slice(0,260),actual,localReads,sessionReads});}
}
(async()=>{
 await test('eligible same exact user turn can refresh observation',true);
 await test('stop published during persist prevents READY in-memory adoption',false,
  {afterPersist:c=>{c.automationUserStop=true}});
 await test('priority stop published during persist prevents adoption',false,
  {afterPersist:c=>{c.skipeonStopPriorityIntentV1={nonce:'other-stop'}}});
 await test('emergency session stop published during persist prevents adoption',false,
  {afterPersist:(c,e)=>{e.skipeonStopRecoveryFenceV1={nonce:'session-stop'}}});
 await test('new run epoch published during persist prevents adoption',false,
  {afterPersist:c=>{c.automationRunEpoch='new-run';}});
 await test('replacement durable queue tail during persist prevents adoption',false,
  {afterPersist:c=>{c.automationState.queue[1]='replaced';}});
 await test('missing priority stop tombstone is never accepted',false,{noPriority:true});
 await test('missing emergency stop tombstone is never accepted',false,{noSessionTombstone:true});
 await test('missing session storage API is fail-closed',false,{noSessionAPI:true});
 await test('late priority stop after first owner read refuses adoption',false,
  {afterLocalRead:(c,e,n)=>{if(n===1)c.skipeonStopPriorityIntentV1={nonce:'raced'}}});
 await test('late emergency stop after first session read refuses adoption',false,
  {afterSessionRead:(c,e,n)=>{if(n===1)e.skipeonStopRecoveryFenceV1={nonce:'raced'}}});
 const passing=tests.filter(x=>x.passed).length,failing=tests.length-passing;
 for(const x of tests)console.log(x.passed?'PASS':'FAIL',x.name,x.error||'');
 const rec={schema:'QA1483-source-exact-unstable-READY-observer-postwrite-Stop-owner-11-cases-v1',
  sourceSHA256:sha,passing,failing,cases:tests,newAuthenticatedSends:0,release:'BLOCKED'};
 fs.writeFileSync(out,JSON.stringify(rec,null,2)+'\n');
 console.log('TOTAL',passing,failing);
 if(failing)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=2});
