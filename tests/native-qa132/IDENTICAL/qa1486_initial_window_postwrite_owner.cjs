'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto');
const source=process.argv[2],out=process.argv[3];
const text=fs.readFileSync(source,'utf8');
const sourceSHA256=crypto.createHash('sha256').update(fs.readFileSync(source)).digest('hex').toUpperCase();
function sliceBetween(first,second){
 const a=text.indexOf(first),b=text.indexOf(second,a+first.length);
 assert(a>=0&&b>a,'exact source markers not found '+first);
 return text.slice(a,b);
}
const initializer=sliceBetween('    if (!state.readyWaitStartedAt) {','    let stableSince =');
const helper=sliceBetween('async function exactReadyPostwriteOwner(next, stillOwned) {','\n}\n\nasync function recordBusyReadyObservation')+'\n}';
const cases=[];
async function test(name,expected,options={}){
 const state={status:'RUNNING',phase:'READY',runEpoch:'epoch-17',
 tabId:77,targetUrl:'https://chatgpt.com/c/qa',
 queue:['next request','preserved tail'],sendAttempt:0};
 const before=JSON.stringify(state);
 const local={automationState:structuredClone(state),automationRunEpoch:'epoch-17',
 automationUserStop:false,skipeonStopPriorityIntentV1:null};
 const session={skipeonStopRecoveryFenceV1:null};
 if(options.priorityMissing)delete local.skipeonStopPriorityIntentV1;
 if(options.sessionMissing)delete session.skipeonStopRecoveryFenceV1;
 let persistence=0,localReads=0,sessionReads=0;
 const ctx={state,observationStartedAt:157793,stillReadyOwner:()=>true,
 Object,Array,Boolean,Number,JSON,
 AUTOMATION_STATE_KEY:'automationState',
 AUTOMATION_EPOCH_KEY:'automationRunEpoch',
 AUTOMATION_STOP_KEY:'automationUserStop',
 durableStateFingerprint:(s,r)=>JSON.stringify([Boolean(r),s]),
 sameDurableSerializedOwners:(a,b)=>a===b,
 persistState:async next=>{
   persistence++;
   local.automationState=structuredClone(next);
   if(options.afterPersist)options.afterPersist(local,session);
   return true;
 },
 chrome:{storage:{
  local:{get:async keys=>{
   localReads++;
   const copy=Object.fromEntries(keys.filter(k=>Object.hasOwn(local,k))
       .map(k=>[k,structuredClone(local[k])]));
   if(options.afterLocalRead)options.afterLocalRead(local,session,localReads);
   return copy;
  }},
  session:{get:async key=>{
   sessionReads++;
   const copy=Object.fromEntries([key].filter(k=>Object.hasOwn(session,k))
       .map(k=>[k,structuredClone(session[k])]));
   if(options.afterSessionRead)options.afterSessionRead(local,session,sessionReads);
   return copy;
  }}
 }}};
 if(options.noSessionStorage)delete ctx.chrome.storage.session;
 try{
  vm.runInNewContext(helper+';\nasync function qa1486Init(){'+initializer+'return true;}\nglobalThis.init=qa1486Init;',ctx);
  const actual=await ctx.init();
  assert.equal(actual,expected,name+' must abort on revoked durable owner');
  assert.equal(persistence,1,name+' single existing persistence operation');
  if(expected){
    assert.equal(state.readyWaitStartedAt,157793);
  }else assert.equal(JSON.stringify(state),before,name+' must not publish revoked initial state');
  cases.push({name,passed:true,actual,persistence,localReads,sessionReads});
 }catch(error){cases.push({name,passed:false,error:String(error).slice(0,360),
    persistence,localReads,sessionReads});}
}
(async()=>{
 await test('unchanged canonical READY initialization may set initial clock',true);
 await test('independent Manual Stop written during initial READY persistence aborts',null,{
  afterPersist:l=>{l.automationUserStop=true}});
 await test('independent priority Stop written during initial READY persistence aborts',null,{
  afterPersist:l=>{l.skipeonStopPriorityIntentV1={nonce:'p'}}});
 await test('session emergency Stop written during initial READY persistence aborts',null,{
  afterPersist:(l,s)=>{s.skipeonStopRecoveryFenceV1={nonce:'s'}}});
 await test('new run epoch written during initial READY persistence aborts',null,{
  afterPersist:l=>{l.automationRunEpoch='epoch-next'}});
 await test('replaced canonical queued tail written during initial READY persistence aborts',null,{
  afterPersist:l=>{l.automationState.queue[1]='replacement'}});
 await test('missing durable priority tombstone fails closed',null,{priorityMissing:true});
 await test('missing session Stop tombstone fails closed',null,{sessionMissing:true});
 await test('unavailable emergency Stop storage fails closed',null,{noSessionStorage:true});
 await test('late priority Stop after initial local read fails closed',null,{
  afterLocalRead:(l,s,count)=>{if(count===1)l.skipeonStopPriorityIntentV1={nonce:'p2'}}});
 await test('late emergency Stop after first session read fails closed',null,{
  afterSessionRead:(l,s,count)=>{if(count===1)s.skipeonStopRecoveryFenceV1={nonce:'s2'}}});
 const passing=cases.filter(x=>x.passed).length,failing=cases.length-passing;
 const result={schema:'QA1486-READY-initial-window-postwrite-Stop-owner-exact-source-11-cases-v1',
   sourceSHA256,passing,failing,cases,originalServiceWorkerModified:false,
   newAuthenticatedSends:0,release:'BLOCKED'};
 fs.writeFileSync(out,JSON.stringify(result,null,2)+'\n');
 for(const x of cases)console.log(x.passed?'PASS':'FAIL',x.name,x.error||'');
 console.log('TOTAL',passing,failing);
 if(failing)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=2});
