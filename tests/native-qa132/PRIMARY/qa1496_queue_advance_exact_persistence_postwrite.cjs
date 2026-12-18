'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const sourcePath=process.argv[2],receiptPath=process.argv[3];
const bytes=fs.readFileSync(sourcePath),s=bytes.toString('utf8'),sha=crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase();
function extract(start,end){
 const a=s.indexOf(start),b=s.indexOf(end,a+start.length);
 assert(a>=0&&b>a,'missing source marker '+start);return s.slice(a,b);
}
const exact=extract('async function exactReadyPostwriteOwner(next, stillOwned) {',
 '\n}\n\nasync function recordBusyReadyObservation(')+'\n}';
const persist=extract('async function persistState(state, running = true',
 '\n}\n\nlet offscreenCreating')+'\n}';
const fingerprint=extract('function durableStateFingerprint(state, running) {',
 '\n}\n\n// Native Chrome storage')+'\n}';
const comparator=extract('function sameDurableSerializedOwners(left, right) {',
 '\n}\n\n// Normalize developer')+'\n}';
const updatePhase=extract('function updateFencePhase(record) {',
 '\n}\nfunction updateFenceBlocksAdmission')+'\n}';
const queueCommit=extract('async function commitNextQueuedOccurrence(', '\n}\n\nasync function deferUnconfirmedSubmission(');
const cases=[];
async function check(name,shouldAccept,opts={}){
 const old={status:'RUNNING',phase:'READY',runEpoch:'owner-1496',tabId:84,targetUrl:'https://chatgpt.com/c/owner',
  queue:['finished','unsent-next'],currentMessage:'finished',sendAttempt:1,unresolvedSubmissions:[]};
 const next={...old,queue:['unsent-next'],currentMessage:null,sendAttempt:0};
 const local={automationState:structuredClone(old),automationRunEpoch:old.runEpoch,
   automationUserStop:false,skipeonStopPriorityIntentV1:null,isRunning:true};
 const session={skipeonStopRecoveryFenceV1:null};
 if(opts.noPriority)delete local.skipeonStopPriorityIntentV1;
 if(opts.noSession)delete session.skipeonStopRecoveryFenceV1;
 let reads=0,sreads=0,writes=0;
 const ctx={Object,JSON,Array,Boolean,Number,Date,Set,Map,structuredClone,console,
   AUTOMATION_STATE_KEY:'automationState',AUTOMATION_STOP_KEY:'automationUserStop',
   AUTOMATION_EPOCH_KEY:'automationRunEpoch',
   lastStateFingerprint:JSON.stringify([true,old]),
   lastStateWrittenAt:0,TRANSIENT_STATE_WRITE_INTERVAL_MS:5000,
   redundantMessageCacheRemoved:true,lastPersistenceGate:null,
   serializedStorageMutation:async f=>f(),
   chrome:{storage:{
    local:{
      get:async keys=>{
        reads++;
        const image=Object.fromEntries(keys.filter(k=>Object.hasOwn(local,k)).map(k=>[k,structuredClone(local[k])]));
        if(opts.afterLocal)opts.afterLocal(local,session,reads);
        return image;
      },
      set:async rec=>{writes++;for(const [k,v] of Object.entries(rec))local[k]=structuredClone(v); if(opts.afterSet)opts.afterSet(local,session);},
      remove:async key=>{delete local[key];}
    },
    session:{get:async k=>{
      sreads++;
      const image=Object.fromEntries([k].filter(x=>Object.hasOwn(session,x)).map(x=>[x,structuredClone(session[x])]));
      if(opts.afterSession)opts.afterSession(local,session,sreads);
      return image;
    }}
   }}
 };
 if(opts.noSessionAPI)delete ctx.chrome.storage.session;
 try{
  vm.runInNewContext(fingerprint+'\n'+comparator+'\n'+updatePhase+'\n'+exact+'\n'+persist+
    '\nglobalThis.checkQueueAdvance=async obj=>persistState(obj,true,true);\n',ctx);
  const accepted=await ctx.checkQueueAdvance(next);
  assert.equal(accepted,shouldAccept,'source-exact serialized canonical queue advance must deny revoked stop owner');
  assert.equal(writes,1,'must execute exactly one underlying durable storage.set');
  if(shouldAccept){assert.equal(local.automationState.queue.length,1);}
  cases.push({name,pass:true,reads,sreads,writes});
 }catch(e){cases.push({name,pass:false,error:String(e).slice(0,470),reads,sreads,writes});}
}
(async()=>{
 await check('matching persisted epoch Stop priority and session owner accepts queue advance',true);
 await check('manual Stop after final local postwrite image rejects',false,
  {afterLocal:(l,s,n)=>{if(n===2)l.automationUserStop=true;}});
 await check('priority Stop after final local postwrite image rejects',false,
  {afterLocal:(l,s,n)=>{if(n===2)l.skipeonStopPriorityIntentV1={nonce:'stop'};}});
 await check('emergency session Stop after final local postwrite image rejects',false,
  {afterLocal:(l,s,n)=>{if(n===2)s.skipeonStopRecoveryFenceV1={nonce:'emergency'};}});
 await check('successor epoch after final local postwrite image rejects',false,
  {afterLocal:(l,s,n)=>{if(n===2)l.automationRunEpoch='successor';}});
 await check('different queue owner after final local postwrite image rejects',false,
  {afterLocal:(l,s,n)=>{if(n===2)l.automationState.queue[0]='replacement';}});
 await check('missing explicit priority Stop null tombstone rejects queue advance',false,{noPriority:true});
 await check('missing explicit session Stop null tombstone rejects queue advance',false,{noSession:true});
 await check('session Stop API unavailable rejects queue advance',false,{noSessionAPI:true});
 await check('late priority Stop while first full local owner read resolves rejects',false,
  {afterLocal:(l,s,n)=>{if(n===3)l.skipeonStopPriorityIntentV1={nonce:'late-priority'};}});
 await check('late session Stop after first session snapshot rejects',false,
  {afterSession:(l,s,n)=>{if(n===1)s.skipeonStopRecoveryFenceV1={nonce:'late-session'};}});
 await check('final emergency Stop while final local owner snapshot pending rejects',false,
  {afterLocal:(l,s,n)=>{if(n===5)s.skipeonStopRecoveryFenceV1={nonce:'final-session'};}});
 const passing=cases.filter(x=>x.pass).length,failing=cases.length-passing;
 const result={schema:'QA1496-source-exact-native-persistState-final-queue-advance-owner-v1',
  sourceSHA256:sha,passing,failing,cases,newAuthenticatedSends:0,
  sourceBindings:{queueWriterUsesStrictFlag:/persistState\(next, true, true\)/.test(queueCommit),
   storageWriterDeclaresStrictFlag:/async function persistState\(state, running = true, queueAdvanceRequiresStopProof = false\)/.test(persist)}};
 fs.writeFileSync(receiptPath,JSON.stringify(result,null,2)+'\n');
 for(const c of cases)console.log(c.pass?'PASS':'FAIL',c.name,c.error||'');
 console.log('RESULT',passing,failing);
 if(failing)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=2});
