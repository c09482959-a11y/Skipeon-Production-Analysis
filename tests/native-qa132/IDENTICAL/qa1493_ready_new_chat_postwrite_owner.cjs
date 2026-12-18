'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto');
const src=process.argv[2],out=process.argv[3];
const bytes=fs.readFileSync(src),text=bytes.toString('utf8');
const sourceSHA256=crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase();
function cut(a,b){
 const i=text.indexOf(a),j=text.indexOf(b,i+a.length);
 assert(i>=0&&j>i,'required exact source markers '+a);
 return text.slice(i,j);
}
const snippet=cut("        if (!snapshot.conversationHasTurns && !snapshot.errorText) {",
                  "        // A prior committed command can time out without an assistant");
const helper=cut("async function exactReadyPostwriteOwner(next, stillOwned) {",
                 "\n}\n\nasync function recordBusyReadyObservation")+"\n}";
const cases=[];
async function test(name,shouldAccept,options={}){
 const state={status:'RUNNING',phase:'READY',runEpoch:'run-new-chat',
  tabId:84,targetUrl:'https://chatgpt.com/',
  queue:['unsent new chat head','unchanged tail'],readyWaitStartedAt:100,
  sendAttempt:0,unresolvedSubmissions:[]};
 const original=JSON.stringify(state);
 const snapshot={conversationHasTurns:false,errorText:null};
 const local={automationState:structuredClone(state),automationRunEpoch:state.runEpoch,
  automationUserStop:false,skipeonStopPriorityIntentV1:null};
 const session={skipeonStopRecoveryFenceV1:null};
 if(options.noPriority)delete local.skipeonStopPriorityIntentV1;
 if(options.noSessionFence)delete session.skipeonStopRecoveryFenceV1;
 let writes=0,localReads=0,sessionReads=0;
 const ctx={state,snapshot,Object,Boolean,JSON,
  AUTOMATION_STATE_KEY:'automationState',AUTOMATION_EPOCH_KEY:'automationRunEpoch',
  AUTOMATION_STOP_KEY:'automationUserStop',stillReadyOwner:()=>true,
  durableStateFingerprint:(s,r)=>JSON.stringify([Boolean(r),s]),
  sameDurableSerializedOwners:(a,b)=>a===b,
  clearRecovery:()=>{},
  persistState:async next=>{
    writes++;
    local.automationState=structuredClone(next);
    if(options.afterPersist)options.afterPersist(local,session);
    return true;
  },
  chrome:{storage:{
   local:{get:async keys=>{
    localReads++;
    const copy=Object.fromEntries(keys.filter(k=>Object.hasOwn(local,k))
       .map(k=>[k,structuredClone(local[k])]));
    if(options.afterLocalRead)options.afterLocalRead(local,session,localReads);
    return copy;
   }},
   session:{get:async key=>{
    sessionReads++;
    const copy=Object.fromEntries([key].filter(k=>Object.hasOwn(session,k))
       .map(k=>[k,structuredClone(session[k])]));
    if(options.afterSessionRead)options.afterSessionRead(local,session,sessionReads);
    return copy;
   }}
  }}
 };
 if(options.noSessionAPI)delete ctx.chrome.storage.session;
 try{
  vm.runInNewContext(helper+
   '\nglobalThis.qa1493=async function(){\n'+snippet+'\nreturn null;\n};',ctx);
  const result=await ctx.qa1493();
  if(shouldAccept){
   assert(result&&result.kind==='NEW_CHAT','eligible NEW_CHAT must still qualify');
   assert.equal(state.readyStableSignature,'NEW_CHAT');
  }else{
   assert.equal(result,null,'revoked physical Stop or owner must deny new-chat admission');
   assert.equal(JSON.stringify(state),original,'revoked owner cannot publish new-chat memory state');
  }
  assert.equal(writes,1,'one existing canonical persistence attempt');
  cases.push({name,pass:true,localReads,sessionReads,writes});
 }catch(e){cases.push({name,pass:false,error:String(e).slice(0,450),localReads,sessionReads,writes});}
}
(async()=>{
 await test('unchanged exact durable owner can accept empty virgin chat',true);
 await test('durable manual Stop during NEW_CHAT write blocks adoption',false,{afterPersist:l=>{l.automationUserStop=true}});
 await test('independent priority Stop during NEW_CHAT write blocks adoption',false,{afterPersist:l=>{l.skipeonStopPriorityIntentV1={nonce:'p'}}});
 await test('emergency session Stop during NEW_CHAT write blocks adoption',false,{afterPersist:(l,s)=>{s.skipeonStopRecoveryFenceV1={nonce:'e'}}});
 await test('successor run epoch during NEW_CHAT write blocks adoption',false,{afterPersist:l=>{l.automationRunEpoch='successor'}});
 await test('replaced queued tail during NEW_CHAT write blocks adoption',false,{afterPersist:l=>{l.automationState.queue[1]='replacement'}});
 await test('missing priority Stop null tombstone never grants NEW_CHAT',false,{noPriority:true});
 await test('missing session Stop null tombstone never grants NEW_CHAT',false,{noSessionFence:true});
 await test('unavailable session Stop API never grants NEW_CHAT',false,{noSessionAPI:true});
 await test('late priority Stop after first local owner read denies NEW_CHAT',false,
  {afterLocalRead:(l,s,n)=>{if(n===1)l.skipeonStopPriorityIntentV1={nonce:'late-priority'}}});
 await test('late session Stop after first session owner read denies NEW_CHAT',false,
  {afterSessionRead:(l,s,n)=>{if(n===1)s.skipeonStopRecoveryFenceV1={nonce:'late-session'}}});
 await test('late session Stop during final local owner read denies NEW_CHAT',false,
  {afterLocalRead:(l,s,n)=>{if(n===3)s.skipeonStopRecoveryFenceV1={nonce:'final-stop'}}});
 const passing=cases.filter(x=>x.pass).length,failing=cases.length-passing;
 const report={schema:'QA1493-exact-source-NEW_CHAT-ready-postwrite-adoption-stop-owner-12-cases-v1',
  sourceSHA256,passing,failing,cases,newAuthenticatedSends:0,terminalCredit:0};
 fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n');
 for(const c of cases)console.log(c.pass?'PASS':'FAIL',c.name,c.error||'');
 console.log('TOTAL',passing,failing);
 if(failing)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=2});
