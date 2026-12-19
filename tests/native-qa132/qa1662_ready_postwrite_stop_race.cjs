'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const root = path.resolve(__dirname,'../..');
const source = fs.readFileSync(path.join(root,'application/background.js'),'utf8');
const hash = x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
const parentSHA = 'C1C4DDB9883220F4EA525809A05DE7AE3E3950E1C6973E3191D8405531725BE9';
const expected=process.env.QA1662_EXPECTED_SHA || parentSHA;
assert.equal(hash(source),expected,'Unexpected source subject');
const snippet=(start,end)=>{
 const a=source.indexOf(start),b=source.indexOf(end,a+start.length);
 assert.ok(a>=0&&b>a,'Source-extraction marker missing '+start);
 return source.slice(a,b);
};
// These three functions are taken unmodified from the executable service-worker file.
const ownerHelpers=snippet('function durableStateFingerprint(', '// Normalize developer-visible failures');
const readyOwner=snippet('async function exactReadyPostwriteOwner(', 'async function recordBusyReadyObservation(');
assert.ok(ownerHelpers.includes('function sameDurableSerializedOwners('));
assert.ok(readyOwner.includes('skipeonStopPriorityIntentV1'));
const next=Object.freeze({
 status:'RUNNING',phase:'READY',runEpoch:'e1661',
 tabId:41,queue:['prompt one','prompt two'],
 currentMessage:'prompt one',
 sendAttempt:0, readyWaitStartedAt:100,readyStableSince:200,
 updatedAt:500, exactUnresolved:[], userCountBefore:1
});
function deepClone(x){return JSON.parse(JSON.stringify(x));}
function create(opts={}){
 let alive=true,localCalls=0,sessionCalls=0;
 const localBase={
  automationState:deepClone(next),automationRunEpoch:'e1661',
  automationUserStop:false,skipeonStopPriorityIntentV1:null,
  isRunning:true
 };
 const sessBase={skipeonStopRecoveryFenceV1:null};
 if(opts.localOverride)Object.assign(localBase,opts.localOverride);
 if(opts.deleteLocal)delete localBase[opts.deleteLocal];
 if(opts.sessionOverride)Object.assign(sessBase,opts.sessionOverride);
 if(opts.deleteSession)delete sessBase[opts.deleteSession];
 const chrome={storage:{
  local:{get:async(keys)=>{
   localCalls++;
   if(opts.localThrowAt===localCalls)throw Error('INJECTED_STORAGE_READ_FAILURE');
   if(opts.revokeAtLocal===localCalls)alive=false;
   const control=deepClone(localBase);
   if(opts.localMutationAt===localCalls)control.automationState.queue.push('UNAUTHORIZED');
   if(opts.localStopAt===localCalls)control.automationUserStop=true;
   if(opts.priorityStopAt===localCalls)control.skipeonStopPriorityIntentV1='STOP_REQUESTED';
   if(opts.epochAt===localCalls)control.automationRunEpoch='stale-run';
   if(opts.runningFalseAt===localCalls)control.isRunning=false;
   if(opts.dropSessionOnLocalAt===localCalls)sessBase.skipeonStopRecoveryFenceV1='STOP_REQUESTED';
   return control;
  }},
  session:{get:async(key)=>{
   sessionCalls++;
   if(opts.sessionThrowAt===sessionCalls)throw Error('INJECTED_SESSION_READ_FAILURE');
   if(opts.revokeAtSession===sessionCalls)alive=false;
   const record=deepClone(sessBase);
   if(opts.sessionStopAt===sessionCalls)record.skipeonStopRecoveryFenceV1='STOP_REQUESTED';
   return record;
  }}
 }};
 const ctx=vm.createContext({
  chrome,JSON,Object,Boolean,Array,
  AUTOMATION_STATE_KEY:'automationState',
  AUTOMATION_EPOCH_KEY:'automationRunEpoch',
  AUTOMATION_STOP_KEY:'automationUserStop',
  stillOwned:()=>alive
 });
 vm.runInContext(ownerHelpers+'\n'+readyOwner,ctx,{filename:'exact-qa1661-executable-fragments.js'});
 return {call:()=>ctx.exactReadyPostwriteOwner(next,()=>alive),reads:()=>({localCalls,sessionCalls})};
}
const cases=[
 ['valid unchanged dual-store READY owner',{},true],
 ['explicitly stopped local owner',{localOverride:{automationUserStop:true}},false],
 ['missing local priority stop key',{deleteLocal:'skipeonStopPriorityIntentV1'},false],
 ['pending priority Stop',{localOverride:{skipeonStopPriorityIntentV1:'STOP'}},false],
 ['stale local epoch',{localOverride:{automationRunEpoch:'older'}},false],
 ['malformed current durable queue',{localOverride:{automationState:{...next,queue:['other']}}},false],
 ['missing session Stop key',{deleteSession:'skipeonStopRecoveryFenceV1'},false],
 ['active independent session Stop',{sessionOverride:{skipeonStopRecoveryFenceV1:'STOP'}},false],
 ['first local read failure',{localThrowAt:1},false],
 ['last session read failure',{sessionThrowAt:3},false],
 ['Stop at second local read',{localStopAt:2},false],
 ['Stop at final local read',{localStopAt:3},false],
 ['session Stop at final read',{sessionStopAt:3},false],
 ['owner revoked during final session read',{revokeAtSession:3},false],
 ['unexpected extra queue item at second read',{localMutationAt:2},false],
 ['local isRunning false',{localOverride:{isRunning:false}},false],
 ['local isRunning key missing',{deleteLocal:'isRunning'},false],
 ['local isRunning revoked on final read',{runningFalseAt:3},false]
];
(async()=>{
 let passed=0,failures=[];
 for(const [name,opts,want] of cases){
  const model=create(opts);
  const actual=await model.call();
  if(actual!==want) failures.push({name,expected:want,actual,reads:model.reads()});
  else passed++;
 }
 const report={schema:'qa1661-ready-postwrite-exact-source-fault-matrix-v1',
  sourceSHA256:hash(source),cases:cases.length,passed,
  failures,mandatoryReleaseCredit:false,physicalSends:0,
  sourceOwnedFunctionsUnchanged:true,dualStoreStopPriorityRequired:true,
  sourceExtractionSHA256:hash(ownerHelpers+readyOwner)};
 console.log('QA1661_READY_OWNER_SOURCE_BOUND_MATRIX '+JSON.stringify(report));
 assert.equal(failures.length,0,'Source READY admission permits stale/disabled local owner');
})().catch(e=>{console.error(e.stack);process.exitCode=1});
