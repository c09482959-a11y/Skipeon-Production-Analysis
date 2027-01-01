'use strict';
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const source=fs.readFileSync(process.argv[2],'utf8');
const sourceSHA256=crypto.createHash('sha256').update(source).digest('hex').toUpperCase();
const extract=(marker)=>{
 const from=source.indexOf(marker),end=source.indexOf('\n}',from);
 assert(from>=0&&end>from,'EXTRACT '+marker);
 return source.slice(from,end+2);
};
const units=[
 extract('function durableStateFingerprint('),
 extract('function sameDurableSerializedOwners('),
 extract('async function persistState(')
].join('\n');
const epoch='epoch-A';
const base=()=>({
 status:'RUNNING',phase:'READY',runEpoch:epoch,tabId:125200022,
 targetUrl:'https://chatgpt.com/',queue:['DO NOT TRANSMIT THIS PROBE'],
 sendAttempt:0,updatedAt:100
});
const intent=()=>({runEpoch:epoch,originalTabId:125200022,
 targetUrl:'https://chatgpt.com/',preparedAt:1000,
 receiptNonce:'11111111-1111-4111-8111-111111111111'});
const clone=structuredClone;
const scenarios=[
 {name:'exact unbound first reservation accepted',good:true},
 {name:'no explicit reservation authority fails closed',omitAdmission:true},
 {name:'incorrect predecessor fingerprint rejects',wrongFingerprint:true},
 {name:'wrong reservation schema rejects',wrongSchema:true},
 {name:'concurrent queue-tail mutation rejects',canonicalChange:s=>{s.queue.push('new tail')}},
 {name:'concurrent epoch rotation rejects',canonicalChange:s=>{s.runEpoch='successor'}},
 {name:'concurrent Stop rejects',stop:true},
 {name:'owner already attempted Send rejects',canonicalChange:s=>{s.sendAttempt=1}},
 {name:'candidate mutated queue rejects',candidateChange:s=>{s.queue.push('uncommitted tail')}},
 {name:'candidate altered tabId rejects',candidateChange:s=>{s.tabId=991991}},
 {name:'candidate different URL rejects',candidateChange:s=>{s.targetUrl='https://chatgpt.com/c/foreign'}},
 {name:'not virgin already-sent predecessor rejects',initialChange:s=>{s.sendAttempt=1}},
 {name:'not virgin named conversation rejects',initialChange:s=>{s.targetUrl='https://chatgpt.com/c/old'}},
 {name:'untrusted nonce rejects',intentChange:i=>{i.receiptNonce='predictable'}},
 {name:'existing pending physical reservation permits unchanged heartbeat',initialChange:s=>{s.tabRecreationPending=intent()},allowNoop:true},
 {name:'no new pending reservation is a harmless unchanged heartbeat',omitPending:true,allowNoop:true},
 {name:'stale existing tab receipt cannot be replaced',initialChange:s=>{s.tabRecreationPending=intent()},candidateChange:s=>{s.tabRecreationPending.receiptNonce='11111111-1111-4111-8111-111111111112'}},
 {name:'not-running owner rejects',initialChange:s=>{s.status='STOPPED'}},
 {name:'update draining admission denies reservation',updatePhase:'DRAINING'},
 {name:'no external canonical writer fingerprint override',candidateChange:s=>{s.recoveryReason='new fake owner'}},
 {name:'future unknown source field removed rejects',initialChange:s=>{s.futureImmutableSourceEvidence={novel:true}},candidateChange:s=>{delete s.futureImmutableSourceEvidence}}
];
async function runScenario(spec){
 const sourceOwner=base();spec.initialChange?.(sourceOwner);
 const saved=clone(sourceOwner);
 const candidate={...clone(sourceOwner),...(spec.omitPending?{}:{tabRecreationPending:intent()})};
 spec.intentChange?.(candidate.tabRecreationPending);
 spec.candidateChange?.(candidate);
 const canon={automationState:clone(saved),automationRunEpoch:epoch,automationUserStop:Boolean(spec.stop),
  isRunning:true,skipeonUpdateAdmissionFenceV1:null};
 spec.canonicalChange?.(canon.automationState);
 let writes=0,removed=0;
 const ctx={
  console,Date,
  AUTOMATION_STATE_KEY:'automationState',
  AUTOMATION_EPOCH_KEY:'automationRunEpoch',
  AUTOMATION_STOP_KEY:'automationUserStop',
  lastStateFingerprint:null,lastStateWrittenAt:0,lastPersistenceGate:'',
  redundantMessageCacheRemoved:true,
  TRANSIENT_STATE_WRITE_INTERVAL_MS:1000,
  updateFencePhase:()=>spec.updatePhase??'ACTIVE',
  serializedStorageMutation:async work=>work(),
  chrome:{storage:{local:{
   get:async()=>clone(canon),
   set:async patch=>{writes++;Object.assign(canon,clone(patch))},
   remove:async()=>{removed++}
  }}}
 };
 vm.createContext(ctx);
 vm.runInContext(units,ctx);
 const admission=spec.omitAdmission?null:{
  schema:spec.wrongSchema?'FAKE':'SKIPEON_FIRST_VIRGIN_TAB_RESERVATION_V1',
  expectedOwnerFingerprint:spec.wrongFingerprint?'forged':ctx.durableStateFingerprint(sourceOwner,true)
 };
 const accepted=await ctx.persistState(candidate,true,false,admission);
 const durable=canon.automationState;
 const valid=spec.good
  ? accepted===true && writes===1 && durable.tabRecreationPending?.receiptNonce===intent().receiptNonce &&
    durable.status==='RUNNING' && candidate.status==='RUNNING'
  : spec.allowNoop ? accepted===true && writes===1 && JSON.stringify({...durable,updatedAt:saved.updatedAt})===JSON.stringify(saved)
    : accepted===false && writes===0 && JSON.stringify(durable)===JSON.stringify(spec.canonicalChange?canon.automationState:saved);
 // For a preexisting reservation the canonical source should remain bit-for-bit unchanged.
 const protectedState=JSON.stringify(durable)===JSON.stringify(canon.automationState);
 return {name:spec.name,passed:valid,accepted,writes,removed,gate:ctx.lastPersistenceGate,
  candidateStatus:candidate.status,canonicalStatus:durable.status,hasPending:!!durable.tabRecreationPending,
  protectedState};
}
(async()=>{
 const rows=[];
 for(const s of scenarios)rows.push(await runScenario(s));
 const result={schema:'skipeon-restart-exact-predecessor-one-time-tab-reservation-real-persist-source-oracle-v1',
  sourceSHA256,scope:'actual persistState,durableStateFingerprint,sameDurableSerializedOwners; simulated Chrome storage lock; no Chrome Create',
  total:rows.length,passed:rows.filter(x=>x.passed).length,rows,releaseAuthority:false};
 console.log(JSON.stringify(result,null,2));
 if(result.passed!==result.total)process.exitCode=3;
})().catch(e=>{console.error(e.stack);process.exitCode=2});