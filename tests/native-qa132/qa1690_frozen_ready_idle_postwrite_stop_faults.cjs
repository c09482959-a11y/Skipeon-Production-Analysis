'use strict';
const vm=require('node:vm'),fs=require('node:fs'),
 assert=require('node:assert/strict'),crypto=require('node:crypto');
const source=fs.readFileSync(process.env.QA1690_SOURCE);
assert.equal(crypto.createHash('sha256').update(source).digest('hex').toUpperCase(),
 'E301F48F3B5CCCCE6AD618818182767887DA0FE7551DA9FD946A5C9A73AABE28');
const exact=source.toString('utf8');
function between(a,b){
 const begin=exact.indexOf(a),end=exact.indexOf(b,begin+a.length);
 assert.ok(begin>=0&&end>begin,'Source exact dependency missing '+a);
 return exact.slice(begin,end);
}
const comparator=between('function sameDurableSerializedOwners(',
 '// Normalize developer-visible failures');
const old=vm.runInContext;
let installed=0,invoked=0;
vm.runInContext=function identityConstrainedSourceOwner(...args){
 const [code,ctx]=args;
 const result=old.apply(vm,args);
 if(typeof code!=='string' || !code.startsWith('const UNCONFIRMED_PREDECESSOR_SETTLE_MS'))return result;
 const stack=String(new Error().stack||'').replaceAll(String.fromCharCode(92),'/');
 if(!/\/(ORIGINAL|ADAPTED)\/queue_regression_tests.js:623:/.test(stack)&&
    !/\/ADAPTED\/queue_regression_tests.js:610:/.test(stack))return result;
 // Only this single untouched G16 case receives its omitted physically
 // durable Chrome owner. Exact source production postwrite guard runs.
 old(comparator,ctx);
 const observedOriginal=ctx.waitForSafeSubmissionWindow;
 assert.equal(typeof observedOriginal,'function');
 ctx.waitForSafeSubmissionWindow=async function(s){
  invoked++;
  assert.equal(s.status,'RUNNING');
  assert.equal(s.runEpoch,undefined);
  s.runEpoch='qa1690-frozen-source-epoch';
  s.phase='READY';
  s.targetUrl='https://chatgpt.com/c/a';
  let stored=JSON.parse(JSON.stringify(s));
  const fault=process.env.QA1690_FAULT||'NONE';
  const permitted=new Set(['NONE','MANUAL_STOP','PRIORITY_STOP','SUCCESSOR_EPOCH',
    'CHANGED_QUEUE_HEAD','SESSION_STOP','IS_RUNNING_REVOKED']);
  assert.ok(permitted.has(fault),'Unapproved READY owner fault');
  let writes=0,localReads=0,sessionReads=0;
  const originalPersist=ctx.persistState;
  ctx.persistState=async(candidate,...rest)=>{
   const ok=await originalPersist(candidate,...rest);
   if(ok===true){writes++;stored=JSON.parse(JSON.stringify(candidate));}
   return ok;
  };
  ctx.chrome={storage:{
   local:{get:async()=>{
    localReads++;
    const durable=JSON.parse(JSON.stringify(stored));
    const receipt={
      automationState:durable,automationRunEpoch:s.runEpoch,
      automationUserStop:false,skipeonStopPriorityIntentV1:null,
      isRunning:true
    };
    if(fault==='MANUAL_STOP')receipt.automationUserStop=true;
    if(fault==='PRIORITY_STOP')receipt.skipeonStopPriorityIntentV1={stop:true};
    if(fault==='SUCCESSOR_EPOCH')receipt.automationRunEpoch='foreign-epoch';
    if(fault==='CHANGED_QUEUE_HEAD')durable.queue[0]='a different prompt';
    if(fault==='IS_RUNNING_REVOKED')receipt.isRunning=false;
    return receipt;
   }},
   session:{get:async()=>{
    sessionReads++;
    return {skipeonStopRecoveryFenceV1:
      fault==='SESSION_STOP'?{stop:true}:null};
   }}
  }};
  const output=await observedOriginal.call(ctx,s);
  if(fault==='NONE'){
   assert.ok(writes>0&&localReads>=3&&sessionReads>=3,
    'Original real source durable postwrite gate must perform independent reads');
   assert.equal(output?.kind,'ASSISTANT');
  } else {
   assert.equal(output,null,'Revoked durable owner must not grant READY submission');
   assert.ok(writes>=1&&localReads>=1,'Actual current source must check durable local owner');
  }
  console.log('QA1690_ORIGINAL_READY_EXACT_CHROME_OWNER '+JSON.stringify({
   fault,writes,localReads,sessionReads,kind:output?.kind||null,
   admissionDenied:fault!=='NONE'
  }));
  return output;
 };
 installed++;
 return result;
};
process.on('exit',()=>{
 assert.equal(installed,1,'Only one intended original-frozen test may be given a current-source owner context');
 assert.equal(invoked,1,'Exactly one original real source READY guard must run');
});
