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
 f.testChrome=chrome;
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

const rows=[];
async function run(name,triggerMode,expectedNull){
 const v=await ready();
 const get=v.f.testChrome.storage.local.get;
 let ownerReads=0,finalSessionStopFired=false;
 v.f.testChrome.storage.local.get=async keys=>{
  const result=await get(keys);
  if(Array.isArray(keys)&&keys.includes('automationState')&&
     keys.includes('skipeonStopPriorityIntentV1')){
   ownerReads++;
   if(triggerMode==='during_final_local'&&ownerReads===3){
    v.f.session.skipeonStopRecoveryFenceV1={kind:'MANUAL_STOP_PRIORITY'};
    finalSessionStopFired=true;
   }
   if(triggerMode==='after_report_local'&&ownerReads===2){
    v.f.session.skipeonStopRecoveryFenceV1={kind:'MANUAL_STOP_PRIORITY'};
    finalSessionStopFired=true;
   }
   if(triggerMode==='during_initial_local'&&ownerReads===1){
    v.f.session.skipeonStopRecoveryFenceV1={kind:'MANUAL_STOP_PRIORITY'};
    finalSessionStopFired=true;
   }
  }
  return result;
 };
 if(triggerMode==='before_start')v.f.session.skipeonStopRecoveryFenceV1={kind:'MANUAL_STOP_PRIORITY'};
 const report=await v.f.native.recordNativeBoundaryCAS(v.receipt,v.sender);
 try{
  if(expectedNull)assert.equal(report,null,'late independent emergency Stop should revoke positive result');
  else assert(report&&report.possibleSend===true&&report.replayAllowed===false);
  assert.equal(v.f.data[v.f.key].physicalReports?.['occurrence-2']?.delivery,
    expectedNull&&(triggerMode==='before_start'||triggerMode==='during_initial_local')?undefined:'UNCONFIRMED',
    'a possible click may already be durably recorded, never replay');
  assert(v.f.writes<=2,'one physical report maximum');
  rows.push({name,pass:true,ownerReads,writes:v.f.writes,finalSessionStopFired});
 }catch(err){rows.push({name,pass:false,ownerReads,writes:v.f.writes,
   finalSessionStopFired,error:String(err).slice(0,650)});}
}
(async()=>{
 await run('unchanged exact owner accepts one unconfirmed physical report','none',false);
 await run('emergency Stop before report denies without physical report','before_start',true);
 await run('emergency Stop during first local read denies report','during_initial_local',true);
 await run('emergency Stop during post-report local read denies success','after_report_local',true);
 await run('emergency Stop published during final local read denies stale positive native report','during_final_local',true);
 const passing=rows.filter(r=>r.pass).length,failing=rows.length-passing;
 const data={schema:'QA1491-native-physical-report-final-session-emergency-Stop-readback-v1',
  sourceSHA256,passing,failing,physicalSends:0,terminalCredits:0,cases:rows};
 fs.writeFileSync(receipt,JSON.stringify(data,null,2)+'\n');
 for(const x of rows)console.log(x.pass?'PASS':'FAIL',x.name,x.error||'');
 console.log('SUMMARY',passing,'/',rows.length);
 if(failing)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=2});
