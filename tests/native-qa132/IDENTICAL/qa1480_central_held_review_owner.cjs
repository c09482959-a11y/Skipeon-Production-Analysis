'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const file=process.argv[2],out=process.argv[3],raw=fs.readFileSync(file,'utf8'),
sha=crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').toUpperCase();
const start='async function retainExpiredIntentForReview(s) {';
const a=raw.indexOf(start),b=raw.indexOf('\n}\n',a+start.length);
assert(a>=0&&b>a,'exact central review source missing');
const real=raw.slice(a,b+3);
const results=[];
async function exercise(name,expect,options={}){
 const reason='Possible submission retained; observing original conversation only. No further Send is permitted.';
 const held=options.held!==false;
 const s={status:'RUNNING',phase:'SUBMITTING',runEpoch:'owner-epoch',
  queue:['unconfirmed','untouched-tail'],currentMessage:'unconfirmed',
  acknowledgementReviewHold:held,requiresReview:held,recoveryReason:held?reason:null,
  submissionClickLatchedAt:100,unresolvedSubmissions:[]};
 const store={automationState:structuredClone(s),automationRunEpoch:'owner-epoch',
  automationUserStop:false,skipeonStopPriorityIntentV1:null};
 const session={skipeonStopRecoveryFenceV1:null};
 if(options.missingStop)delete store.automationUserStop;
 if(options.stop)store.automationUserStop=true;
 if(options.missingPriority)delete store.skipeonStopPriorityIntentV1;
 if(options.priority)store.skipeonStopPriorityIntentV1={nonce:'new-stop'};
 if(options.missingSession)delete session.skipeonStopRecoveryFenceV1;
 if(options.emergency)session.skipeonStopRecoveryFenceV1={nonce:'urgent-stop'};
 if(options.foreignEpoch)store.automationRunEpoch='other-epoch';
 if(options.changedTail)store.automationState.queue[1]='foreign';
 if(options.missingOwner)delete store.automationState;
 // Legitimate precommit delivery observation may add evidence in memory
 // while the exact saved queue, tab, epoch and current prompt remain owned.
 if(options.precommitMetadata)s.submissionClickSawBusy=true;
 if(options.differentTab)store.automationState.tabId=99;
 if(options.differentPrompt)store.automationState.currentMessage='foreign-prompt';
 let localReads=0,sessionReads=0,persists=0;
 const ctx={Object,Array,JSON,Boolean,Number,Set,
  AUTOMATION_STATE_KEY:'automationState',
  AUTOMATION_STOP_KEY:'automationUserStop',
  AUTOMATION_EPOCH_KEY:'automationRunEpoch',
  recoveryOwnerFence:()=>()=>true,
  expiredUnattributedIntent:()=>false,
  durableStateFingerprint:value=>JSON.stringify(value),
  sameDurableSerializedOwners:(a,b)=>a===b,
  chrome:{storage:{
   local:{get:async keys=>{
    localReads++;
    const captured=Object.fromEntries(keys.filter(k=>Object.hasOwn(store,k))
      .map(k=>[k,structuredClone(store[k])]));
    if(localReads===1&&options.afterFirstRead)options.afterFirstRead(store,session);
    if(localReads===2&&options.afterSecondRead)options.afterSecondRead(store,session);
    return captured;
   }},
   session:{get:async key=>{
    sessionReads++;
    const captured=Object.fromEntries([key].filter(k=>Object.hasOwn(session,k))
      .map(k=>[k,structuredClone(session[k])]));
    if(options.onSessionRead)options.onSessionRead(store,session);
    return captured;
   }}
  }},
  persistState:async next=>{
   persists++;
   store.automationState=structuredClone(next);
   if(options.afterPersist)options.afterPersist(store,session);
   return true;
  }
 };
 if(options.noSessionApi)delete ctx.chrome.storage.session;
 try {
  vm.runInNewContext(real+';globalThis.review=retainExpiredIntentForReview;',ctx,
   {filename:'qa1480-source-exact-central-review.js'});
  const result=await ctx.review(s);
  assert.equal(result,expect,name+' decision');
  assert.equal(persists,options.afterPersist?1:expect&&held?0:expect?1:0,name+' persistence');
  if(!expect)assert.equal(s.acknowledgementReviewHold,held,name+' memory unchanged');
  results.push({name,passed:true,retained:result,persists,localReads,sessionReads});
 }catch(e){
  results.push({name,passed:false,reason:String(e).slice(0,340),persists,localReads,sessionReads});
 }
}
(async()=>{
 await exercise('already-held unchanged owner remains reviewable',true);
 await exercise('fresh held-review durable adoption remains possible',true,{held:false});
 await exercise('fresh precommit metadata may still be persisted under same bound queue and epoch',
   true,{held:false,precommitMetadata:true});
 await exercise('fresh review rejects competing durable physical tab',false,
   {held:false,differentTab:true});
 await exercise('fresh review rejects competing durable prompt owner',false,
   {held:false,differentPrompt:true});
 await exercise('already-held review rejected when durable Stop true',false,{stop:true});
 await exercise('already-held review rejected when Stop missing',false,{missingStop:true});
 await exercise('already-held review rejected when priority Stop active',false,{priority:true});
 await exercise('already-held review rejected when priority key missing',false,{missingPriority:true});
 await exercise('already-held review rejected when emergency Stop active',false,{emergency:true});
 await exercise('already-held review rejected when emergency key missing',false,{missingSession:true});
 await exercise('already-held review rejected when emergency API missing',false,{noSessionApi:true});
 await exercise('already-held review rejected when durable epoch superseded',false,{foreignEpoch:true});
 await exercise('already-held review rejected when queue tail replaced',false,{changedTail:true});
 await exercise('already-held review rejected when canonical owner missing',false,{missingOwner:true});
 await exercise('already-held review rejected when Stop published during first local read',
   false,{afterFirstRead:store=>{store.automationUserStop=true;}});
 await exercise('already-held review rejected when priority Stop published during second local read',
   false,{afterSecondRead:store=>{store.skipeonStopPriorityIntentV1={nonce:'new'};}});
 await exercise('already-held review rejected when session Stop published before session response',
   false,{onSessionRead:(store,session)=>{session.skipeonStopRecoveryFenceV1={nonce:'new'};}});
 await exercise('already-held review rejected when Stop published during session read',
   false,{onSessionRead:store=>{store.automationUserStop=true;}});
 await exercise('fresh durable commit rejects Stop arriving during persistState',
   false,{held:false,afterPersist:store=>{store.automationUserStop=true;}});
 await exercise('fresh durable commit rejects priority Stop arriving during persistState',
   false,{held:false,afterPersist:store=>{store.skipeonStopPriorityIntentV1={nonce:'late'};}});
 const pass=results.filter(z=>z.passed),fail=results.filter(z=>!z.passed);
 for(const z of results)console.log(z.passed?'PASS':'FAIL',z.name,z.reason||'');
 const data={schema:'QA1480-central-retainExpiredIntentForReview-21-source-bound-precommit-sensitive-cases-v1',
   sourceSHA256:sha,passing:pass.length,failing:fail.length,cases:results,
   authenticatedSends:0,release:'BLOCKED'};
 fs.writeFileSync(out,JSON.stringify(data,null,2)+'\n');
 console.log('TOTAL',pass.length,fail.length);
 if(fail.length)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=2});
