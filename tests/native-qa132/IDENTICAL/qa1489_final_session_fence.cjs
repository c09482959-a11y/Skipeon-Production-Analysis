'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto');
const source=process.argv[2],out=process.argv[3];
const s=fs.readFileSync(source,'utf8');
const sourceSHA256=crypto.createHash('sha256').update(fs.readFileSync(source)).digest('hex').toUpperCase();
function slice(a,b){const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert(i>=0&&j>i);return s.slice(i,j);}
const binding=slice('    const sameDurableBindingOwner = (stored, current, ignored) => {',
 '\n    };\n\n    const reconcileReservedTabWhileLocked')+'\n    };';
const reconcile=slice('    const reconcileReservedTabWhileLocked = async () => {',
 '\n    };\n\n    // Recover a lost tab')+'\n    };';
const helper=slice('async function exactReadyPostwriteOwner(next, stillOwned) {',
 '\n}\n\nasync function recordBusyReadyObservation')+'\n}';
const tests=[];
async function run(name,expected,opts={}){
 const target='https://chatgpt.com/c/owned';
 const pending={receiptNonce:'123e4567-e89b-42d3-a456-426614174000',
  runEpoch:'epoch-88',originalTabId:41,targetUrl:target,preparedAt:99};
 const state={status:'RUNNING',phase:'READY',runEpoch:'epoch-88',tabId:41,
  targetUrl:target,queue:['untouched-head','protected-tail'],sendAttempt:0,
  tabRecreationPending:pending,recoveryReason:'prepared pending physical receipt'};
 const original=JSON.stringify(state);
 const committed={...structuredClone(state),tabId:92,tabRecreationPending:null,
  recoveryReason:'Automatically recreated the original ChatGPT target tab.'};
 const local={automationState:structuredClone(committed),automationRunEpoch:'epoch-88',
  automationUserStop:false,skipeonStopPriorityIntentV1:null};
 const session={'skipeon-tab-recreation-physical-receipt-v1':{
  runEpoch:'epoch-88',reservationNonce:pending.receiptNonce,
  originalTabId:41,targetUrl:target,preparedAt:99,createdTabId:92,windowId:2},
  skipeonStopRecoveryFenceV1:null};
 if(opts.priorityMissing)delete local.skipeonStopPriorityIntentV1;
 if(opts.emergencyMissing)delete session.skipeonStopRecoveryFenceV1;
 let writes=0,localReads=0,sessionReads=0;
 const physical={id:92,windowId:2,url:target,pendingUrl:null,incognito:false};
 const ctx={Object,Array,Boolean,Number,Math,JSON,Date,Set,RegExp,Error,TypeError,
  state,tabReceiptKey:'skipeon-tab-recreation-physical-receipt-v1',
  recoveryOwnerFence:()=>()=>true,
  durableStateFingerprint:(v,r)=>JSON.stringify([Boolean(r),v]),
  sameDurableSerializedOwners:(a,b)=>a===b,
  independentlyConfirmClosedTab:async()=>true,
  readAutomationTabWithDeadline:async()=>structuredClone(physical),
  normalizeChatTargetUrl:x=>x,
  AUTOMATION_STATE_KEY:'automationState',AUTOMATION_STOP_KEY:'automationUserStop',
  AUTOMATION_EPOCH_KEY:'automationRunEpoch',lockedTabId:null,
  persistState:async()=>{writes++;throw Error('read-only reconciliation must not write');},
  chrome:{storage:{
   local:{get:async keys=>{
    localReads++;const list=Array.isArray(keys)?keys:[keys];
    const result=Object.fromEntries(list.filter(k=>Object.hasOwn(local,k))
     .map(k=>[k,structuredClone(local[k])]));
    if(opts.afterLocalRead)opts.afterLocalRead(local,session,localReads);
    return result;
   }},
   session:{get:async key=>{
    sessionReads++;const list=Array.isArray(key)?key:[key];
    const result=Object.fromEntries(list.filter(k=>Object.hasOwn(session,k))
     .map(k=>[k,structuredClone(session[k])]));
    if(opts.afterSessionRead)opts.afterSessionRead(local,session,sessionReads);
    return result;
   }}
  }}
 };
 if(opts.noSessionAPI)delete ctx.chrome.storage.session;
 try{
  vm.runInNewContext(helper+';'+binding+';'+reconcile+
   '\nglobalThis.reconcile=()=>reconcileReservedTabWhileLocked();',ctx);
  const actual=await ctx.reconcile();
  assert.equal(writes,0,name+' read-only no persistence');
  if(expected){
   assert.equal(actual?.id,92,name+' exact receipt');
   assert.equal(ctx.lockedTabId,92,name+' active physical tab');
   assert.equal(state.tabId,92,name+' committed binding adopted');
   assert.equal(state.tabRecreationPending,null);
  }else{
   assert.equal(actual,null,name+' revoked owner aborts');
   assert.equal(JSON.stringify(state),original,name+' stale canonical not adopted');
   assert.equal(ctx.lockedTabId,null,name+' no stale active tab');
  }
  tests.push({name,passed:true,localReads,sessionReads,writes});
 }catch(error){tests.push({name,passed:false,error:String(error).slice(0,350),localReads,sessionReads,writes});}
}
(async()=>{
 await run('unchanged exact bound receipt can be read without rewriting',true);
 await run('Manual Stop after second canonical owner read rejects stale physical binding',false,{
  afterLocalRead:(l,s,n)=>{if(n===2)l.automationUserStop=true}});
 await run('priority Stop after second owner read rejects stale binding',false,{
  afterLocalRead:(l,s,n)=>{if(n===2)l.skipeonStopPriorityIntentV1={nonce:'stop'}}});
 await run('session emergency Stop after receipt read rejects stale binding',false,{
  afterSessionRead:(l,s,n)=>{if(n===1)s.skipeonStopRecoveryFenceV1={nonce:'stop'}}});
 await run('successor epoch after second owner read rejects stale binding',false,{
  afterLocalRead:(l,s,n)=>{if(n===2)l.automationRunEpoch='later'}});
 await run('changed canonical queued tail after second owner read rejects stale binding',false,{
  afterLocalRead:(l,s,n)=>{if(n===2)l.automationState.queue[1]='unrelated'}});
 await run('missing priority Stop tombstone rejects read-only binding',false,{priorityMissing:true});
 await run('missing emergency Stop tombstone rejects read-only binding',false,{emergencyMissing:true});
 await run('unavailable emergency session storage rejects read-only binding',false,{noSessionAPI:true});
 await run('priority Stop after first owner storage read refuses read-only binding',false,{
  afterLocalRead:(l,s,n)=>{if(n===1)l.skipeonStopPriorityIntentV1={nonce:'late'}}});
 await run('session Stop after first proof read refuses read-only binding',false,{
  afterSessionRead:(l,s,n)=>{if(n===1)s.skipeonStopRecoveryFenceV1={nonce:'late'}}});
 await run('session Stop published during final local owner read rejects already-bound tab adoption',false,{
  afterLocalRead:(l,s,n)=>{if(n===5)s.skipeonStopRecoveryFenceV1={nonce:'late-emergency-stop'}}});
 const passing=tests.filter(x=>x.passed).length,failing=tests.length-passing;
 const result={schema:'QA1488-source-exact-readonly-committed-tab-binding-late-Stop-owner-11-cases-v1',
  sourceSHA256,passing,failing,cases:tests,
  newAuthenticatedSends:0,release:'BLOCKED'};
 fs.writeFileSync(out,JSON.stringify(result,null,2)+'\n');
 for(const x of tests)console.log(x.passed?'PASS':'FAIL',x.name,x.error||'');
 console.log('TOTAL',passing,failing);
 if(failing)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=2});
