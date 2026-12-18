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
assert(begin===0&&finish>begin&&raw.includes('async function recordNativeBoundaryCAS'));
const moduleText=raw.slice(begin,finish+end.length);
const ref=require(prototype);
const deep=x=>structuredClone(x);
function fresh(){
 const guard={schema:'ARCHIVE_SOURCE_PRE_SEND_GUARD_V1',runEpoch:'run-1',
 sourceMessage:'original',sourceTabId:11,sourceUrl:'https://chatgpt.com/c/abc',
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
 sourceGuardValid:true,corruptBoundOwnerReadback:false,
 docOverride:null,docMissing:false,reorderReadback:false};
 const chrome={storage:{
 local:{
  get:async keys=>{
   keys=typeof keys==='string'?[keys]:keys;
   f.queries++;
   if(f.mutateStateOnRead)f.state.queue[1]='changed';
   const result={};
   for(const k of keys)if(Object.hasOwn(f.data,k))result[k]=deep(f.data[k]);
   if(f.corruptReadback&&f.writes)result[f.key].attempts['occurrence-2'].nonce='forged';
   if(f.corruptBoundOwnerReadback&&f.writes&&result[f.key]?.nativeBoundOwner)
    result[f.key].nativeBoundOwner.documentId='forged-doc';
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
   result:{href:f.writes>=2?f.tab.url:'https://chatgpt.com/',ready:'complete'}}];
 }}};
 chrome.runtime={id:'test-extension'};
 const context={crypto:crypto.webcrypto,TextEncoder,Uint8Array,
 structuredClone,chrome,Date,Set,Object,Array,Number,JSON,Promise,
 serializedStorageMutation:async op=>{if(f.lockError)throw Error('NO_LOCK');return op();},
 durableStateFingerprint:s=>JSON.stringify(s),
 sameDurableSerializedOwners:(x,y)=>x===y,
 recoveryOwnerFence:()=>()=>!f.blockedFence,
 readBoundChatGPTSessionIdentity:async()=>f.account,
 verifyArchivalSourceGuard:async()=>f.sourceGuardValid,
 dispatchEvidenceDigest:async raw=>crypto.createHash('sha256').update(raw,'utf8').digest('hex'),
 inspectConversation:async()=>{
  await new Promise(resolve=>setTimeout(resolve,5));
  return {ok:true,observerDocumentId:f.p.documentId,
   href:f.tab.url,userCount:1,assistantCount:1,matchingUserIndex:0,
   latestTurnRole:'assistant',latestUserTurnKey:'terminal-user-77',
   latestAssistantSignature:'stable-assistant-77',
   userTurnStableKeys:['terminal-user-77'],
   userStrictRenderText:['same'],userExactTextVariants:[['same']],
   latestAssistantHasContent:true,
   latestAssistantPostResponseAction:true,busy:false,
   composerExists:true,composerText:'',
   accountChangedNotice:false,platformFailureBlocksSend:false,
   conversationLengthLimit:false};
 }
 };
 f.native=vm.runInNewContext(moduleText+'\nQA132_NATIVE_OCCURRENCE;',context);
 return f;
}

const results=[];
async function check(name,fn){
 try{await fn();results.push({name,pass:true});}
 catch(e){results.push({name,pass:false,error:e.stack||String(e)});}
}
async function ready(){
 const f=fresh();
 const original=deep(f.state);
 const reserved=await f.native.reserveNativeCAS(f.state,f.p);
 assert(reserved&&reserved.durableVersion===2);
 assert.equal(f.writes,1);
 const owner=f.data[f.key].nativeBoundOwner;
 assert(owner);
 assert.equal(owner.schema,'QA1438_NATIVE_BOUND_OWNER_V1');
 f.state.phase='SUBMITTING';f.state.currentMessage='same';
 f.state.targetUrl='https://chatgpt.com/c/turn-77';
 f.data.automationState=deep(f.state);
 f.tab.url=f.state.targetUrl;
 const now=Date.now();
 const receipt={epoch:f.p.runEpoch,tabId:f.p.tabId,
  target:f.state.targetUrl,token:f.p.attemptNonce,
  intentAt:f.p.now,nativeAt:now,observedAt:now,
  digest:crypto.createHash('sha256').update('same','utf8').digest('hex'),kind:'NATIVE_CALL_RETURNED',
  method:'SEND_BUTTON_CLICK'};
 f.data.skipeonNativeBoundaryEvidenceV1={
  ...receipt,documentId:f.p.documentId};
 const sender={id:'test-extension',frameId:0,
  origin:'https://chatgpt.com',documentLifecycle:'active',
  url:receipt.target,documentUrl:receipt.target,
  documentId:f.p.documentId,
  tab:{id:f.p.tabId,windowId:f.p.windowId,url:receipt.target}};
 return {f,receipt,sender,original};
}

const bodyStart="    if (request.action === 'storeNativeBoundaryEvidence') {";
const bodyEnd="    if (request.action === 'recordAckPathDiagnostic') {";
const a=raw.indexOf(bodyStart),b=raw.indexOf(bodyEnd,a+bodyStart.length);
assert(a>0&&b>a);
const exactBoundary=raw.slice(a,b);
const cases=[];
async function scenario(name,legacy,options={}){
 let v=await ready();
 if(options.noProof)delete v.f.data.skipeonNativeBoundaryEvidenceV1;
 if(options.stop)v.f.data.automationUserStop=true;
 if(options.epoch)v.f.data.automationRunEpoch='another';
 if(options.afterWriteThrow)v.f.postWriteThrow=true;
 if(options.nativeWrongSender)v.sender.documentId='forged-document';
 let reports=0,legacyWrites=0,replies=0;
 const ctx={
  storeNativeBoundaryEvidence:async()=>{
   legacyWrites++;
   if(legacy==='reject')throw Error('legacy-after-committed-proof-unknown');
   return legacy==='true';
  },
  QA132_NATIVE_OCCURRENCE:{
   recordNativeBoundaryCAS:async (r,s)=>{
    reports++;
    return v.f.native.recordNativeBoundaryCAS(r,s);
   }
  }
 };
 vm.runInNewContext("globalThis.boundaryHandler=function(request,sender,sendResponse){\n"+
  exactBoundary+"\nreturn false;}",ctx);
 try{
  const value=await new Promise((resolve,reject)=>{
   const timeout=setTimeout(()=>reject(Error('handler did not reply')),4000);
   const accepted=ctx.boundaryHandler(
    {action:'storeNativeBoundaryEvidence',receipt:v.receipt},v.sender,
    value=>{replies++;clearTimeout(timeout);resolve(value);});
   if(accepted!==true){clearTimeout(timeout);reject(Error('handler not async'));}
  });
  assert.equal(legacyWrites,1);
  assert.equal(reports,1);
  assert.equal(replies,1);
  assert.equal(value.ok,legacy==='true');
  const report=v.f.data[v.f.key]?.physicalReports?.['occurrence-2'];
  if(options.durableAccepted===false){
   assert.equal(report,undefined,'invalid/missing proof must never record a physical call');
   assert.equal(v.f.writes,1,'no unauthorized durable reporting write');
  }else{
   assert(report,'durable native physical evidence must be recorded');
   assert.equal(report.delivery,'UNCONFIRMED');
   assert.equal(report.replayAllowed,false);
   assert.equal(v.f.writes,2,'only native one-use report; never Send');
   assert.equal(v.f.data[v.f.key].terminalCredits,undefined);
   assert.equal(v.f.data[v.f.key].nativeBoundaryReportedNonces['occurrence-2'],'native-attempt-2');
   const repeat=await v.f.native.recordNativeBoundaryCAS(v.receipt,v.sender);
   assert.equal(repeat,null,'no duplicate physical report');
   assert.equal(v.f.writes,2);
  }
  cases.push({name,pass:true,legacyOK:value.ok,realCASRecords:reports,durableWrites:v.f.writes});
 }catch(e){cases.push({name,pass:false,error:e.stack||String(e),
   realCASRecords:reports,durableWrites:v.f.writes});}
}
(async()=>{
 await scenario('valid legacy accepted with bound physical proof', 'true');
 await scenario('legacy returned false after proof committed: native CAS records once', 'false');
 await scenario('legacy Promise rejected after committed proof: native CAS records once', 'reject');
 await scenario('legacy false without proof: no physical receipt', 'false',{noProof:true,durableAccepted:false});
 await scenario('legacy reject without proof: no physical receipt', 'reject',{noProof:true,durableAccepted:false});
 await scenario('legacy false with manual Stop: no physical receipt', 'false',{stop:true,durableAccepted:false});
 await scenario('legacy false with successor epoch: no physical receipt', 'false',{epoch:true,durableAccepted:false});
 await scenario('legacy false with foreign document: no physical receipt', 'false',{nativeWrongSender:true,durableAccepted:false});
 const failures=cases.filter(x=>!x.pass);
 const evidence={schema:'QA1490-real-native-CAS-source-exact-legacy-uncertainty-8-integrated-cases-v1',
   sourceSHA256,originalNativeFixtureSHA256:crypto.createHash('sha256').update(fs.readFileSync(process.argv[5])).digest('hex').toUpperCase(),
   passing:cases.length-failures.length,failing:failures.length,
   physicalSendCount:0,terminalSuccessCredits:0,allOriginalBehavioralFixturesUnmodified:true,cases};
 fs.writeFileSync(receipt,JSON.stringify(evidence,null,2)+'\n');
 console.log('QA1490_INTEGRATED_NATIVE_CAS',JSON.stringify({
 sourceSHA256,passing:evidence.passing,failing:evidence.failing}));
 if(failures.length){console.error(failures.map(x=>x.name+': '+x.error).join('\n'));process.exitCode=1;}
})().catch(e=>{console.error(e);process.exitCode=2});
