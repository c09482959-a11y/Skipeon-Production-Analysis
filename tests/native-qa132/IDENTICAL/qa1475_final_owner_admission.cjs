 'use strict';
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const file=process.argv[2],receipt=process.argv[3];
const code=fs.readFileSync(file,'utf8').replace(/\r\n/g,'\n');
const sourceSha=crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').toUpperCase();
const part=(start,end)=>{
 const a=code.indexOf(start),b=code.indexOf(end,a+start.length);
 assert(a>=0&&b>a,'Missing real-source fragment '+start+' / '+end);
 return code.slice(a,b);
};
const durable=part('function durableStateFingerprint(', '\n}\n')+'\n}';
const comparator=part('function sameDurableSerializedOwners(', '\n}\n')+'\n}';
const ownerCompare=part('    const sameDurableBindingOwner = (stored, current, ignored) => {',
                           '\n    const reconcileReservedTabWhileLocked = async () => {');
const target=part('    const syncBindingFromStorage = async () => {',
                  '\n    const getBoundTab = async () => {');
const tests=[],deep=x=>x===undefined?undefined:structuredClone(x);
async function test(name,when,expected){
 let reads=0;
 const initial={status:'RUNNING',runEpoch:'epoch',tabId:41,
   targetUrl:'https://chatgpt.com/c/exact',queue:['prompt-A','prompt-B'],
   phase:'READY',sendAttempt:0,unresolvedSubmissions:[]};
 const durableState={...deep(initial),tabId:92};
 let backend={automationState:durableState,
              automationUserStop:false,automationRunEpoch:'epoch'};
 const sessionRecords={skipeonStopRecoveryFenceV1:null};
 const chrome={storage:{local:{
   get:async keys=>{
     reads++;
     const requested=typeof keys==='string'?[keys]:keys;
     const snapshot=Object.fromEntries(requested.map(k=>[k,deep(backend[k])]));
     if(reads===1&&when)when(backend,sessionRecords);
     if(requested.includes('automationState') && reads===4 &&
        sessionRecords.__postFinalLocalMutation &&
        !sessionRecords.__postFinalLocalInjected){
        sessionRecords.__postFinalLocalInjected=true;
        sessionRecords.__postFinalLocalMutation(backend,sessionRecords);
     }
     if(requested.includes('skipeonStopPriorityIntentV1') &&
         sessionRecords.__lateFenceAtPriority){
       sessionRecords.skipeonStopRecoveryFenceV1={nonce:'priority-race-stop'};
     }
     return snapshot;
   }
 },session:{
   get:async keys=>{
     if(sessionRecords.__failSessionRead)throw Error('session unavailable');
     const requested=typeof keys==='string'?[keys]:keys;
     return Object.fromEntries(requested
       .filter(k=>Object.hasOwn(sessionRecords,k))
       .map(k=>[k,deep(sessionRecords[k])]));
   }
 }}}; 
 const ctx={chrome,console,JSON,Set,Object,Array,Boolean,Number,Math};
 const harness=[
 durable,comparator,
 'const state='+JSON.stringify(initial)+';',
 'let isRunning=true,lockedTabId=41;',
 "const AUTOMATION_STATE_KEY='automationState', AUTOMATION_STOP_KEY='automationUserStop', AUTOMATION_EPOCH_KEY='automationRunEpoch';",
 'const normalizeChatTargetUrl=v=>v;',
 "const recoveryOwnerFence=state=>()=>isRunning&&state.status==='RUNNING'&&state.runEpoch==='epoch';",
 'let invocationOwner=recoveryOwnerFence(state);',
 'let invocationSnapshot=durableStateFingerprint(state,true);',
 'let invocationPending=state.tabRecreationPending;',
 'const stillInvocationOwner=()=>invocationOwner()&&state.tabRecreationPending===invocationPending&&durableStateFingerprint(state,true)===invocationSnapshot;',
 'const rebindAuthorizedInvocation=()=>{invocationOwner=recoveryOwnerFence(state);invocationSnapshot=durableStateFingerprint(state,true);invocationPending=state.tabRecreationPending;return stillInvocationOwner();};',
 ownerCompare,target,
 'globalThis.invoke=syncBindingFromStorage;',
 'globalThis.result=()=>({tabId:state.tabId,lockedTabId,targetUrl:state.targetUrl,queue:state.queue,status:state.status});'
 ].join('\n');
 try {
   vm.runInNewContext(harness,ctx,{filename:'source-bound-rebind.js'});
   const changed=await ctx.invoke(),state=ctx.result();
   assert.equal(changed,expected,name+': rebind disposition');
   assert.equal(state.tabId,expected?92:41,name+': stale tab forbidden');
   assert.equal(state.lockedTabId,expected?92:41,name+': stale active binding forbidden');
   assert.equal(state.queue.join('|'),'prompt-A|prompt-B');
   assert(reads>=1);
   tests.push({name,pass:true,reads,changed});
 } catch(e){
   tests.push({name,pass:false,reads,reason:String(e).slice(0,260)});
 }
}
(async()=>{
 await test('valid same-owner successor tab from durable storage',null,true);
 await test('emergency Stop after first local snapshot',store=>{store.automationUserStop=true;},false);
 await test('durable epoch switched after first local snapshot',store=>{store.automationRunEpoch='successor-epoch';},false);
 await test('queue tail replaced after first local snapshot',store=>{store.automationState.queue[1]='foreign';},false);
 await test('unknown durable Stop bit is NOT proof of no Stop',
   store=>{delete store.automationUserStop;},false);
 await test('new emergency session Stop published during local owner read',
   (store,session)=>{session.skipeonStopRecoveryFenceV1={nonce:'late-stop'};},false);
 await test('unknown missing session Stop tombstone is not owner proof',
   (store,session)=>{delete session.skipeonStopRecoveryFenceV1;},false);
 await test('independent Stop priority nonce after owner snapshot revokes rebind',
   (store,session)=>{store.skipeonStopPriorityIntentV1=
     {schema:'skipeon-stop-priority-intent-v1',recordedAt:Date.now(),nonce:'late-priority'};},false);
 await test('malformed independent Stop priority blocks tab rebinding',
   (store,session)=>{store.skipeonStopPriorityIntentV1={nonce:'incomplete'};},false);
 await test('session Stop written during asynchronous priority read revokes rebind',
   (store,session)=>{session.__lateFenceAtPriority=true;},false);
 await test('session storage read failure must fail closed',
   (store,session)=>{session.__failSessionRead=true;},false);
 await test('emergency Stop published at final local owner read',
   (store,session)=>{session.__postFinalLocalMutation=(s,e)=>{
     e.skipeonStopRecoveryFenceV1={nonce:'late-stop-final-local'};
   };},false);
 await test('Stop priority nonce changed at final local owner read',
   (store,session)=>{session.__postFinalLocalMutation=(s,e)=>{
     s.skipeonStopPriorityIntentV1={
       schema:'skipeon-stop-priority-intent-v1',
       recordedAt:Date.now(),nonce:'final-read-priority'};
   };},false);
 await test('queue tail changed at final local owner read',
   (store,session)=>{session.__postFinalLocalMutation=(s,e)=>{
     s.automationState.queue[1]='other-owner';
   };},false);
 await test('durable Stop bit changed at final local owner read',
   (store,session)=>{session.__postFinalLocalMutation=(s,e)=>{
     s.automationUserStop=true;
   };},false);
 const fail=tests.filter(x=>!x.pass);
 const out={schema:'QA1475-source-bound-post-final-local-owner-rebinding-15-case-v1',
  sourceSHA256:sourceSha,passing:tests.length-fail.length,
  failing:fail.length,cases:tests,physicalSends:0,release:'BLOCKED'};
 fs.writeFileSync(receipt,JSON.stringify(out,null,2)+'\n');
 for(const t of tests)console.log((t.pass?'PASS':'FAIL'),t.name,t.reason||'');
 console.log('SUMMARY',out.passing,out.failing);
 if(fail.length)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1;});
