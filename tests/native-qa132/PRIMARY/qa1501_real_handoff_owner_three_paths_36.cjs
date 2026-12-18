'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const bytes=fs.readFileSync(process.argv[2]),src=bytes.toString('utf8'),out=process.argv[3];
const sourceSHA256=crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase();
function exact(name){
 const i=src.indexOf(name),j=src.indexOf('\n}\n',i)+2;
 assert(i>=0&&j>i,'actual source function missing '+name);return src.slice(i,j);
}
function fragment(begin,end){
 const a=src.indexOf(begin),b=src.indexOf(end,a+begin.length);
 assert(a>=0&&b>a,'source fragment cannot be located '+begin);
 const result=src.slice(a,b);assert(result.length<2200,'unreasonably broad source fragment');
 return result;
}
const actualHelpers=[
 exact('function durableStateFingerprint(state, running) {'),
 exact('function sameDurableSerializedOwners(left, right) {'),
 exact('async function exactReadyPostwriteOwner(next, stillOwned) {')
].join('\n');
const paths={
 provisional:fragment('            const stillPostCreateOwner = recoveryOwnerFence(state);',
  '        // A provisional tab binding must retain exact original-session').replace(/\n\s*}\s*$/, ''),
 missing:fragment('            const ownsMissingTabRetry = rolloverExactOwnerFence(state);',
  '            await sleep(1000);'),
 final:fragment('        const ownsFinalBoundTab = rolloverExactOwnerFence(state);',
  "        if (['PRODUCTION_TAB_FAILURE','HIGH_RENDERER_MEMORY'].includes(intent.reason))")
};
assert(/persistState\(pending, true(?:, true)?\)/.test(paths.provisional));
assert(/persistState\(retry, true(?:, true)?\)/.test(paths.missing));
assert(/persistState\(next, true(?:, true)?\)/.test(paths.final));
const cases=[];
async function run(pathName,name,options={}){
 let localReads=0,sessionReads=0,writes=0;
 const intent={sourceTabId:16,sourceUrl:'https://chatgpt.com/c/original',runEpoch:'epoch-1501',newTabId:82,
  tabCreationPending:null,creationReceiptNonce:'already-created'};
 const state={status:'RUNNING',phase:'READY',runEpoch:'epoch-1501',tabId:16,targetUrl:intent.sourceUrl,
  queue:['never-sent prompt one','never-sent prompt two'],sendAttempt:0,conversationRollover:{...intent}};
 const pending={...state,conversationRollover:{...intent,newTabId:82,newWindowId:5}};
 const retry={...state,conversationRollover:{...intent,newTabId:null}};
 const next={...state,tabId:82,targetUrl:'https://chatgpt.com/',conversationRollover:null};
 const before=JSON.stringify(state),initialLockedTabId=16;
 const local={automationRunEpoch:'epoch-1501',automationUserStop:false,
  skipeonStopPriorityIntentV1:null},session={skipeonStopRecoveryFenceV1:null};
 if(options.noPriority)delete local.skipeonStopPriorityIntentV1;
 if(options.noSession)delete session.skipeonStopRecoveryFenceV1;
 const ctx={Object,Array,Boolean,Date,JSON,Number,Math,
  state,pending,retry,next,newTabId:82,lockedTabId:initialLockedTabId,rolloverUncommittedTab:{key:'physical-created',tabId:82},
  AUTOMATION_STATE_KEY:'automationState',AUTOMATION_STOP_KEY:'automationUserStop',AUTOMATION_EPOCH_KEY:'automationRunEpoch',
  isRunning:true,controllerGeneration:1,
  recoveryOwnerFence:st=>()=>st.status==='RUNNING'&&st.runEpoch==='epoch-1501'&&st.queue[0]==='never-sent prompt one',
  rolloverExactOwnerFence:st=>()=>st.status==='RUNNING'&&st.runEpoch==='epoch-1501'&&st.queue[0]==='never-sent prompt one',
  chrome:{storage:{
   local:{get:async keys=>{
    localReads++;
    const obj=Object.fromEntries(keys.filter(k=>Object.hasOwn(local,k)).map(k=>[k,JSON.parse(JSON.stringify(local[k]))]));
    if(options.latePriority&&localReads===1)local.skipeonStopPriorityIntentV1={nonce:'late-priority'};
    if(options.lateSessionFinalLocal&&localReads===3)session.skipeonStopRecoveryFenceV1={nonce:'late-session'};
    return obj;
   }},
   session:{get:async key=>{
    sessionReads++;
    const obj=Object.fromEntries([key].filter(k=>Object.hasOwn(session,k)).map(k=>[k,JSON.parse(JSON.stringify(session[k]))]));
    if(options.lateSession&&sessionReads===1)session.skipeonStopRecoveryFenceV1={nonce:'late-session'};
    return obj;
   }}
  }},
  persistState:async (value,running,strict=false)=>{
    writes++;
    local.automationState=JSON.parse(JSON.stringify(value));
    if(options.manualStop)local.automationUserStop=true;
    if(options.priorityStop)local.skipeonStopPriorityIntentV1={nonce:'priority'};
    if(options.emergencyStop)session.skipeonStopRecoveryFenceV1={nonce:'session'};
    if(options.successorEpoch)local.automationRunEpoch='successor-epoch';
    if(options.changedQueue)local.automationState.queue[1]='another queued second prompt';
    if(options.sessionUnavailable)delete ctx.chrome.storage.session;
    return !strict||await ctx.qaTrueProof(value,()=>state.status==='RUNNING'&&state.runEpoch==='epoch-1501');
  }
 };
 const expect=!options.manualStop&&!options.priorityStop&&!options.emergencyStop&&!options.successorEpoch&&
  !options.changedQueue&&!options.noPriority&&!options.noSession&&!options.latePriority&&
  !options.lateSession&&!options.lateSessionFinalLocal&&!options.sessionUnavailable;
 try{
   const source=actualHelpers+'\nasync function qaTransition(){\n'+paths[pathName]+'\nreturn true;\n}\n'
     +'globalThis.qaTrueProof=exactReadyPostwriteOwner;globalThis.qaTransition=qaTransition;';
   vm.runInNewContext(source,ctx);
   const accepted=await ctx.qaTransition();
   assert.equal(Boolean(accepted),expect,'a revoked durable owner must not publish stale rollover tab state');
   if(!expect)assert.equal(JSON.stringify(state),before,'denied publication must not overwrite in-memory owner');
   if(expect){
    assert.equal(writes,1);assert.equal(localReads,3);assert.equal(sessionReads,3);
    if(pathName==='provisional')assert.equal(state.conversationRollover.newWindowId,5);
    if(pathName==='missing')assert.equal(state.conversationRollover.newTabId,null);
    if(pathName==='final'){assert.equal(state.tabId,82);assert.equal(ctx.lockedTabId,82);}
   }else{
    if(pathName==='final')assert.equal(ctx.lockedTabId,initialLockedTabId);
   }
   cases.push({path:pathName,name,passed:true,writes,localReads,sessionReads});
 }catch(e){
   cases.push({path:pathName,name,passed:false,error:String(e).slice(0,340),writes,localReads,sessionReads});
 }
}
(async()=>{
 const options=[
  ['exact owner safely accepts transition',{}],
  ['Manual Stop after durable persistence',{manualStop:true}],
  ['priority Stop after durable persistence',{priorityStop:true}],
  ['emergency session Stop after persistence',{emergencyStop:true}],
  ['successor epoch after persistence',{successorEpoch:true}],
  ['changed queued tail after persistence',{changedQueue:true}],
  ['missing priority Stop tombstone',{noPriority:true}],
  ['missing emergency Stop tombstone',{noSession:true}],
  ['late priority Stop after first storage read',{latePriority:true}],
  ['late session Stop after first read',{lateSession:true}],
  ['late session Stop on last local owner read',{lateSessionFinalLocal:true}],
  ['missing session Stop API',{sessionUnavailable:true}]
 ];
 for(const path of ['provisional','missing','final']){
  for(const [name,option] of options)await run(path,name,option);
 }
 const passing=cases.filter(x=>x.passed).length,failing=cases.length-passing;
 fs.writeFileSync(out,JSON.stringify({schema:'QA1501-3-actual-source-rollover-publish-handoffs-36-cases-v1',
   sourceSHA256,passing,failing,originalUnchangedSourceTransitions:Object.fromEntries(Object.entries(paths).map(([k,v])=>[k,v.includes('persistState('+({provisional:'pending, true',missing:'retry, true',final:'next, true'}[k])+')')])),cases,
   authenticatedSends:0,physicalCreates:0},null,2)+'\n');
 for(const c of cases)if(!c.passed)console.log('FAIL',c.path,c.name,c.error||'');
 console.log('RESULT',passing,failing);
 if(failing)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=2;});
