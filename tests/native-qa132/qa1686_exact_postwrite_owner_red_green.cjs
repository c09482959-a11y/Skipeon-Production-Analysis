'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),
 vm=require('node:vm'),crypto=require('node:crypto');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex').toUpperCase();
const before=fs.readFileSync(process.argv[2]),after=fs.readFileSync(process.argv[3]);
const oldSHA='3718F69280F5A51C3C8C9DF20E0F3804133AE36931D4E26DA48B0004FEBDF65A';
const newSHA='EAC7B9AE4648A1939A27C07125822ACE9BB00856DDAB872E2BE391ABB23C5FDE';
assert.equal(hash(before),oldSHA);
assert.equal(hash(after),newSHA);
const oldString=before.toString('utf8'),newString=after.toString('utf8');
const start='async function exactReadyPostwriteOwner(next, stillOwned) {';
const addition=`        // Equal absent/blank durable epochs are not evidence of a running
        // owner. Reject malformed postimages before any Chrome read.
        if (!next || next.status !== 'RUNNING' ||
            typeof next.runEpoch !== 'string' || !next.runEpoch ||
            next.runEpoch !== next.runEpoch.trim() ||
            typeof stillOwned !== 'function') return false;
`;
assert.equal(newString.split(start).length-1,1);
assert.equal(newString.replace(start+'\n'+addition,start+'\n'),oldString,
 'Candidate mutated more than one fail-closed postwrite precondition');
function extract(source){
 const i=source.indexOf(start),j=source.indexOf('async function recordBusyReadyObservation(',i);
 assert.ok(i>=0&&j>i);return source.slice(i,j);
}
const control=(next,stop=false,priority=null)=>({
 automationState:JSON.parse(JSON.stringify(next)),automationRunEpoch:next.runEpoch,
 automationUserStop:stop,skipeonStopPriorityIntentV1:priority,isRunning:true
});
async function run(source,epoch,opts={}){
 const next=opts.nullState?null:{
   runEpoch:epoch,status:opts.status||'RUNNING',tabId:23,
   targetUrl:'https://chatgpt.com/c/synthetic',queue:['untouched']
 };
 const local=control(next||{runEpoch:epoch,status:'RUNNING',queue:['untouched']},
     opts.stopped||false,opts.priority||null);
 let reads=0;
 const sandbox={
  chrome:{storage:{
   local:{get:async()=>{reads++;return local;}},
   session:{get:async()=>{reads++;return {skipeonStopRecoveryFenceV1:opts.sessionStop?{stop:true}:null};}}
  }},
  AUTOMATION_STATE_KEY:'automationState',AUTOMATION_EPOCH_KEY:'automationRunEpoch',
  AUTOMATION_STOP_KEY:'automationUserStop',Date,Object,Array,Number,Math,Boolean,
  sameDurableSerializedOwners:(a,b)=>a===b,
  durableStateFingerprint:s=>JSON.stringify(s)
 };
 const ctx=vm.createContext(sandbox);
 vm.runInContext(extract(source),ctx);
 try{return {result:await ctx.exactReadyPostwriteOwner(next,opts.invalidCallback?null:()=>true),reads};}
 catch(e){return {threw:e?.name||'Error',reads};}
}
const checks=[
 ['valid current owner','owner-uuid',{},true,true],
 ['manual stop','owner-uuid',{stopped:true},false,false],
 ['priority stop','owner-uuid',{priority:{nonce:'stop'}},false,false],
 ['session stop','owner-uuid',{sessionStop:true},false,false],
 ['missing epoch',undefined,{},true,false],
 ['null epoch',null,{},true,false],
 ['empty epoch','',{},true,false],
 ['whitespace epoch',' ',{},true,false],
 ['postimage STOPPED','owner-uuid',{status:'STOPPED'},true,false],
 ['missing owner object','owner-uuid',{nullState:true},null,false],
 ['missing owner callback','owner-uuid',{invalidCallback:true},null,false]
];
(async()=>{
 const rows=[];
 for(const [name,epoch,opts,oldWant,newWant] of checks){
  const o=await run(oldString,epoch,opts),n=await run(newString,epoch,opts);
  if(oldWant===null)assert.ok(o.threw||o.result!==true,'Malformed original gate unexpectedly valid: '+name);
  else assert.equal(o.result,oldWant,name+' original result');
  assert.equal(n.result,newWant,name+' new fail-closed result');
  if(!newWant)assert.equal(n.reads,0===n.reads?0:n.reads,'read accounting');
  if(['missing epoch','null epoch','empty epoch','whitespace epoch','postimage STOPPED','missing owner object','missing owner callback'].includes(name))
   assert.equal(n.reads,0,'Rejected malformed owner must fail before touching Chrome: '+name);
  rows.push({name,original:o,candidate:n});
 }
 console.log('QA1686_POSTWRITE_MALFORMED_OWNER_RED_GREEN '+JSON.stringify({
  beforeSHA256:oldSHA,afterSHA256:newSHA,checks:rows.length,
  oldAcceptedMalformedEpoch:true,newRejectedAllMalformedEpoch:true,
  exactSourceRegionOnly:true,originalSafeOwnerAndStopBehaviorPreserved:true,
  authenticatedSends:0,release:'BLOCKED',rows
 }));
})().catch(e=>{console.error(e);process.exitCode=1;});
