'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto');
const source=process.argv[2],out=process.argv[3];
const text=fs.readFileSync(source,'utf8');
const sourceSHA256=crypto.createHash('sha256').update(fs.readFileSync(source)).digest('hex').toUpperCase();
function extract(start,end){
 let a=text.indexOf(start);assert(a>=0,'missing '+start);
 let b=text.indexOf(end,a+start.length);assert(b>a,'missing end '+end);
 return text.slice(a,b);
}
const binding=extract('    const sameDurableBindingOwner = (stored, current, ignored) => {',
 '\n    };\n\n    const reconcileReservedTabWhileLocked')+'\n    };';
const reconcile=extract('    const reconcileReservedTabWhileLocked = async () => {',
 '\n    };\n\n    // Recover a lost tab')+'\n    };';
const helper=extract('async function exactReadyPostwriteOwner(next, stillOwned) {',
 '\n}\n\nasync function recordBusyReadyObservation')+'\n}';
const cases=[];
async function test(mode,name,shouldAdopt,options={}){
 const chat='https://chatgpt.com/c/owned';
 const pending={receiptNonce:'123e4567-e89b-42d3-a456-426614174000',
  runEpoch:'run-17',originalTabId:41,targetUrl:chat,preparedAt:88};
 const state={status:'RUNNING',phase:'READY',runEpoch:'run-17',
  tabId:41,targetUrl:chat,queue:['next prompt','protected tail'],
  tabRecreationPending:pending,recoveryReason:'prior durable reason',sendAttempt:0};
 const original=JSON.stringify(state);
 const local={automationState:structuredClone(state),automationRunEpoch:'run-17',
  automationUserStop:false,skipeonStopPriorityIntentV1:null};
 const session={'skipeon-tab-recreation-physical-receipt-v1':{
   runEpoch:'run-17',reservationNonce:pending.receiptNonce,originalTabId:41,
   targetUrl:chat,preparedAt:88,createdTabId:92,windowId:2},
   skipeonStopRecoveryFenceV1:null};
 if(options.priorityMissing)delete local.skipeonStopPriorityIntentV1;
 if(options.emergencyMissing)delete session.skipeonStopRecoveryFenceV1;
 let writes=0,localReads=0,sessionReads=0,lockedTabId=null;
 const physical={id:92,windowId:2,url:chat,pendingUrl:null,incognito:false};
 const ctx={Object,Array,Boolean,Number,Math,JSON,Date,Set,RegExp,Error,TypeError,
  state,tabReceiptKey:'skipeon-tab-recreation-physical-receipt-v1',
  recoveryOwnerFence:()=>()=>true,
  durableStateFingerprint:(x,r)=>JSON.stringify([Boolean(r),x]),
  sameDurableSerializedOwners:(a,b)=>a===b,
  independentlyConfirmClosedTab:async()=>true,
  readAutomationTabWithDeadline:async()=>{
   if(mode==='retire')throw Error('No tab with id: 92');
   return structuredClone(physical);
  },
  normalizeChatTargetUrl:x=>x,
  AUTOMATION_STATE_KEY:'automationState',
  AUTOMATION_STOP_KEY:'automationUserStop',
  AUTOMATION_EPOCH_KEY:'automationRunEpoch',
  lockedTabId,
  persistState:async next=>{
   writes++;
   local.automationState=structuredClone(next);
   if(options.afterPersist)options.afterPersist(local,session);
   return true;
  },
  chrome:{storage:{
   local:{get:async keys=>{
    localReads++;
    const ks=Array.isArray(keys)?keys:[keys];
    const result=Object.fromEntries(ks.filter(k=>Object.hasOwn(local,k))
      .map(k=>[k,structuredClone(local[k])]));
    if(options.afterLocalRead)options.afterLocalRead(local,session,localReads);
    return result;
   }},
   session:{get:async key=>{
    sessionReads++;
    const ks=Array.isArray(key)?key:[key];
    const result=Object.fromEntries(ks.filter(k=>Object.hasOwn(session,k))
     .map(k=>[k,structuredClone(session[k])]));
    if(options.afterSessionRead)options.afterSessionRead(local,session,sessionReads);
    return result;
   }}
  }}
 };
 if(options.noSessionApi)delete ctx.chrome.storage.session;
 try{
  vm.runInNewContext(helper+';'+binding+';'+reconcile+
   '\nglobalThis.reconcile=()=>reconcileReservedTabWhileLocked();',ctx);
  const actual=await ctx.reconcile();
  if(shouldAdopt){
    assert.equal(writes,1,name+' should persist once');
    if(mode==='retire'){
      assert.equal(actual,null,name+' retired receipt returns no tab');
      assert.equal(state.tabRecreationPending,null,name+' retired receipt');
      assert.equal(state.tabId,41,name+' no fake tab binding');
    }else{
      assert.equal(actual?.id,92,name+' adopted exact physical tab');
      assert.equal(state.tabId,92,name+' adopted exact physical ID');
      assert.equal(ctx.lockedTabId,92,name+' installed new exact active binding');
      assert.equal(state.tabRecreationPending,null);
    }
  }else{
    assert.equal(actual,null,name+' revoked owner aborts');
    assert.equal(JSON.stringify(state),original,name+' never adopts revoked state');
    assert.equal(ctx.lockedTabId,null,name+' no new tab activation');
    if(!options.noSessionApi)assert.equal(writes,1,name+' durable write happened before revocation check');
  }
  cases.push({mode,name,passed:true,writes,localReads,sessionReads});
 }catch(error){cases.push({mode,name,passed:false,
  error:String(error).slice(0,380),writes,localReads,sessionReads});}
}
async function runMode(mode){
 const go=(name,ok,opts)=>test(mode,name,ok,opts);
 await go('ordinary exact physical tab reconciliation uses verified canonical owner',true);
 await go('independent Manual Stop arrives after canonical binding write',false,
  {afterPersist:l=>{l.automationUserStop=true}});
 await go('independent priority Stop arrives after canonical binding write',false,
  {afterPersist:l=>{l.skipeonStopPriorityIntentV1={nonce:'p'}}});
 await go('independent session Stop arrives after canonical binding write',false,
  {afterPersist:(l,s)=>{s.skipeonStopRecoveryFenceV1={nonce:'s'}}});
 await go('successor run epoch published after canonical binding write',false,
  {afterPersist:l=>{l.automationRunEpoch='successor'}});
 await go('canonical pending tail mutated after binding write',false,
  {afterPersist:l=>{l.automationState.queue[1]='replaced'}});
 await go('missing priority intent tombstone fails closed',false,{priorityMissing:true});
 await go('missing emergency Stop tombstone fails closed',false,{emergencyMissing:true});
 await go('unavailable emergency Stop session API fails closed',false,{noSessionApi:true});
 await go('late priority Stop after initial local owner read fails closed',false,{
  afterLocalRead:(l,s,n)=>{if(n===1)l.skipeonStopPriorityIntentV1={nonce:'late'}}});
 await go('late session Stop after first session receipt read fails closed',false,{
  afterSessionRead:(l,s,n)=>{if(n===1)s.skipeonStopRecoveryFenceV1={nonce:'late'}}});
}
(async()=>{
 await runMode('bind');await runMode('retire');
 const passing=cases.filter(x=>x.passed).length,failing=cases.length-passing;
 const receipt={schema:'QA1487-exact-source-receipted-tab-bind-and-retire-postwrite-owner-22-cases-v1',
   sourceSHA256,passing,failing,cases,newAuthenticatedSends:0,release:'BLOCKED'};
 fs.writeFileSync(out,JSON.stringify(receipt,null,2)+'\n');
 for(const x of cases)console.log(x.passed?'PASS':'FAIL',x.mode,x.name,x.error||'');
 console.log('TOTAL',passing,failing);
 if(failing)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=2});
