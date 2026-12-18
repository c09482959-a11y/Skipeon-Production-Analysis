'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto');
const source=process.argv[2],out=process.argv[3];
const text=fs.readFileSync(source,'utf8');
const sourceSHA256=crypto.createHash('sha256').update(fs.readFileSync(source)).digest('hex').toUpperCase();
const start='    const publishObservation = async (updates) => {';
const a=text.indexOf(start),b=text.indexOf('\n    };\n\n    while (state.status',a);
assert(a>=0&&b>a,'source exact observation publisher unavailable');
const body=text.slice(a,b+7);
const helperStart='async function exactReadyPostwriteOwner(next, stillOwned) {';
const h=text.indexOf(helperStart),end=text.indexOf('\n}\n\nasync function recordBusyReadyObservation',h);
assert(h>=0&&end>h,'source exact owner validator missing');
const helper=text.slice(h,end+3);
const cases=[];
async function run(name,expected,opts={}){
 const state={status:'RUNNING',phase:'READY',runEpoch:'r',tabId:7,
  targetUrl:'https://chatgpt.com/c/owner',queue:['queued-one','queued-tail'],
  currentMessage:null,sendAttempt:0,recoveryReason:'old'};
 const original=JSON.stringify(state);
 const local={automationState:structuredClone(state),automationRunEpoch:'r',
  automationUserStop:false,skipeonStopPriorityIntentV1:null};
 const session={skipeonStopRecoveryFenceV1:null};
 if(opts.noPriority)delete local.skipeonStopPriorityIntentV1;
 if(opts.noSessionTombstone)delete session.skipeonStopRecoveryFenceV1;
 let localReads=0,sessionReads=0,persisted=0;
 const ctx={Object,Array,Boolean,Number,JSON,Date,
  state,stillReadyOwner:()=>true,
  AUTOMATION_STATE_KEY:'automationState',AUTOMATION_EPOCH_KEY:'automationRunEpoch',
  AUTOMATION_STOP_KEY:'automationUserStop',
  durableStateFingerprint:(x,running)=>JSON.stringify([!!running,x]),
  sameDurableSerializedOwners:(a,b)=>a===b,
  persistState:async next=>{
   persisted++;
   local.automationState=structuredClone(next);
   if(opts.afterPersist)opts.afterPersist(local,session);
   return true;
  },
  chrome:{storage:{
    local:{get:async keys=>{
     localReads++;
     const copy=Object.fromEntries(keys.filter(k=>Object.hasOwn(local,k))
       .map(k=>[k,structuredClone(local[k])]));
     if(opts.afterLocalRead)opts.afterLocalRead(local,session,localReads);
     return copy;
    }},
    session:{get:async key=>{
     sessionReads++;
     const copy=Object.fromEntries([key].filter(k=>Object.hasOwn(session,k))
       .map(k=>[k,structuredClone(session[k])]));
     if(opts.afterSessionRead)opts.afterSessionRead(local,session,sessionReads);
     return copy;
    }}
  }}
 };
 if(opts.noSessionAPI)delete ctx.chrome.storage.session;
 try{
  vm.runInNewContext(helper+';'+body+';globalThis.publish=publishObservation;',ctx);
  const actual=await ctx.publish({recoveryReason:'new-observation',lastPreSubmissionOutcome:{kind:'PRE_SEND_OBSERVATION_PENDING'}});
  assert.equal(actual,expected,name+' must fail closed');
  assert.equal(persisted,1,name+' writes once in existing durable writer');
  if(expected){
   assert.equal(state.recoveryReason,'new-observation');
  }else{
   assert.equal(JSON.stringify(state),original,name+' never adopts stale in-memory owner');
  }
  cases.push({name,passed:true,localReads,sessionReads,persisted,actual});
 }catch(error){cases.push({name,passed:false,error:String(error).slice(0,300),localReads,sessionReads,persisted});}
}
(async()=>{
 await run('ordinary unchanged owner may publish a READY observation',true);
 await run('Manual Stop during READY observation persistence refuses stale adoption',false,{
  afterPersist:l=>{l.automationUserStop=true}});
 await run('priority Stop during READY observation persistence refuses stale adoption',false,{
  afterPersist:l=>{l.skipeonStopPriorityIntentV1={nonce:'stop'}}});
 await run('emergency session Stop during READY observation persistence refuses stale adoption',false,{
  afterPersist:(l,s)=>{s.skipeonStopRecoveryFenceV1={nonce:'stop'}}});
 await run('successor run epoch during persistence refuses stale adoption',false,{
  afterPersist:l=>{l.automationRunEpoch='r-next'}});
 await run('changed canonical tail during persistence refuses stale adoption',false,{
  afterPersist:l=>{l.automationState.queue[1]='different'}});
 await run('missing priority tombstone fails closed',false,{noPriority:true});
 await run('missing emergency tombstone fails closed',false,{noSessionTombstone:true});
 await run('session storage unavailable fails closed',false,{noSessionAPI:true});
 await run('priority Stop after first local check blocks publication',false,{
  afterLocalRead:(l,s,n)=>{if(n===1)l.skipeonStopPriorityIntentV1={nonce:'late'}}});
 await run('emergency Stop after first session check blocks publication',false,{
  afterSessionRead:(l,s,n)=>{if(n===1)s.skipeonStopRecoveryFenceV1={nonce:'late'}}});
 const passing=cases.filter(c=>c.passed).length,failing=cases.length-passing;
 const result={schema:'QA1485-exact-source-ready-observation-publisher-postwrite-owner-11-cases-v1',
  sourceSHA256,passing,failing,cases,newAuthenticatedSends:0,release:'BLOCKED'};
 fs.writeFileSync(out,JSON.stringify(result,null,2)+'\n');
 for(const c of cases)console.log(c.passed?'PASS':'FAIL',c.name,c.error||'');
 console.log('TOTAL',passing,failing);
 if(failing)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=2});
