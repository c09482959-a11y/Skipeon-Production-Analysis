'use strict';
const vm=require('node:vm'),fs=require('node:fs'),
 assert=require('node:assert/strict'),crypto=require('node:crypto');
const sourceBytes=fs.readFileSync(process.env.QA1692_CURRENT_SOURCE);
assert.equal(crypto.createHash('sha256').update(sourceBytes).digest('hex').toUpperCase(),
 'E301F48F3B5CCCCE6AD618818182767887DA0FE7551DA9FD946A5C9A73AABE28');
const source=sourceBytes.toString('utf8');
const ordinal=process.env.SKI_QUEUE_CASE_ORDINAL===undefined
 ? null : Number(process.env.SKI_QUEUE_CASE_ORDINAL);
const names=new Map([
 [183,'Deferred unanswered prior user turn qualifies for unattended next prompt only after stable idle'],
 [186,'READY observes a direct timeout predecessor and automatically admits distinct next prompt after stable idle'],
 [187,'READY recognizes an unchanged pre-Send delivery banner on a directly timed-out predecessor']
]);
if(ordinal!==null)assert.ok(names.has(ordinal),'Only three identified frozen original G16 deferred-idle READY cases may be supplied source-bound storage');
const compareStart=source.indexOf('function sameDurableSerializedOwners(');
const compareEnd=source.indexOf('// Normalize developer-visible failures',compareStart);
assert.ok(compareStart>=0&&compareEnd>compareStart);
const canonicalComparator=source.slice(compareStart,compareEnd);
const orig=vm.runInContext;
let bound=0,observed=0;
vm.runInContext=function sourceBoundREADYowner(...args){
 const [code,ctx]=args;
 const output=orig.apply(vm,args);
 const stack=String(new Error().stack||'').replaceAll(String.fromCharCode(92),'/');
 const knownLines={
  ORIGINAL:{6396:183,6517:186,6556:187},
  ADAPTED:{6383:183,6504:186,6543:187}
 };
 const matches=[...stack.matchAll(/\/(ORIGINAL|ADAPTED)\/queue_regression_tests\.js:(\d+):/g)]
   .map(m=>knownLines[m[1]][Number(m[2])]).filter(Number.isInteger);
 const effectiveOrdinal=ordinal!==null?ordinal:(matches.length===1?matches[0]:null);
 if(effectiveOrdinal===null)return output;
 if(typeof code!=='string' ||
   !(code.startsWith('const UNCONFIRMED_PREDECESSOR_SETTLE_MS')||
     code.startsWith('async function waitForSafeSubmissionWindow('))||
   typeof ctx.waitForSafeSubmissionWindow!=='function')return output;
 assert.equal(ctx.chrome,undefined,'Only absent Chrome VM fixture may be supplemented');
 orig(canonicalComparator,ctx);
 const real=ctx.waitForSafeSubmissionWindow;
 ctx.waitForSafeSubmissionWindow=async function(state,...options){
  observed++;
  assert.equal(state.status,'RUNNING');
  assert.equal(state.phase,'READY');
  assert.equal(state.runEpoch,'owner');
  assert.ok(Array.isArray(state.queue)&&state.queue.length===1);
  assert.equal(state.tabId,33);
  assert.equal(state.targetUrl,'https://chatgpt.com/c/locked');
  let stored=JSON.parse(JSON.stringify(state));
  let localReads=0,sessionReads=0,commits=0;
  const realPersist=ctx.persistState;
  ctx.persistState=async(next,...r)=>{
   const result=await realPersist(next,...r);
   if(result===true){commits++;stored=JSON.parse(JSON.stringify(next));}
   return result;
  };
  const fault=process.env.QA1692_FAULT||'NONE';
  assert.ok(['NONE','MANUAL_STOP','PRIORITY_STOP','SUCCESSOR_EPOCH','CHANGED_QUEUE_HEAD','SESSION_STOP'].includes(fault));
  ctx.chrome={storage:{
   local:{get:async()=>{
    localReads++;
    const canonical=JSON.parse(JSON.stringify(stored));
    const snapshot={automationState:canonical,automationRunEpoch:'owner',
      automationUserStop:false,skipeonStopPriorityIntentV1:null,isRunning:true};
    if(fault==='MANUAL_STOP')snapshot.automationUserStop=true;
    if(fault==='PRIORITY_STOP')snapshot.skipeonStopPriorityIntentV1={stop:true};
    if(fault==='SUCCESSOR_EPOCH')snapshot.automationRunEpoch='other-owner';
    if(fault==='CHANGED_QUEUE_HEAD')canonical.queue[0]='foreign successor';
    return snapshot;
   }},
   session:{get:async()=>{
    sessionReads++;
    return {skipeonStopRecoveryFenceV1:fault==='SESSION_STOP'?{stop:true}:null};
   }}
  }};
  const result=await real.call(ctx,state,...options);
  if(fault==='NONE'){
   assert.ok(commits>=3&&localReads>=9&&sessionReads>=9,'Three actual source postwrites with full durable local and independent session readback');
   assert.equal(result?.kind,'DEFERRED_IDLE');
   assert.equal(state.lastPreSubmissionOutcome?.kind,'DEFERRED_PREDECESSOR_IDLE');
  } else {
   assert.equal(result,null,'Revoked durable owner must never advance READY after a timeout');
   assert.ok(commits>=1&&localReads>=1);
  }
  console.log('QA1692_READY_DEFERRED_IDLE_EXACT_OWNER '+JSON.stringify({
   ordinal:effectiveOrdinal,fault,kind:result?.kind||null,localReads,sessionReads,commits,
   noReplay:true,revokedDenied:fault!=='NONE'
  }));
  return result;
 };
 bound++;
 return output;
};
process.on('exit',()=>{
 const expected=ordinal===null?3:1;
 assert.equal(bound,expected,'Only the three exact original G16 READY callbacks, or one selected original case, may receive current source physical storage');
 assert.equal(observed,expected,'Original source READY callbacks must execute exactly the permitted count');
});
