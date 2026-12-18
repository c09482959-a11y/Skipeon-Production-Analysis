'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),
crypto=require('node:crypto'),assert=require('node:assert/strict');
const source=fs.readFileSync(path.resolve(__dirname,'../../../application/background.js'),'utf8');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
const sourceSHA='18A3AEAA92211958F6B39DAEE87BF39D59EE61A7B208AD64A75D62D70A756DB2';
assert.equal(sha(source),sourceSHA);
const first='async function exactReadyPostwriteOwner(next, stillOwned) {';
const end='\n}\n\nasync function recordBusyReadyObservation';
const h=source.indexOf(first),hend=source.indexOf(end,h);
assert.ok(h>0 && hend>h,'actual durable owner helper required');
const helper=source.slice(h,hend+2);
const marker='const stillCreateOwner=()=> owns() &&';
const create='const created=await chrome.tabs.create({';
const b=source.indexOf(marker),e=source.indexOf(create,b);
assert.ok(b>0 && e>b && e-b<3300);
assert.equal(source.indexOf(marker,b+marker.length),-1);
const close=source.indexOf('\n                    });',e);
assert.ok(close>e && close-e<250);
const fragment=source.slice(b,close+'\n                    });'.length);
assert.match(fragment,/await exactReadyPostwriteOwner\(state,stillCreateOwner\)/);
assert.match(fragment,/skipeonStopPriorityIntentV1/);
assert.match(fragment,/skipeonStopRecoveryFenceV1/);
assert.match(fragment,/AUTOMATION_EPOCH_KEY/);
assert.match(fragment,/chrome\.tabs\.create/);
const scenarios=[
{name:'exact committed reservation: one inactive Chrome Create',allow:true},
{name:'manual Stop committed before postwrite',stop:true},
{name:'priority Stop committed before postwrite',priority:true},
{name:'session emergency Stop committed before postwrite',session:true},
{name:'successor epoch replaces prior run',epoch:true},
{name:'canonical queue replaced before postwrite',changedQueue:true},
{name:'missing priority tombstone rejects',omitPriority:true},
{name:'missing session tombstone rejects',omitSession:true},
{name:'local storage throws before postwrite',throwLocal:true},
{name:'session storage throws before postwrite',throwSession:true},
{name:'Stop priority after first local read',latePriorityRead:1},
{name:'Stop priority after second local read',latePriorityRead:2},
{name:'Stop priority after third local read',latePriorityRead:3},
{name:'Stop priority after final local read and emergency session Stop',latePriorityRead:4,lateSessionRead:4},
{name:'session Stop after first session read',lateSessionRead:1},
{name:'session Stop after second session read',lateSessionRead:2},
{name:'session Stop after third session read',lateSessionRead:3},
{name:'owner is revoked before preCreate',revokedOwner:true},
{name:'held one-use reservation replaced',reservationReplaced:true},
{name:'source sequence changed while owned',sourceChanged:true},
{name:'queued successor modified while owned',successorChanged:true},
{name:'durable state omitted',omitState:true},
{name:'local Stop latch omitted',omitLocalStop:true}
];
async function trial(scenario){
 const state={status:'RUNNING',runEpoch:'run1603',tabId:123,
  queue:['possible prior send','next exact unsent'],
  sourceSequence:['possible prior send','next exact unsent'],
  targetUrl:'https://chatgpt.com/c/source',
  heldIdleDistinctSuccessorReservation:{schema:'HELD_IDLE_DISTINCT_SUCCESSOR_CREATE_V1',creationReceiptNonce:'one-use'}};
 const reserved=state.heldIdleDistinctSuccessorReservation;
 const queueDigest=JSON.stringify(state.queue),sourceDigest=JSON.stringify(state.sourceSequence),
  successorDigest=JSON.stringify([state.queue[1]]);
 const local={automationState:structuredClone(state),automationRunEpoch:'run1603',
  automationUserStop:false,skipeonStopPriorityIntentV1:null};
 const session={skipeonStopRecoveryFenceV1:null};
 if(scenario.stop)local.automationUserStop=true;
 if(scenario.priority)local.skipeonStopPriorityIntentV1={nonce:'stop'};
 if(scenario.session)session.skipeonStopRecoveryFenceV1={nonce:'stop'};
 if(scenario.epoch)local.automationRunEpoch='run-next';
 if(scenario.changedQueue)local.automationState.queue[0]='changed';
 if(scenario.omitPriority)delete local.skipeonStopPriorityIntentV1;
 if(scenario.omitSession)delete session.skipeonStopRecoveryFenceV1;
 if(scenario.omitState)delete local.automationState;
 if(scenario.omitLocalStop)delete local.automationUserStop;
 if(scenario.reservationReplaced)state.heldIdleDistinctSuccessorReservation={...reserved};
 if(scenario.sourceChanged)state.sourceSequence[0]='other source';
 if(scenario.successorChanged)state.queue[1]='other successor';
 let owned=!scenario.revokedOwner,createCount=0,localReads=0,sessionReads=0;
 const chrome={storage:{
  local:{get:async keys=>{
   localReads++;
   if(scenario.throwLocal)throw Error('simulated storage.local failure');
   const result=Object.fromEntries(keys.filter(k=>Object.hasOwn(local,k))
    .map(k=>[k,structuredClone(local[k])]));
   if(scenario.latePriorityRead===localReads)local.skipeonStopPriorityIntentV1={nonce:'new-stop'};
   if(scenario.latePriorityRead===4&&scenario.lateSessionRead===4)
    session.skipeonStopRecoveryFenceV1={nonce:'emergency-stop'};
   return result;
  }},
  session:{get:async key=>{
   sessionReads++;
   if(scenario.throwSession)throw Error('simulated storage.session failure');
   const result=Object.fromEntries([key].filter(k=>Object.hasOwn(session,k))
     .map(k=>[k,structuredClone(session[k])]));
   if(scenario.lateSessionRead===sessionReads&&scenario.latePriorityRead!==4)
    session.skipeonStopRecoveryFenceV1={nonce:'emergency-stop'};
   return result;
  }}
 },tabs:{create:async opts=>{
  createCount++;
  assert.equal(opts.url,'https://chatgpt.com/');
  assert.equal(opts.active,false);
  assert.equal(opts.openerTabId,123);
  return {id:701,windowId:2};
 }}};
 const ctx={chrome,Object,JSON,Boolean,Array,Date,Math,Number,
  state,reserved,queueDigest,sourceDigest,successorDigest,
  original:{windowId:2},owns:()=>owned,
  readyBusyTurnFingerprint:x=>JSON.stringify(x),
  AUTOMATION_STATE_KEY:'automationState',AUTOMATION_EPOCH_KEY:'automationRunEpoch',
  AUTOMATION_STOP_KEY:'automationUserStop',
  durableStateFingerprint:x=>JSON.stringify(x),
  sameDurableSerializedOwners:(a,b)=>a===b};
 vm.runInNewContext(helper+'\nglobalThis.check=async()=>{'+fragment+
  '\nreturn created;\n};',ctx,{filename:'qa1603-real-second-create.js'});
 const result=await ctx.check();
 const permitted=scenario.allow===true;
 assert.equal(createCount,permitted?1:0,'Chrome Create forbidden on revoked owner: '+scenario.name);
 if(permitted)assert.equal(result.id,701);
 else assert.equal(result,false,'must return false without Chrome side effect: '+scenario.name);
 return {name:scenario.name,created:createCount,localReads,sessionReads,passed:true};
}
(async()=>{
 const results=[];
 for(const scenario of scenarios)results.push(await trial(scenario));
 const positive=results.filter(x=>x.created===1).length;
 console.log('QA1603_SECOND_CREATE_STOP_OWNER '+JSON.stringify({sourceSHA256:sourceSHA,
  passing:results.length,total:results.length,failed:0,positive,negative:results.length-positive,
  cases:results,authenticatedPhysicalSends:0,release:'BLOCKED'}));
})().catch(e=>{console.error(e);process.exitCode=1});
