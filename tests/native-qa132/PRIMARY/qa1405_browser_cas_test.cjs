'use strict';
const fs=require('node:fs'),crypto=require('node:crypto'),
 vm=require('node:vm'),assert=require('node:assert/strict');
const source=process.argv[2],receipt=process.argv[3],prototype=process.argv[4];
assert(source&&receipt&&prototype);
const raw=fs.readFileSync(source,'utf8');
const sourceSHA256=crypto.createHash('sha256').update(fs.readFileSync(source)).digest('hex').toUpperCase();
const marker='// QA1379_NATIVE_QA132_BROWSER_WEBCRYPTO_START';
const end='// QA1379_NATIVE_QA132_BROWSER_WEBCRYPTO_END';
const begin=raw.indexOf(marker),finish=raw.indexOf(end,begin);
assert(begin===0&&finish>begin&&raw.includes('async function reserveNativeCAS'));
const moduleText=raw.slice(begin,finish+end.length);
const ref=require(prototype);
const deep=x=>structuredClone(x);
function fresh(){
 const guard={schema:'ARCHIVE_SOURCE_PRE_SEND_GUARD_V1',runEpoch:'run-1',
 sourceMessage:'original',sourceTabId:11,sourceUrl:'https://chatgpt.com/c/abc',
 sourceUserCount:0,sourceUserKeys:'[]',
 documentId:'document-original',clickLatchedAt:100};
 const original={runEpoch:'run-1',message:'original',replayAllowed:false,
 possibleSubmission:true,sourceTabId:11,sourceUrlAtSend:guard.sourceUrl,
 sourceClickIntentAt:100};
 const state={status:'RUNNING',phase:'READY',runEpoch:'run-1',
 cyclesCompleted:0,repeatSequence:['original','same','same'],
 queue:['same','same'],currentMessage:null,sendAttempt:0,
 submissionClickLatchedAt:null,submittedUserTurnCommitted:false,
 submittedUserTurnKey:null,archiveSourceGuard:guard,tabId:21,
 targetUrl:'https://chatgpt.com/',unresolvedSubmissions:[original],
 recentOccurrenceReceipts:[{id:'run-1/1/1',runEpoch:'run-1',
 cycle:1,ordinal:1,kind:'UNRESOLVED'}]};
 const p={reservationOnly:true,dispatchAuthorized:false,stop:false,
 priorityStop:null,runEpoch:'run-1',isRunning:true,tabId:21,windowId:2,
 documentId:'new-document-2',accountDigest:'account-D',
 sourceAccountDigest:'account-D',creationNonce:'new-create-2',
 sourceCreationNonce:'old-create',occurrenceNonce:'occurrence-2',
 previousOccurrenceNonce:'occurrence-1',extensionCreated:true,
 authenticatedDocument:true,url:'https://chatgpt.com/',
 clickLatched:false,duplicateAttemptExists:false,manualStopPending:false,
 now:Date.now(),stopEpoch:'session-fence-1',ownerFingerprint:'owner-fp-1',
 expectedVersion:1,attemptNonce:'native-attempt-2'};
 const key='skipeon-qa1400-occurrence-intents-v1';
 const data={automationState:state,automationRunEpoch:'run-1',
 automationUserStop:false,isRunning:true,skipeonStopPriorityIntentV1:null,
 [key]:{schema:'SKIPEON_QA1400_NATIVE_CAS_V1',version:1,
 stop:false,priorityStop:null,runEpoch:'run-1',epoch:'session-fence-1',
 stopEpoch:'session-fence-1',activeOwnerFingerprint:'owner-fp-1',
 attempts:{}}};
 const session={skipeonStopRecoveryFenceV1:null};
 const tab={id:21,windowId:2,status:'complete',
 incognito:false,url:'https://chatgpt.com/'};
 const f={state,p,key,data,session,tab,account:'account-D',
 blockedFence:false,lockError:false,setError:false,postWriteThrow:false,
 changeStopAfterSet:false,changeEpochAfterSet:false,
 mutateStateOnRead:false,corruptReadback:false,queries:0,writes:0,
 docOverride:null,docMissing:false,reorderReadback:false};
 const chrome={storage:{
 local:{
  get:async keys=>{
   f.queries++;
   if(f.mutateStateOnRead)f.state.queue[1]='changed';
   const result={};
   for(const k of keys)if(Object.hasOwn(f.data,k))result[k]=deep(f.data[k]);
   if(f.corruptReadback&&f.writes)result[f.key].attempts['occurrence-2'].nonce='forged';
   if(f.reorderReadback&&f.writes){
    const old=result[f.key].attempts;
    const flip=x=>Object.fromEntries(Object.entries(x).reverse());
    result[f.key].attempts=flip(Object.fromEntries(
      Object.entries(old).map(([k,v])=>[k,flip(v)])));
   }
   return result;
  },
  set:async patch=>{
   f.writes++;
   Object.assign(f.data,deep(patch));
   if(f.changeStopAfterSet)f.data.automationUserStop=true;
   if(f.changeEpochAfterSet)f.data.automationRunEpoch='stale-epoch';
   if(f.setError||f.postWriteThrow)throw Error('AFTER_OR_UNKNOWN_WRITE');
  }
 },
 session:{get:async()=>deep(f.session)}
 },tabs:{get:async()=>deep(f.tab)},scripting:{executeScript:async()=>{
  if(f.docMissing)return [];
  return f.docOverride?[deep(f.docOverride)]:[{
   documentId:f.p.documentId,frameId:0,
   result:{href:'https://chatgpt.com/',ready:'complete'}}];
 }}};
 const context={crypto:crypto.webcrypto,TextEncoder,Uint8Array,
 structuredClone,chrome,Date,Set,Object,Array,Number,JSON,Promise,
 serializedStorageMutation:async op=>{if(f.lockError)throw Error('NO_LOCK');return op();},
 durableStateFingerprint:s=>JSON.stringify(s),
 sameDurableSerializedOwners:(x,y)=>x===y,
 recoveryOwnerFence:()=>()=>!f.blockedFence,
 readBoundChatGPTSessionIdentity:async()=>f.account
 };
 f.native=vm.runInNewContext(moduleText+'\nQA132_NATIVE_OCCURRENCE;',context);
 return f;
}
const results=[];
async function check(name,fn){
 try{await fn();results.push({name,pass:true});}
 catch(e){results.push({name,pass:false,error:e.stack||String(e)});}
}
(async()=>{
const q=fresh();
const owner=await q.native.prepare(q.state,q.p);
await check('browser native owner prepare has exact hardened same prompt ordinal',async()=>{
 assert(owner);assert.equal(owner.ordinal,2);assert.equal(owner.promptDigest,ref.hash('same'));
 assert.equal(owner.dispatchAuthorized,false);
});
const first=await q.native.reserveNativeCAS(q.state,q.p);
await check('real Chrome API reservation writes exactly one possible Send durable CAS',async()=>{
 assert(first);assert.equal(first.schema,'QA1400_NATIVE_CAS_RESERVED_UNCERTAIN_V1');
 assert.equal(first.durableVersion,2);assert.equal(first.dispatchAuthorized,false);
 assert.equal(first.creditAuthorized,false);assert.equal(first.terminalAccepted,false);
 assert.equal(q.data[q.key].version,2);assert.equal(q.writes,1);
 assert.equal(q.data[q.key].attempts['occurrence-2'].possibleSend,true);
 assert.equal(q.data[q.key].attempts['occurrence-2'].replayAllowed,false);
});
await check('second same ordinal one-use reservation denied without another write',async()=>{
 assert.equal(await q.native.reserveNativeCAS(q.state,q.p),null);
 assert.equal(q.writes,1);
});
const rejection=[
 ['stop true',f=>{f.data.automationUserStop=true;}],
 ['stop intent present',f=>{f.data.skipeonStopPriorityIntentV1={nonce:'stop'};}],
 ['stop intent absent',f=>{delete f.data.skipeonStopPriorityIntentV1;}],
 ['epoch differs',f=>{f.data.automationRunEpoch='other';}],
 ['running flag false',f=>{f.data.isRunning=false;}],
 ['saved state absent',f=>{delete f.data.automationState;}],
 ['saved queue changed',f=>{f.data.automationState.queue=['changed','same'];}],
 ['saved source guard changed',f=>{f.data.automationState.archiveSourceGuard.sourceMessage='wrong';}],
 ['saved terminal state',f=>{f.data.automationState.status='STOPPED';}],
 ['session stop true',f=>{f.session.skipeonStopRecoveryFenceV1='manual-stop';}],
 ['session stop missing',f=>{delete f.session.skipeonStopRecoveryFenceV1;}],
 ['tab id changed',f=>{f.tab.id=99;}],
 ['tab window changed',f=>{f.tab.windowId=10;}],
 ['tab loading',f=>{f.tab.status='loading';}],
 ['tab incognito',f=>{f.tab.incognito=true;}],
 ['tab unrelated URL',f=>{f.tab.url='https://example.com/';}],
 ['tab stale pending URL',f=>{f.tab.pendingUrl='https://elsewhere.com/';}],
 ['document probe missing',f=>{f.docMissing=true;}],
 ['document probe wrong id',f=>{f.docOverride={documentId:'other',frameId:0,result:{href:'https://chatgpt.com/',ready:'complete'}};}],
 ['document probe wrong frame',f=>{f.docOverride={documentId:f.p.documentId,frameId:1,result:{href:'https://chatgpt.com/',ready:'complete'}};}],
 ['document probe wrong route',f=>{f.docOverride={documentId:f.p.documentId,frameId:0,result:{href:'https://chatgpt.com/c/foreign',ready:'complete'}};}],
 ['document probe loading',f=>{f.docOverride={documentId:f.p.documentId,frameId:0,result:{href:'https://chatgpt.com/',ready:'loading'}};}],
 ['account switched',f=>{f.account='different-account';}],
 ['durable ledger absent',f=>{delete f.data[f.key];}],
 ['durable ledger null',f=>{f.data[f.key]=null;}],
 ['durable ledger schema changed',f=>{f.data[f.key].schema='other';}],
 ['durable ledger epoch changed',f=>{f.data[f.key].runEpoch='other';}],
 ['durable ledger stopEpoch changed',f=>{f.data[f.key].stopEpoch='other';}],
 ['durable ledger version changed',f=>{f.data[f.key].version=2;}],
 ['durable ledger fingerprint changed',f=>{f.data[f.key].activeOwnerFingerprint='other';}],
 ['durable duplicate same occurrence',f=>{
   f.data[f.key].attempts['occurrence-2']={schema:'QA1061_PER_OCCURRENCE_ONE_USE_INTENT_V1'};}],
 ['durable corrupted historical intent',f=>{f.data[f.key].attempts.historical={nonce:'x'};}],
 ['in-memory safety hold',f=>{f.state.safetyHold={kind:'uncertain'};}],
 ['in-memory review hold',f=>{f.state.acknowledgementReviewHold=true;}],
 ['in-memory previous attempt',f=>{f.state.lastAttemptOutcome={kind:'UNKNOWN'};}],
 ['in-memory current prompt',f=>{f.state.currentMessage='same';}],
 ['in-memory click latch',f=>{f.state.submissionClickLatchedAt=123;}],
 ['in-memory queue reordered',f=>{f.state.queue=['other','same'];}],
 ['original source guard changed',f=>{f.state.archiveSourceGuard.sourceMessage='other';}],
 ['expired stale request',f=>{f.p.now=1;}],
 ['future request',f=>{f.p.now=Date.now()+90000;}],
 ['dispatchAuthorized omitted',f=>{delete f.p.dispatchAuthorized;}],
 ['dispatchAuthorized true',f=>{f.p.dispatchAuthorized=true;}],
 ['reservationOnly omitted',f=>{delete f.p.reservationOnly;}],
 ['reservationOnly false',f=>{f.p.reservationOnly=false;}],
 ['wrong physical tab request',f=>{f.p.tabId=55;}],
 ['wrong target URL',f=>{f.state.targetUrl='https://chatgpt.com/c/foreign';}],
 ['foreign account proof',f=>{f.p.accountDigest='other';}],
 ['duplicate physical nonce',f=>{f.p.occurrenceNonce='occurrence-1';}],
 ['no canonical lock',f=>{f.lockError=true;}],
 ['revoked in-memory fence',f=>{f.blockedFence=true;}],
 ['malformed historical queue',f=>{f.state.queue=Array(2);}]
];
for(const [name,mutate] of rejection){
 await check('CAS fail closed: '+name,async()=>{
  const f=fresh();mutate(f);
  assert.equal(await f.native.reserveNativeCAS(f.state,f.p),null);
  assert.equal(f.writes,0);
 });
}
for(const [name,mutate] of [
 ['stop races after durable write',f=>{f.changeStopAfterSet=true;}],
 ['epoch races after durable write',f=>{f.changeEpochAfterSet=true;}],
 ['Chrome set succeeds then throws',f=>{f.postWriteThrow=true;}],
 ['readback altered',f=>{f.corruptReadback=true;}]
]){
 await check('unknown commit cannot issue Send: '+name,async()=>{
  const f=fresh();mutate(f);
  assert.equal(await f.native.reserveNativeCAS(f.state,f.p),null);
  assert.equal(f.writes,1);
  assert.equal(f.data[f.key].version,2);
  assert.equal(f.data[f.key].attempts['occurrence-2'].replayAllowed,false);
  assert.equal(await f.native.reserveNativeCAS(f.state,f.p),null);
  assert.equal(f.writes,1);
 });
}
await check('Chrome reordered durable JSON keys do not defeat exact CAS readback',async()=>{
 const f=fresh();f.reorderReadback=true;
 const res=await f.native.reserveNativeCAS(f.state,f.p);
 assert(res);assert.equal(res.dispatchAuthorized,false);
 assert.equal(f.writes,1);
 assert.equal(f.data[f.key].attempts['occurrence-2'].replayAllowed,false);
});
await check('no actual Send/queue advance exposed by native CAS',async()=>{
 const f=fresh();
 assert.equal(Object.hasOwn(f.native,'clickOrConfirmSubmission'),false);
 assert.equal(Object.hasOwn(f.native,'submit'),false);
 assert.equal(f.state.queue.length,2);
 assert.equal(await f.native.reserveNativeCAS(f.state,f.p)!==null,true);
 assert.equal(f.state.queue.length,2);
 assert.equal(f.state.currentMessage,null);
});
const failures=results.filter(x=>!x.pass);
const report={schema:'QA1400-browser-native-one-use-intent-Chrome-storage-real-source-sourcebound-tests-v1',
 sourceSHA256,tests:results.length,passing:results.length-failures.length,
 failing:failures.length,executedNativeChromeStorageAPI:true,
 physicalSends:0,dispatchAuthorized:false,
 cases:results};
fs.writeFileSync(receipt,JSON.stringify(report,null,2));
console.log('QA1400_NATIVE_CAS_CASES '+JSON.stringify({sourceSHA256,
 passing:report.passing,failing:report.failing,total:report.tests}));
if(failures.length)console.error(JSON.stringify(failures.slice(0,7)));
process.exitCode=failures.length?1:0;
})().catch(e=>{console.error(e.stack||e);process.exitCode=2;});
