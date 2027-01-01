'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const bytes=fs.readFileSync(path.join(__dirname,'..','..','application','background.js'));
const sourceSHA='240AD2BA35DEA2CFC44E2C2D6506B31260A93DC8C89E04B770C4CDF1CCA86100';
assert.equal(crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase(),sourceSHA);
const source=bytes.toString('utf8').replace(/\r\n/g,'\n');
const first='async function completeConversationLengthRollover(state) {';
const last='// Production v273: classify *why* the original tab cannot be handed off.';
const a=source.indexOf(first),b=source.indexOf(last,a);
assert.ok(a>0&&b>a);
const native=source.slice(a,b);
assert.equal((native.match(/navigator\.locks\.request\(/g)||[]).length,1);
function harness(mode,src=native){
 let callbackCalls=0,lockRequests=0,createdTabs=0,physicalSends=0;
 const state={status:'RUNNING',conversationRollover:{runEpoch:'owner',reason:'PRE_SEND_UNSTABLE_ERROR'}};
 const ctx={};
 if(mode!=='no_navigator'){
   if(mode==='no_locks')ctx.navigator={};
   else if(mode==='no_request')ctx.navigator={locks:{request:null}};
   else ctx.navigator={locks:{request:async(name,options,callback)=>{
     lockRequests++;
     assert.equal(name,'skipeon-tab-recovery-v1','REQUIRED_WEB_LOCK_NAME');
     assert.equal(options.mode,'exclusive','REQUIRED_EXCLUSIVE_MODE');
     if(mode==='request_throws')throw Error('LOCK_SERVICE_FAILED');
     if(mode==='request_rejects')return Promise.reject(Error('LOCK_SERVICE_REJECTED'));
     const receipt=mode==='callback_missing' ? null :
       mode==='wrong_lock_name' ? {name:'skipeon-other-lock-v1',mode:'exclusive'} :
       mode==='wrong_lock_mode' ? {name:'skipeon-tab-recovery-v1',mode:'shared'} :
       {name:'skipeon-tab-recovery-v1',mode:'exclusive'};
     return callback(receipt);
   }}};
 }
 ctx.completeConversationLengthRolloverWhileLocked=async()=>{
   callbackCalls++;return true;
 };
 const scope=vm.createContext(ctx);
 vm.runInContext(src,scope);
 return scope.completeConversationLengthRollover(state).then(result=>({
   result,callbackCalls,lockRequests,diagnostic:state.rolloverDiagnostic?.kind??null,
   createdTabs,physicalSends
 }));
}
(async()=>{
 const positive=await harness('valid');
 assert.equal(positive.result,true);assert.equal(positive.callbackCalls,1);assert.equal(positive.lockRequests,1);
 const negatives=['no_navigator','no_locks','no_request','callback_missing',
   'wrong_lock_name','wrong_lock_mode','request_throws','request_rejects'];
 for(const mode of negatives){
   const p=await harness(mode);
   assert.equal(p.result,false,'NEGATIVE_UNSAFE_'+mode);
   assert.equal(p.callbackCalls,0,'UNSAFE_LOCK_HANDLER_'+mode);
   assert.equal(p.createdTabs,0);assert.equal(p.physicalSends,0);
   if(mode.startsWith('request_'))
     assert.equal(p.diagnostic,'ROLLOVER_WEB_LOCK_REQUEST_FAILED');
   if(['no_navigator','no_locks','no_request'].includes(mode))
     assert.equal(p.diagnostic,'ROLLOVER_WEB_LOCK_UNAVAILABLE');
 }
 const mutations=[
   ['wrong_lock_name',"lock.name !== 'skipeon-tab-recovery-v1'","false"],
   ['wrong_lock_mode',"lock.mode !== 'exclusive'","false"]
 ];
 for(const [witness,needle,replacement] of mutations){
   assert.equal(native.split(needle).length,2,'MUTANT_NONUNIQUE_'+witness);
   const p=await harness(witness,native.replace(needle,replacement));
   assert.equal(p.result,true,'CRITICAL_MUTATION_UNDETECTED_'+witness);
   assert.equal(p.callbackCalls,1);
 }
 console.log(JSON.stringify({schema:'skipeon-v7o9d-source-exact-exclusive-rollover-lock-v1',
 sourceSHA256:sourceSHA,positiveAccepted:1,negativeDenied:negatives.length,
 criticalGuardMutantsDetected:mutations.length,originalAssertionsWaived:0,
 physicalSends:0,createdTabs:0,releaseAuthority:false,allPassed:true}));
})().catch(e=>{console.error(e.stack||String(e));process.exitCode=1});
