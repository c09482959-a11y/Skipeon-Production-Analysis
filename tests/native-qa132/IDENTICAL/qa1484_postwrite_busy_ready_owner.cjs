'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),
 crypto=require('node:crypto');
const source=process.argv[2],out=process.argv[3];
const s=fs.readFileSync(source,'utf8');
const sourceSHA256=crypto.createHash('sha256').update(fs.readFileSync(source)).digest('hex').toUpperCase();
function between(a,b){
 const start=s.indexOf(a);assert(start>=0,a+' not found');
 const end=s.indexOf(b,start+a.length);assert(end>start,b+' not found');
 return s.slice(start,end);
}
const fn=between('async function recordBusyReadyObservation(state, snapshot) {',
 '\n}\n\n// A visually finished response')+'\n}';
const helper=between('async function exactReadyPostwriteOwner(next, stillOwned) {',
 '\n}\n\nasync function recordBusyReadyObservation')+'\n}';
const tests=[];
async function run(name,expected,opts={}){
 const target='https://chatgpt.com/c/a',clock=400000;
 const state={status:'RUNNING',phase:'READY',runEpoch:'epoch-A',tabId:31,
  targetUrl:target,queue:['next prompt','untouched tail'],
  readyBusyStableSince:1000,readyBusyFingerprint:'fingerprint-constant',
  readyBusyTurnFingerprint:'turn-fingerprint',sendAttempt:0};
 const snapshot={href:target,busy:true,composerExists:true,composerText:'',
  latestAssistantSignature:'constant',userCount:1,latestUserTurnKey:'turn-A'};
 const initial=JSON.stringify(state);
 const control={automationState:structuredClone(state),automationRunEpoch:'epoch-A',
  automationUserStop:false,skipeonStopPriorityIntentV1:null};
 const emergency={skipeonStopRecoveryFenceV1:null};
 if(opts.noPriority)delete control.skipeonStopPriorityIntentV1;
 if(opts.noSessionTombstone)delete emergency.skipeonStopRecoveryFenceV1;
 let persistence=0,localReads=0,sessionReads=0,inspectCount=0;
 const context={
  Object,Array,Boolean,Number,Math,JSON,Date:{now:()=>clock},
  READY_BUSY_UNCHANGED_ROLLOVER_MS:180000,
  AUTOMATION_STATE_KEY:'automationState',
  AUTOMATION_EPOCH_KEY:'automationRunEpoch',
  AUTOMATION_STOP_KEY:'automationUserStop',
  normalizeChatTargetUrl:x=>x||'',normalizeText:x=>String(x||'').trim(),
  rolloverSafeReady:()=>true,readyObservationOwner:()=>()=>true,
  readyBusyFingerprint:()=> 'fingerprint-constant',
  readyBusyTurnFingerprint:x=>Array.isArray(x)?'a'.repeat(64):'turn-fingerprint',
  readAutomationTabWithDeadline:async id=>({id,url:target}),
  stableChatTabRoute:()=>true,
  sleep:async()=>{},inspectConversation:async()=>{inspectCount++;return structuredClone(snapshot);},
  persistState:async next=>{
   persistence++;
   control.automationState=structuredClone(next);
   if(opts.afterPersist)opts.afterPersist(control,emergency);
   return true;
  },
  durableStateFingerprint:(x,running)=>JSON.stringify([!!running,x]),
  sameDurableSerializedOwners:(a,b)=>a===b,
  chrome:{storage:{
   local:{get:async keys=>{
    localReads++;
    const result=Object.fromEntries(keys.filter(k=>Object.hasOwn(control,k))
      .map(k=>[k,structuredClone(control[k])]));
    if(opts.afterLocalRead)opts.afterLocalRead(control,emergency,localReads);
    return result;
   }},
   session:{get:async key=>{
    sessionReads++;
    const result=Object.fromEntries([key].filter(k=>Object.hasOwn(emergency,k))
      .map(k=>[k,structuredClone(emergency[k])]));
    if(opts.afterSessionRead)opts.afterSessionRead(control,emergency,sessionReads);
    return result;
   }}
  }}
 };
 if(opts.noSessionAPI)delete context.chrome.storage.session;
 try{
  vm.runInNewContext(helper+';'+fn+';globalThis.runBusy=recordBusyReadyObservation;',context);
  const actual=await context.runBusy(state,snapshot);
  assert.equal(actual,expected?true:null,name+' revoked owner must abort READY caller');
  assert.equal(persistence,1,name+' one existing durable writer');
  assert.equal(inspectCount,1,name+' two actual DOM observations');
  if(!expected)assert.equal(JSON.stringify(state),initial,name+' no stale in-memory adoption');
  if(expected)assert.equal(state.conversationRollover.reason,'PRE_SEND_UNCHANGED_GENERATION');
  tests.push({name,passed:true,actual,persistence,localReads,sessionReads,inspectCount});
 }catch(error){tests.push({name,passed:false,error:String(error).slice(0,370),
   persistence,localReads,sessionReads,inspectCount});}
}
(async()=>{
 await run('canonical unchanged READY busy owner stages exactly one intent',true);
 await run('Manual Stop written during busy READY persist prevents in-memory handoff',false,{
  afterPersist:c=>{c.automationUserStop=true}});
 await run('priority Stop written during busy READY persist prevents handoff',false,{
  afterPersist:c=>{c.skipeonStopPriorityIntentV1={nonce:'independent'}}});
 await run('session emergency Stop written during busy READY persist prevents handoff',false,{
  afterPersist:(c,e)=>{e.skipeonStopRecoveryFenceV1={nonce:'separate'}}});
 await run('successor epoch written during persist refuses stale busy READY handoff',false,{
  afterPersist:c=>{c.automationRunEpoch='new-epoch'}});
 await run('canonical queued tail changed during persist prevents handoff',false,{
  afterPersist:c=>{c.automationState.queue[1]='new tail'}});
 await run('missing Stop-priority tombstone fails closed before handoff',false,{noPriority:true});
 await run('missing session Stop tombstone fails closed before handoff',false,{noSessionTombstone:true});
 await run('unavailable session API fails closed before handoff',false,{noSessionAPI:true});
 await run('late priority Stop after first local owner read prevents handoff',false,{
  afterLocalRead:(c,e,n)=>{if(n===1)c.skipeonStopPriorityIntentV1={nonce:'late'}}});
 await run('late emergency Stop after first session read prevents handoff',false,{
  afterSessionRead:(c,e,n)=>{if(n===1)e.skipeonStopRecoveryFenceV1={nonce:'late'}}});
 const passing=tests.filter(x=>x.passed).length,failing=tests.length-passing;
 const rec={schema:'QA1484-native-exact-source-busy-READY-postwrite-Stop-owner-11-cases-v1',
  sourceSHA256,passing,failing,cases:tests,
  newAuthenticatedSends:0,release:'BLOCKED'};
 for(const x of tests)console.log(x.passed?'PASS':'FAIL',x.name,x.error||'');
 fs.writeFileSync(out,JSON.stringify(rec,null,2)+'\n');
 console.log('TOTAL',passing,failing);
 if(failing)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=2});
