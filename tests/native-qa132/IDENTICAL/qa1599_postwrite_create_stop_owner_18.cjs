'use strict';
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),crypto=require('node:crypto');
const assert=require('node:assert/strict');
const sourcePath=path.resolve(__dirname,'../../../application/background.js');
const source=fs.readFileSync(sourcePath,'utf8');
const sha=s=>crypto.createHash('sha256').update(s).digest('hex').toUpperCase();
const EXPECTED_SOURCE='18A3AEAA92211958F6B39DAEE87BF39D59EE61A7B208AD64A75D62D70A756DB2';
assert.equal(sha(source),EXPECTED_SOURCE,'exact source must be tested');
const helperStart='async function exactReadyPostwriteOwner(next, stillOwned) {';
const helperEnd='\n}\n\nasync function recordBusyReadyObservation';
const begin=source.indexOf(helperStart),ending=source.indexOf(helperEnd,begin);
assert.ok(begin>0&&ending>begin);
const helper=source.slice(begin,ending+2);
const insertion='if (!await exactReadyPostwriteOwner(held,';
const preCreate='const created = await chrome.tabs.create(tabOptions);';
const first=source.indexOf(insertion);
const last=source.indexOf(preCreate,first);
assert.ok(first>0&&last>first&&last-first<3600);
assert.equal(source.indexOf(insertion,first+insertion.length),-1);
const fragment=source.slice(first,last+preCreate.length);
assert.match(fragment,/stillExactRolloverReservationOwner\(\)/);
assert.match(fragment,/stillQueueDigestOwner\(\)/);
assert.match(fragment,/Object.assign\(state,held\)/);
assert.match(fragment,/Object.assign\(intent,heldIntent\)/);
assert.match(fragment,/chrome\.tabs\.create\(tabOptions\)/);
const scenarios=[
 {name:'stable exact durable owner creates one inactive tab',allow:true},
 {name:'manual Stop committed before postwrite read',localStop:true},
 {name:'priority Stop committed before postwrite read',priorityStop:true},
 {name:'run owner replaced before postwrite read',epochChanged:true},
 {name:'canonical queue modified before postwrite read',queueChanged:true},
 {name:'priority tombstone missing',priorityMissing:true},
 {name:'emergency session Stop committed before postwrite read',sessionStop:true},
 {name:'emergency session Stop tombstone missing',sessionMissing:true},
 {name:'local store denied',localDenied:true},
 {name:'session store denied',sessionDenied:true},
 {name:'Manual Stop arrives after first local snapshot',lateStopLocal:1},
 {name:'Manual Stop arrives after second local snapshot',lateStopLocal:2},
 {name:'Manual Stop arrives after final local snapshot',lateStopLocal:3},
 {name:'emergency Stop arrives after last local snapshot',lateSessionStopLocal:3},
 {name:'new successor epoch after second local snapshot',lateEpochLocal:2},
 {name:'original in-memory owner revoked',ownerRevoked:true},
 {name:'queued head replaced in memory',headReplaced:true},
 {name:'canonical owned state replaced after first local snapshot',lateQueueLocal:1}
];
async function exercise(scenario){
 const initialIntent={schema:'ONE_USE_TAB_CREATE',sourceTabId:7,reason:'CONVERSATION_LENGTH_LIMIT'};
 const state={status:'RUNNING',runEpoch:'owner-1',phase:'READY',tabId:7,
   targetUrl:'https://chatgpt.com/c/old',queue:['untouched prompt','next'],
   conversationRollover:initialIntent};
 const priorIntent=JSON.stringify(initialIntent);
 const intent=initialIntent;
 const heldIntent={...initialIntent,tabCreationPending:{receiptNonce:'fresh'}};
 const held={...state,conversationRollover:heldIntent};
 const local={automationState:structuredClone(held),automationRunEpoch:'owner-1',
  automationUserStop:false,skipeonStopPriorityIntentV1:null};
 const session={skipeonStopRecoveryFenceV1:null};
 if(scenario.localStop)local.automationUserStop=true;
 if(scenario.priorityStop)local.skipeonStopPriorityIntentV1={nonce:'stopped'};
 if(scenario.epochChanged)local.automationRunEpoch='successor';
 if(scenario.queueChanged)local.automationState.queue[0]='foreign';
 if(scenario.priorityMissing)delete local.skipeonStopPriorityIntentV1;
 if(scenario.sessionStop)session.skipeonStopRecoveryFenceV1={nonce:'stop'};
 if(scenario.sessionMissing)delete session.skipeonStopRecoveryFenceV1;
 let owned=!scenario.ownerRevoked,createCount=0,localReads=0,sessionReads=0;
 if(scenario.headReplaced)state.queue[0]='different';
 const stillExactRolloverReservationOwner=()=>owned&&
   state.conversationRollover===initialIntent&&JSON.stringify(state.conversationRollover)===priorIntent;
 const stillQueueDigestOwner=()=>state.queue[0]==='untouched prompt'&&
   state.queue[1]==='next';
 const chrome={storage:{
  local:{get:async keys=>{
   localReads++;
   if(scenario.localDenied)throw Error('storage.local unavailable');
   const snapshot=Object.fromEntries(keys.filter(k=>Object.hasOwn(local,k))
    .map(k=>[k,structuredClone(local[k])]));
   if(scenario.lateStopLocal===localReads)local.automationUserStop=true;
   if(scenario.lateSessionStopLocal===localReads)
    session.skipeonStopRecoveryFenceV1={nonce:'late-emergency'};
   if(scenario.lateEpochLocal===localReads)local.automationRunEpoch='revoked-owner';
   if(scenario.lateQueueLocal===localReads)local.automationState.queue[1]='foreign-tail';
   return snapshot;
  }},
  session:{get:async key=>{
   sessionReads++;
   if(scenario.sessionDenied)throw Error('storage.session unavailable');
   return Object.fromEntries([key].filter(k=>Object.hasOwn(session,k))
     .map(k=>[k,structuredClone(session[k])]));
  }}
 },tabs:{create:async opts=>{
  assert.equal(opts.active,false);
  createCount++;
  return {id:888,windowId:1};
 }}};
 const ctx={chrome,state,intent,held,heldIntent,
  tabOptions:{url:'https://chatgpt.com/',active:false},
  stillExactRolloverReservationOwner,stillQueueDigestOwner,
  AUTOMATION_STATE_KEY:'automationState',AUTOMATION_EPOCH_KEY:'automationRunEpoch',
  AUTOMATION_STOP_KEY:'automationUserStop',
  durableStateFingerprint:(s)=>JSON.stringify(s),
  sameDurableSerializedOwners:(a,b)=>a===b,
  Object,Boolean,JSON};
 const program=helper+'\nglobalThis.probe=async()=>{\n'+fragment+
   '\nreturn created;\n};';
 vm.runInNewContext(program,ctx,{filename:'qa1599-exact-precreate-boundary.js'});
 const result=await ctx.probe();
 const accepted=scenario.allow===true;
 assert.equal(createCount,accepted?1:0,'physical Chrome Create count for '+scenario.name);
 if(accepted)assert.equal(result.id,888);
 else {
  assert.equal(result,false,'rejected postwrite storage must return false');
  assert.equal(state.conversationRollover,initialIntent,'no stale in-memory adoption');
  assert.equal(JSON.stringify(intent),priorIntent,'no intent corruption');
 }
 return {name:scenario.name,passed:true,created:createCount,localReads,sessionReads};
}
(async()=>{
 const cases=[];
 for(const scenario of scenarios)cases.push(await exercise(scenario));
 console.log('QA1599_PRECREATE_DURABLE_FENCE '+JSON.stringify({
  sourceSHA256:EXPECTED_SOURCE,passed:cases.length,failed:0,
  positive:cases.filter(x=>x.created===1).length,
  negative:cases.filter(x=>x.created===0).length,
  cases,unauthenticatedSourceOnly:true,actualPhysicalChatGPTSends:0,
  release:'BLOCKED'
 }));
})().catch(e=>{console.error(e);process.exitCode=1;});
