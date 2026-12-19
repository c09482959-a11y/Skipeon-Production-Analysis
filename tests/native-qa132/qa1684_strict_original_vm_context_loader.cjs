'use strict';
const vm=require('node:vm'),fs=require('node:fs'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const bytes=fs.readFileSync(process.env.QA1683_CURRENT_SOURCE);
assert.equal(crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase(),
 '3718F69280F5A51C3C8C9DF20E0F3804133AE36931D4E26DA48B0004FEBDF65A');
const source=bytes.toString('utf8');
function between(a,b){
 const x=source.indexOf(a),y=source.indexOf(b,x+a.length);
 assert.ok(x>=0&&y>x);
 return source.slice(x,y);
}
const proof=between('async function exactReadyPostwriteOwner(','async function recordBusyReadyObservation(');
const ownerCompare=between('function sameDurableSerializedOwners(', '// Normalize developer-visible failures');
const recovery=between('function sameCanonicalPromptArray(', 'async function commitPreparedSubmissionIntent(');
const review=between('async function requireManualReview(', '/** @param {string | URL | null | undefined} value');
const origCreate=vm.createContext,origRun=vm.runInContext;
vm.createContext=function exactDurablePostwriteTestContext(...args){
 const ctx=origCreate.apply(vm,args);
 // An explicit browser fixture is authoritative; never substitute it.
 // These two isolated old cases have no Chrome source at all.
 assert.equal(ctx.chrome,undefined,
   'Refusing to replace an explicitly supplied Chrome fixture');
 origRun(proof,ctx);
 origRun(ownerCompare,ctx);
 origRun(recovery,ctx);
 origRun(review,ctx);
 let accepted=null;
 const old=ctx.persistState;
 if(typeof old==='function')ctx.persistState=async (...values)=>{
  const result=await old(...values);
  // Only a completed positive persistence acknowledgement can become
  // test-owned durable storage. A rejected or thrown write is not a
  // temporary dispatch authority or cached success.
  if(result===true)accepted=JSON.parse(JSON.stringify(values[0]));
  return result;
 };
 ctx.chrome={
  ...(ctx.chrome||{}),
  storage:{
   ...(ctx.chrome?.storage||{}),
   local:{
    get:async()=>accepted?{
      automationState:JSON.parse(JSON.stringify(accepted)),
      automationRunEpoch:accepted.runEpoch,
      automationUserStop:false,
      skipeonStopPriorityIntentV1:null,
      isRunning:true
    }:{}},
   session:{get:async()=>({skipeonStopRecoveryFenceV1:null})}
  }
 };
 return ctx;
};
