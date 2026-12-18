'use strict';
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const sourcePath=process.argv[2],output=process.argv[3];
const input=fs.readFileSync(sourcePath),src=input.toString('utf8');
const sourceSHA256=crypto.createHash('sha256').update(input).digest('hex').toUpperCase();
const begin='                // The durable reservation may yield to Manual Stop or a';
const end='                // Chrome Create is a nontransactional physical side effect,';
const a=src.indexOf(begin),b=src.indexOf(end,a+begin.length);
assert(a>0&&b>a,'must find real exact physical Create reservation site');
const block=src.slice(a,b);
assert(block.includes('const created = await chrome.tabs.create(tabOptions);'));
assert(block.includes('!await persistState(held,true)')||block.includes('!await persistState(held,true,true)'));
const fn='async function runPhysicalCreate(){\n'+block+'\nreturn true;\n}\nglobalThis.runPhysicalCreate=runPhysicalCreate;';
const cases=[];
async function test(name,approve,options={}){
 const state={status:'RUNNING',phase:'READY',runEpoch:'run-1500',
   queue:['first exact unsent','second exact unsent'],
   conversationRollover:{sourceTabId:16,sourceUrl:'https://chatgpt.com/c/original',runEpoch:'run-1500'},
   tabId:16,targetUrl:'https://chatgpt.com/c/original',sendAttempt:0};
 const original=JSON.stringify(state);
 const intent=state.conversationRollover;
 const heldIntent={...intent,tabCreationPending:{receiptNonce:'nonce-1500',preparedAt:1}};
 const held={...state,conversationRollover:heldIntent};
 const local={automationRunEpoch:'run-1500',automationUserStop:false,
  skipeonStopPriorityIntentV1:null};
 const session={skipeonStopRecoveryFenceV1:null};
 if(options.omitPriority)delete local.skipeonStopPriorityIntentV1;
 if(options.omitSession)delete session.skipeonStopRecoveryFenceV1;
 let writes=0,creates=0,strict=false,localReads=0,sessionReads=0;
 let reservation=JSON.stringify(intent);
 const ctx={Object,Array,JSON,Date,Boolean,Math,Number,
  state,intent,heldIntent,held,tabOptions:{url:'https://chatgpt.com/',active:false},
  stillQueueDigestOwner:()=>true,
  recoveryOwnerFence:st=>()=>st.status==='RUNNING'&&st.runEpoch==='run-1500'&&st.queue.length===2,
  chrome:{tabs:{create:async()=>{creates++;return {id:71,windowId:2};}},
   storage:{
    local:{get:async keys=>{
      localReads++;
      let data=Object.fromEntries(keys.filter(k=>Object.hasOwn(local,k)).map(k=>[k,JSON.parse(JSON.stringify(local[k]))]));
      if(options.latePriority&&localReads===1)local.skipeonStopPriorityIntentV1={nonce:'late-priority'};
      if(options.lateSessionFinalLocal&&localReads===3)session.skipeonStopRecoveryFenceV1={nonce:'late-emergency'};
      return data;
    }},
    session:{get:async key=>{
      sessionReads++;
      const v=Object.fromEntries([key].filter(k=>Object.hasOwn(session,k)).map(k=>[k,JSON.parse(JSON.stringify(session[k]))]));
      if(options.lateSession&&sessionReads===1)session.skipeonStopRecoveryFenceV1={nonce:'late-session'};
      return v;
    }}
  }},
  AUTOMATION_STATE_KEY:'automationState',AUTOMATION_STOP_KEY:'automationUserStop',AUTOMATION_EPOCH_KEY:'automationRunEpoch',
  exactReadyPostwriteOwner:async(next,owns)=>{
    if(!owns()||!ctx.chrome?.storage?.session?.get)return false;
    for(let i=0;i<3;i++){
      const l=await ctx.chrome.storage.local.get(['automationState','automationUserStop','automationRunEpoch','skipeonStopPriorityIntentV1']);
      const s=await ctx.chrome.storage.session.get('skipeonStopRecoveryFenceV1');
      if(!Object.hasOwn(l,'skipeonStopPriorityIntentV1')||l.skipeonStopPriorityIntentV1!==null||
         l.automationUserStop!==false||l.automationRunEpoch!=='run-1500'||
         JSON.stringify(l.automationState)!==JSON.stringify(next)||!Object.hasOwn(s,'skipeonStopRecoveryFenceV1')||
         s.skipeonStopRecoveryFenceV1!==null)return false;
    }
    return owns();
  },
  persistState:async (next,running,requireStrict=false)=>{
    writes++;
    strict=requireStrict===true;
    local.automationState=JSON.parse(JSON.stringify(next));
    if(options.manualStop)local.automationUserStop=true;
    if(options.priorityStop)local.skipeonStopPriorityIntentV1={nonce:'priority'};
    if(options.sessionStop)session.skipeonStopRecoveryFenceV1={nonce:'emergency'};
    if(options.successorEpoch)local.automationRunEpoch='successor-run';
    if(options.changedTail)local.automationState.queue[1]='modified queued prompt';
    return !strict||ctx.exactReadyPostwriteOwner(next,()=>state.runEpoch==='run-1500'&&state.status==='RUNNING');
  }
 };
 if(options.noSessionAPI)delete ctx.chrome.storage.session;
 try{
   vm.runInNewContext(fn,ctx);
   const result=await ctx.runPhysicalCreate();
   assert.equal(Boolean(result),approve,'physical Create must reject stale durable owner');
   assert.equal(creates,approve?1:0,'a revoked Stop may not physically create a new ChatGPT tab');
   assert.equal(strict,true,'source must request independent final Stop proof before browser Create');
   if(!approve)assert.equal(JSON.stringify(state),original,'revoked durable owner cannot adopt in-memory reservation');
   if(approve){
     assert.equal(writes,1);
     assert.equal(localReads,7);assert.equal(sessionReads,7);
   }
   cases.push({name,passed:true,creates,strict,localReads,sessionReads});
 }catch(error){
   cases.push({name,passed:false,error:String(error).slice(0,370),creates,strict,localReads,sessionReads});
 }
}
(async()=>{
 await test('owned reservation permits exactly one physical tab create',true);
 await test('Manual Stop after reservation write prohibits physical Create',false,{manualStop:true});
 await test('local priority Stop after reservation write prohibits Create',false,{priorityStop:true});
 await test('emergency Stop after reservation write prohibits Create',false,{sessionStop:true});
 await test('successor epoch after reservation write prohibits Create',false,{successorEpoch:true});
 await test('modified queued tail after reservation write prohibits Create',false,{changedTail:true});
 await test('missing priority Stop tombstone prohibits Create',false,{omitPriority:true});
 await test('missing session emergency tombstone prohibits Create',false,{omitSession:true});
 await test('missing session Stop API prohibits Create',false,{noSessionAPI:true});
 await test('late priority Stop at first local read prohibits Create',false,{latePriority:true});
 await test('late session Stop at first session read prohibits Create',false,{lateSession:true});
 await test('late session Stop on final owner read prohibits Create',false,{lateSessionFinalLocal:true});
 const passing=cases.filter(x=>x.passed).length,failing=cases.length-passing;
 fs.writeFileSync(output,JSON.stringify({schema:'QA1500-exact-source-pre-Chrome-Create-durable-reservation-12-cases-v1',
 sourceSHA256,passing,failing,cases,strictSourceCall:block.includes('!await persistState(held,true,true)')},null,2)+'\n');
 for(const x of cases)console.log(x.passed?'PASS':'FAIL',x.name,x.error||'');
 if(failing)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=2});
