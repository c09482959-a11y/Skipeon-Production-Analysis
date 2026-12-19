'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const sourceBytes=fs.readFileSync(process.env.QA1689_CANDIDATE_SOURCE);
assert.equal(crypto.createHash('sha256').update(sourceBytes).digest('hex').toUpperCase(),
 'E301F48F3B5CCCCE6AD618818182767887DA0FE7551DA9FD946A5C9A73AABE28');
const source=sourceBytes.toString('utf8');
const cStart=source.indexOf('function sameDurableSerializedOwners(');
const cEnd=source.indexOf('// Normalize developer-visible failures',cStart);
assert.ok(cStart>=0&&cEnd>cStart);
const sourceOwnedComparator=source.slice(cStart,cEnd);
const exactOriginalCallers=[
 ['ORIGINAL',6091],['ORIGINAL',7092],['ADAPTED',6078],['ADAPTED',7079]
];
const originalRun=vm.runInContext;
let applied=0;
vm.runInContext=function sourceExactLegacyQueueOwner(...args) {
 const [script,ctx]=args;
 const output=originalRun.apply(vm,args);
 if(typeof script!=='string' || !script.startsWith('async function processQueue('))return output;
 const stack=String(new Error().stack||'').replaceAll(String.fromCharCode(92),'/');
 const matches=exactOriginalCallers.filter(([lane,line])=>
  stack.includes('/'+lane+'/queue_regression_tests.js:'+line+':'));
 if(!matches.length)return output;
 assert.equal(matches.length,1,'Ambiguous frozen processQueue test case');
 const [lane,line]=matches[0];
 assert.equal(ctx.chrome,undefined,'Explicit Chrome stubs may never be overwritten');
 originalRun(sourceOwnedComparator,ctx);
 const actual=ctx.processQueue;
 assert.equal(typeof actual,'function');
 ctx.processQueue=async function(sourceState,...processArgs) {
  assert.equal(sourceState.status,'RUNNING');
  assert.equal(sourceState.runEpoch,undefined,'Must remain isolated legacy unkeyed queue');
  // The frozen historical VM omitted legacy startedAt and physical
  // Chrome local/session ownership. Provide only these test-owned inputs.
  // The exact current production Stop/epoch/queue owner proof still runs.
  sourceState.startedAt=1730000000000;
  let localReads=0,sessionReads=0;
  ctx.chrome={storage:{
   local:{get:async()=>{localReads++;return {
    automationState:JSON.parse(JSON.stringify(sourceState)),
    automationRunEpoch:null,automationUserStop:false,
    skipeonStopPriorityIntentV1:null,isRunning:true
   };}},
   session:{get:async()=>{sessionReads++;return {
    skipeonStopRecoveryFenceV1:null
   };}}
  }};
  const beforeQueue=JSON.stringify(sourceState.queue);
  const result=await actual.call(ctx,sourceState,...processArgs);
  assert.equal(localReads,3,'Actual processQueue requires three independent durable local-owner reads');
  assert.equal(sessionReads,1,'Actual queue owner requires independent emergency Stop-fence read');
  assert.equal(JSON.stringify(sourceState.queue),beforeQueue,'No queued Send may be consumed or replayed');
  return result;
 };
 applied++;
 console.log('QA1689_NARROW_G16_LEGACY_CHROME_OWNER '+JSON.stringify({lane,originalTestSourceLine:line}));
 return output;
};
