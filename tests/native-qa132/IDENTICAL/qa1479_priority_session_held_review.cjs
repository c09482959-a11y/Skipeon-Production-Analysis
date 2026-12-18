 'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),
crypto=require('node:crypto');
const file=process.argv[2],receipt=process.argv[3];
const raw=fs.readFileSync(file,'utf8');
const sourceSHA256=crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').toUpperCase();
const fragment=(first)=>{
 const a=raw.indexOf(first),b=raw.indexOf('\n}\n',a+first.length);
 assert(a>=0&&b>a,'missing actual source: '+first);
 return raw.slice(a,b+3);
};
const fingerprint=fragment('function durableStateFingerprint(');
const comparator=fragment('function sameDurableSerializedOwners(');
const realProcessSource=fragment('async function processQueue(state, ownedGeneration = null) {');
const results=[];
async function exercise(name,stop,expected,mutate=null,implicit=false,afterRead=null,options={}){
 const owner={status:'RUNNING',phase:'SUBMITTING',runEpoch:'epoch-owner',
   acknowledgementReviewHold:!implicit,queue:['prompt-A','prompt-B'],currentMessage:'prompt-A',
   unresolvedSubmissions:[{message:'prompt-A',uncertain:true}],
   sendAttempt:1,updatedAt:99};
 const durable=structuredClone(owner);
 const data={automationState:durable,automationRunEpoch:'epoch-owner',
   skipeonStopPriorityIntentV1:null};
 if(stop!==Symbol.for('missing'))data.automationUserStop=stop;
 if(mutate)mutate(data);
 const session={skipeonStopRecoveryFenceV1:null};
 if(options.priorityMissing)delete data.skipeonStopPriorityIntentV1;
 if(options.priorityActive)data.skipeonStopPriorityIntentV1={nonce:'stop-priority-newer'};
 if(options.sessionMissing)delete session.skipeonStopRecoveryFenceV1;
 if(options.sessionActive)session.skipeonStopRecoveryFenceV1={epoch:'stopped-newer'};
 let observations=0,reads=0,sessionReads=0;
 const ctx={
  JSON,Boolean,Object,Array,Set,Number,console,
  isRunning:true,controllerGeneration:8,
  AUTOMATION_STATE_KEY:'automationState',
  AUTOMATION_EPOCH_KEY:'automationRunEpoch',
  AUTOMATION_STOP_KEY:'automationUserStop',
  chrome:{storage:{local:{get:async keys=>{
    reads++;
    const captured=Object.fromEntries(keys
      .filter(k=>Object.hasOwn(data,k))
      .map(k=>[k,structuredClone(data[k])]));
    if(reads===1 && afterRead)afterRead(data);
    if(options.onLocalRead)options.onLocalRead(reads,data,session);
    return captured;}},session:{get:async key=>{
      sessionReads++;
      const keys=Array.isArray(key)?key:[key];
      const snap=Object.fromEntries(keys
        .filter(k=>Object.hasOwn(session,k))
        .map(k=>[k,structuredClone(session[k])]));
      if(options.onSessionRead)options.onSessionRead(sessionReads,data,session);
      return snap;
    }}}},
  yieldAtUpdateBoundary:async()=>false,
  hasUnconfirmedLatchedOccurrence:()=>implicit,
  retainExpiredIntentForReview:async()=>{observations++;return false;}
 };
 try{
  vm.runInNewContext(fingerprint+'\n'+comparator+'\n'+realProcessSource+
    '\nglobalThis.run=processQueue;',ctx,{filename:'qa1476-real-source-processQueue.js'});
  await ctx.run(owner);
  assert.equal(observations,expected,name+' review side effects');
  results.push({name,passed:true,reviewCalls:observations,localReads:reads,sessionReads});
 }catch(e){
  results.push({name,passed:false,reviewCalls:observations,
    localReads:reads,sessionReads,reason:String(e).slice(0,280)});
 }
}
(async()=>{
 const missing=Symbol.for('missing');
 await exercise('explicit durable false Stop preserves valid review liveness',false,1);
 await exercise('missing durable Stop must not run old uncertain review',missing,0);
 await exercise('durable Stop true must not run old uncertain review',true,0);
 await exercise('durable Stop null is not a proven false Stop',null,0);
 await exercise('wrong durable epoch rejects stale old review',false,0,
   record=>{record.automationRunEpoch='newer-epoch';});
 await exercise('changed queue tail rejects old review owner',false,0,
   record=>{record.automationState.queue[1]='replaced';});
 await exercise('missing canonical state rejects old review owner',false,0,
   record=>{delete record.automationState;});
 await exercise('implicit uncertain Send with explicit false durable Stop remains reviewable',
   false,1,null,true);
 await exercise('implicit uncertain Send with missing durable Stop must not review',
   missing,0,null,true);
 await exercise('implicit uncertain Send with null durable Stop must not review',
   null,0,null,true);
 await exercise('implicit uncertain Send with true durable Stop must not review',
   true,0,null,true);
 await exercise('implicit uncertain Send wrong durable epoch must not review',
   false,0,record=>{record.automationRunEpoch='other-run';},true);
 await exercise('implicit uncertain Send changed queue tail must not review',
   false,0,record=>{record.automationState.queue[1]='different-owner';},true);
 await exercise('implicit uncertain Send missing canonical owner must not review',
   false,0,record=>{delete record.automationState;},true);
 await exercise('explicit review Stop published during first owner read',false,0,
   null,false,store=>{store.automationUserStop=true;});
 await exercise('implicit review Stop published during first owner read',false,0,
   null,true,store=>{store.automationUserStop=true;});
 await exercise('implicit review epoch superseded during first owner read',false,0,
   null,true,store=>{store.automationRunEpoch='revoked-epoch';});
 await exercise('explicit review queue tail replaced during first owner read',false,0,
   null,false,store=>{store.automationState.queue[1]='other-owner';});
 await exercise('implicit review canonical owner removed during first read',false,0,
   null,true,store=>{delete store.automationState;});
 await exercise('positive explicit held owner stays reviewable after two reads',false,1);
 await exercise('positive implicit held owner stays reviewable after two reads',false,1,
   null,true);

 await exercise('explicit held review priority Stop already asserted',false,0,null,false,null,
   {priorityActive:true});
 await exercise('implicit held review priority Stop already asserted',false,0,null,true,null,
   {priorityActive:true});
 await exercise('explicit held review missing priority proof must fail closed',false,0,null,false,null,
   {priorityMissing:true});
 await exercise('implicit held review missing emergency session proof must fail closed',false,0,null,true,null,
   {sessionMissing:true});
 await exercise('explicit held review emergency session Stop asserted',false,0,null,false,null,
   {sessionActive:true});
 await exercise('implicit held review emergency session Stop asserted',false,0,null,true,null,
   {sessionActive:true});
 await exercise('implicit priority Stop asserted during first owner read',false,0,null,true,
   store=>{store.skipeonStopPriorityIntentV1={nonce:'first'};});
 await exercise('explicit emergency Stop asserted during first owner read',false,0,null,false,
   null,{onLocalRead:(n,store,session)=>{if(n===1)session.skipeonStopRecoveryFenceV1={epoch:'stop1'};}});
 await exercise('implicit priority Stop asserted during second owner read',false,0,null,true,
   null,{onLocalRead:(n,store)=>{if(n===2)store.skipeonStopPriorityIntentV1={nonce:'second'};}});
 await exercise('explicit priority Stop asserted during emergency session read',false,0,null,false,
   null,{onSessionRead:(n,store)=>{if(n===1)store.skipeonStopPriorityIntentV1={nonce:'session'};}});
 await exercise('positive explicit review with priority and session null',false,1);
 await exercise('positive implicit review with priority and session null',false,1,null,true);
 const failing=results.filter(x=>!x.passed);
 const obj={schema:'QA1479-dual-stop-priority-session-held-review-33-source-cases-v1',
 sourceSHA256,passing:results.length-failing.length,failing:failing.length,
 cases:results,authenticatedSends:0,release:'BLOCKED'};
 fs.writeFileSync(receipt,JSON.stringify(obj,null,2)+'\n');
 for(const row of results)console.log(row.passed?'PASS':'FAIL',row.name,row.reviewCalls,row.reason||'');
 console.log('TOTAL',obj.passing,obj.failing);
 if(failing.length)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1;});
