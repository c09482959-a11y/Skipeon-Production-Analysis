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
 docOverride:null,docMissing:false,reorderReadback:false,corruptReportReadback:null,corruptLedgerReadback:false,corruptStateReadback:false,corruptWatermarkReadback:null,reorderFullLedgerReadback:false,mutatePersistedReport:false,postWriteStopSession:false,postWriteRevokeSessionProof:false,postWriteTabClosed:false,postWriteTabRedirect:false,postWriteTabWindowSwapped:false,postWriteTabPendingRedirect:false,postWriteAccountSwapped:false,postWriteSessionReadError:false,postWriteDocumentSwapped:false,postWriteDocumentFrameSwapped:false,postWriteDocumentHrefChanged:false,postWriteDocumentLoading:false,postWriteDocumentReadError:false,postWriteDocumentMissing:false};
 const chrome={storage:{
 local:{
  get:async keys=>{
   keys=typeof keys==='string'?[keys]:keys;
   f.queries++;
   if(f.mutateStateOnRead)f.state.queue[1]='changed';
   const result={};
   for(const k of keys)if(Object.hasOwn(f.data,k))result[k]=deep(f.data[k]);
   if(f.corruptReadback&&f.writes)result[f.key].attempts['occurrence-2'].nonce='forged';
   if(f.writes>=2 && result[f.key]?.physicalReports?.['occurrence-2']){
    if(f.corruptReportReadback==='documentId')result[f.key].physicalReports['occurrence-2'].documentId='forged-document';
    if(f.corruptReportReadback==='promptDigest')result[f.key].physicalReports['occurrence-2'].promptDigest='0'.repeat(64);
    if(f.corruptReportReadback==='recordAbsent')delete result[f.key].physicalReports['occurrence-2'];
    if(f.corruptLedgerReadback)result[f.key].attempts['occurrence-2'].nonce='forged-attempt';
   }
   if(f.corruptStateReadback && f.writes>=2 && result.automationState)
    result.automationState.queue=['hijacked','same'];
   if(f.corruptWatermarkReadback && f.writes>=2 && result[f.key]?.nativeBoundaryReportedNonces) {
    if(f.corruptWatermarkReadback==='missing')delete result[f.key].nativeBoundaryReportedNonces['occurrence-2'];
    if(f.corruptWatermarkReadback==='forged')result[f.key].nativeBoundaryReportedNonces['occurrence-2']='wrong-attempt';
   }
   if(f.reorderFullLedgerReadback && f.writes>=2 && result[f.key]) {
    const reverse=x=>Array.isArray(x)?x.map(reverse):
     x&&typeof x==='object'?Object.fromEntries(Object.entries(x).reverse().map(([k,v])=>[k,reverse(v)])):x;
    result[f.key]=reverse(result[f.key]);
   }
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
   if(f.mutatePersistedReport && f.writes>=2 && f.data[f.key]?.physicalReports?.['occurrence-2'])
    f.data[f.key].physicalReports['occurrence-2'].documentId='forged-stored-document';
   if(f.writes>=2){
    if(f.postWriteStopSession)f.session.skipeonStopRecoveryFenceV1={nonce:'new-emergency-stop'};
    if(f.postWriteRevokeSessionProof)delete f.session.skipeonStopRecoveryFenceV1;
    if(f.postWriteTabClosed)f.tab=null;
    if(f.postWriteTabRedirect)f.tab.url='https://chatgpt.com/c/foreign-tab';
    if(f.postWriteTabWindowSwapped)f.tab.windowId=912;
    if(f.postWriteTabPendingRedirect)f.tab.pendingUrl='https://example.com/';
    if(f.postWriteAccountSwapped)f.account='changed-account';
    if(f.postWriteDocumentSwapped)f.docOverride={documentId:'foreign-doc',frameId:0,result:{href:f.tab.url,ready:'complete'}};
    if(f.postWriteDocumentFrameSwapped)f.docOverride={documentId:f.p.documentId,frameId:5,result:{href:f.tab.url,ready:'complete'}};
    if(f.postWriteDocumentHrefChanged)f.docOverride={documentId:f.p.documentId,frameId:0,result:{href:'https://chatgpt.com/c/foreign',ready:'complete'}};
    if(f.postWriteDocumentLoading)f.docOverride={documentId:f.p.documentId,frameId:0,result:{href:f.tab.url,ready:'loading'}};
    if(f.postWriteDocumentMissing)f.docMissing=true;
   }
   if(f.changeStopAfterSet)f.data.automationUserStop=true;
   if(f.changeEpochAfterSet)f.data.automationRunEpoch='stale-epoch';
   if(f.setError||f.postWriteThrow)throw Error('AFTER_OR_UNKNOWN_WRITE');
  }
 },
 session:{get:async()=>{if(f.postWriteSessionReadError && f.writes>=2)throw Error('SESSION_STOP_READ_UNAVAILABLE');return deep(f.session);}}
 },tabs:{get:async()=>{if(f.tab===null)throw Error('No tab with id: 21');return deep(f.tab);}},scripting:{executeScript:async()=>{if(f.postWriteDocumentReadError&&f.writes>=2)throw Error('DOCUMENT_READ_UNAVAILABLE');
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
 f.testChrome=chrome;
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
(async()=>{
await check('reserved native bound physical owner must round-trip exact before success',async()=>{
 const f=fresh();f.corruptBoundOwnerReadback=true;
 assert.equal(await f.native.reserveNativeCAS(f.state,f.p),null);
 assert.equal(f.writes,1);
 assert(f.data[f.key].attempts['occurrence-2']);
 assert.equal(await f.native.reserveNativeCAS(f.state,f.p),null);
 assert.equal(f.writes,1);
});
await check('physical browser raw prompt digest and QA132 JSON provenance must be separate',async()=>{
 const v=await ready();
 const rawDigest=crypto.createHash('sha256').update('same','utf8').digest('hex');
 const jsonDigest=ref.hash('same');
 assert.notEqual(rawDigest,jsonDigest);
 assert.equal(v.receipt.digest,rawDigest);
 assert.equal(v.f.data[v.f.key].nativeBoundOwner.promptDigest,jsonDigest);
 const reported=await v.f.native.recordNativeBoundaryCAS(v.receipt,v.sender);
 assert(reported,'Actual Chrome native boundary raw digest must be accepted');
 assert.equal(v.f.data[v.f.key].physicalReports['occurrence-2'].promptDigest,jsonDigest);
 assert.equal(v.f.writes,2);
});
await check('JSON-quoted prompt digest cannot impersonate real raw native click receipt',async()=>{
 const v=await ready();
 v.receipt.digest=ref.hash('same');
 v.f.data.skipeonNativeBoundaryEvidenceV1.digest=v.receipt.digest;
 assert.equal(await v.f.native.recordNativeBoundaryCAS(v.receipt,v.sender),null);
 assert.equal(v.f.writes,1);
});
await check('actual injected native boundary source produces exactly one durable physical report',async()=>{
 const {f,receipt,sender}=await ready();
 const report=await f.native.recordNativeBoundaryCAS(receipt,sender);
 assert(report, 'No exact-bound native report');
 assert.equal(report.durableVersion,3);
 assert.equal(report.dispatchAuthorized,false);
 assert.equal(report.terminalCreditAuthorized,false);
 assert.equal(f.writes,2);
 const saved=f.data[f.key];
 assert.equal(saved.version,3);
 assert.equal(saved.physicalReports['occurrence-2'].schema,
 'QA1425_NATIVE_OCCURRENCE_PHYSICAL_CALL_REPORTED_V1');
 assert.equal(saved.physicalReports['occurrence-2'].delivery,'UNCONFIRMED');
 assert.equal(saved.physicalReports['occurrence-2'].replayAllowed,false);
});
await check('full browser CAS reservation through actual native boundary to one-use terminal credit',async()=>{
 const {f,receipt,sender,original}=await ready();
 const reported=await f.native.recordNativeBoundaryCAS(receipt,sender);
 assert(reported);assert.equal(reported.durableVersion,3);
 f.state=original;f.data.automationState=deep(original);
 f.p.reservationOnly=false;f.p.creditOnly=true;
 f.p.terminalCreditRequested=true;
 f.p.expectedVersion=3;f.p.now=Date.now()+2000;
 f.docOverride={documentId:f.p.documentId,frameId:0,
  result:{href:'https://chatgpt.com/c/turn-77',ready:'complete'}};
 const credited=await f.native.creditNativeCAS(f.state,f.p);
 assert(credited, 'terminal credit did not commit with exact native report');
 assert.equal(credited.credited,true);
 assert.equal(credited.dispatchAuthorized,false);
 assert.equal(f.writes,3);
 assert.deepEqual(f.data.automationState.queue,['same']);
 assert.equal(f.data.automationState.recentOccurrenceReceipts.length,2);
 assert.equal(f.data[f.key].terminalCredits['occurrence-2'].userTurnKey,'terminal-user-77');
 assert.equal(f.data[f.key].physicalReports['occurrence-2'].delivery,'UNCONFIRMED');
 assert.equal(await f.native.creditNativeCAS(f.state,f.p),null);
 assert.equal(f.writes,3);
});
await check('same physical boundary cannot be reported twice or advance durable version',async()=>{
 const {f,receipt,sender}=await ready();
 assert(await f.native.recordNativeBoundaryCAS(receipt,sender));
 assert.equal(await f.native.recordNativeBoundaryCAS(receipt,sender),null);
 assert.equal(f.writes,2);
});
await check('old Production without QA132 enrollment cannot be affected by boundary intake',async()=>{
 const {f,receipt,sender}=await ready();
 delete f.data[f.key];
 assert.equal(await f.native.recordNativeBoundaryCAS(receipt,sender),null);
 assert.equal(f.writes,1);
});
const rejected=[
 ['absent already authenticated native boundary',v=>{delete v.f.data.skipeonNativeBoundaryEvidenceV1;}],
 ['forged different native boundary digest',v=>{v.f.data.skipeonNativeBoundaryEvidenceV1.digest='0'.repeat(64);}],
 ['forged different physical call timestamp',v=>{v.f.data.skipeonNativeBoundaryEvidenceV1.nativeAt=1;}],
 ['forged physical call token',v=>{v.receipt.token='rogue';}],
 ['physical call before reserved intent',v=>{v.receipt.nativeAt=v.f.p.now-1;}],
 ['page reports no native call',v=>{v.receipt.kind='PRECLICK_RETURNED_NO_CALL';}],
 ['browser reports form invalid no submit event',v=>{v.receipt.kind='FORM_INVALID_NO_SUBMIT_EVENT';}],
 ['page reports native button click but foreign method',v=>{v.receipt.method='MOUSE_SIMULATED';}],
 ['observedAt before native click',v=>{v.receipt.observedAt=1;}],
 ['foreign document id',v=>{v.sender.documentId='foreign';}],
 ['foreign extension id',v=>{v.sender.id='other';}],
 ['foreign frame',v=>{v.sender.frameId=2;}],
 ['inactive document lifecycle',v=>{v.sender.documentLifecycle='prerender';}],
 ['foreign sender tab',v=>{v.sender.tab.id=5;}],
 ['foreign window',v=>{v.sender.tab.windowId=8;}],
 ['foreign sender URL',v=>{v.sender.url='https://chatgpt.com/c/other';}],
 ['foreign sender origin',v=>{v.sender.origin='https://example.com';}],
 ['untrusted event documentURL',v=>{v.sender.documentUrl='https://chatgpt.com/c/other';}],
 ['durable stop true',v=>{v.f.data.automationUserStop=true;}],
 ['durable priority stop non-null',v=>{v.f.data.skipeonStopPriorityIntentV1={nonce:'stop'};}],
 ['durable epoch changed',v=>{v.f.data.automationRunEpoch='different';}],
 ['stop session fence active',v=>{v.f.session.skipeonStopRecoveryFenceV1='stop';}],
 ['last owner account changed',v=>{v.f.account='other-account';}],
 ['source quarantine invalid',v=>{v.f.sourceGuardValid=false;}],
 ['original saved state queue swapped',v=>{v.f.data.automationState.queue=['other','same'];}],
 ['saved state no longer SUBMITTING',v=>{v.f.data.automationState.phase='READY';}],
 ['tab navigated',v=>{v.f.tab.url='https://chatgpt.com/c/foreign';}],
 ['tab loading',v=>{v.f.tab.status='loading';}],
 ['tab private',v=>{v.f.tab.incognito=true;}],
 ['tab pending wrong route',v=>{v.f.tab.pendingUrl='https://chatgpt.com/c/else';}],
 ['ledger attempt missing',v=>{delete v.f.data[v.f.key].attempts['occurrence-2'];}],
 ['ledger attempt nonce changed',v=>{v.f.data[v.f.key].attempts['occurrence-2'].nonce='other';}],
 ['ledger fingerprint changed',v=>{v.f.data[v.f.key].activeOwnerFingerprint='other';}],
 ['ledger owner forged',v=>{v.f.data[v.f.key].nativeBoundOwner.occurrenceId='foreign';}],
 ['native boundary already reported',v=>{v.f.data[v.f.key].physicalReports={'occurrence-2':{attemptNonce:'native-attempt-2'}};}],
 ['native lock unavailable',v=>{v.f.lockError=true;}],
 ['fenced generation revoked',v=>{v.f.blockedFence=true;}],
 ['signed-in session not proven',v=>{v.f.account=null;}]
];
for(const [name,mutate] of rejected){
 await check('native physical report fail closed: '+name,async()=>{
  const v=await ready();mutate(v);
  assert.equal(await v.f.native.recordNativeBoundaryCAS(v.receipt,v.sender),null);
  assert.equal(v.f.writes,1,'invalid boundary cannot write a physical report');
 });
}
for(const [name,mutate] of [
 ['native durable write commits then throws',v=>{v.f.postWriteThrow=true;}],
 ['native durable write races with Stop',v=>{v.f.changeStopAfterSet=true;}],
 ['native durable write races with epoch change',v=>{v.f.changeEpochAfterSet=true;}]
]){
 await check('native physical reporter unknown write fail closed: '+name,async()=>{
  const v=await ready();mutate(v);
  assert.equal(await v.f.native.recordNativeBoundaryCAS(v.receipt,v.sender),null);
  assert.equal(v.f.writes,2);
  assert.equal(v.f.data[v.f.key].physicalReports['occurrence-2'].delivery,'UNCONFIRMED');
  assert.equal(await v.f.native.recordNativeBoundaryCAS(v.receipt,v.sender),null);
  assert.equal(v.f.writes,2);
 });
}
for(const [name,setup] of [
 ['physical report document ID corruption',v=>{v.f.corruptReportReadback='documentId';}],
 ['physical report prompt hash corruption',v=>{v.f.corruptReportReadback='promptDigest';}],
 ['physical report missing from readback',v=>{v.f.corruptReportReadback='recordAbsent';}],
 ['underlying one-use attempt ledger altered at readback',v=>{v.f.corruptLedgerReadback=true;}],
 ['saved canonical queue altered at readback',v=>{v.f.corruptStateReadback=true;}]
]){
 await check('native report full durable readback rejects '+name,async()=>{
  const v=await ready();setup(v);
  assert.equal(await v.f.native.recordNativeBoundaryCAS(v.receipt,v.sender),null);
  assert.equal(v.f.writes,2,'unknown committed report remains nonreplayable');
  assert.equal(await v.f.native.recordNativeBoundaryCAS(v.receipt,v.sender),null);
  assert.equal(v.f.writes,2,'corrupt readback never authorizes another write');
 });
}
await check('native report readback allows recursive JSON storage key reordering',async()=>{
 const v=await ready();v.f.reorderFullLedgerReadback=true;
 const report=await v.f.native.recordNativeBoundaryCAS(v.receipt,v.sender);
 assert(report,'Key reordering cannot invalidate equivalent storage bytes');
 assert.equal(v.f.writes,2);
 assert.equal(await v.f.native.recordNativeBoundaryCAS(v.receipt,v.sender),null);
});
for(const [name,setup] of [
 ['missing durable one-use report watermark',v=>{v.f.corruptWatermarkReadback='missing';}],
 ['forged durable one-use report watermark',v=>{v.f.corruptWatermarkReadback='forged';}],
 ['stored physical report altered after atomic write',v=>{v.f.mutatePersistedReport=true;}]
]){
 await check('native report readback rejects '+name,async()=>{
  const v=await ready();setup(v);
  assert.equal(await v.f.native.recordNativeBoundaryCAS(v.receipt,v.sender),null);
  assert.equal(v.f.writes,2,'unknown write must not repeat');
  assert.equal(await v.f.native.recordNativeBoundaryCAS(v.receipt,v.sender),null);
  assert.equal(v.f.writes,2,'uncertain persisted report must not be rewritten');
 });
}
for(const [name,setup] of [
 ['concurrent emergency session Stop after write',v=>{v.f.postWriteStopSession=true;}],
 ['session Stop fence receipt disappears after write',v=>{v.f.postWriteRevokeSessionProof=true;}],
 ['physical tab closed after write',v=>{v.f.postWriteTabClosed=true;}],
 ['physical tab navigates after write',v=>{v.f.postWriteTabRedirect=true;}],
 ['physical tab transferred to another window after write',v=>{v.f.postWriteTabWindowSwapped=true;}],
 ['physical tab gains foreign pending navigation after write',v=>{v.f.postWriteTabPendingRedirect=true;}],
 ['authenticated account changes after write',v=>{v.f.postWriteAccountSwapped=true;}],
 ['emergency session fence read unavailable after write',v=>{v.f.postWriteSessionReadError=true;}]
]){
 await check('post-write native report must reject '+name,async()=>{
  const v=await ready();setup(v);
  assert.equal(await v.f.native.recordNativeBoundaryCAS(v.receipt,v.sender),null);
  assert.equal(v.f.writes,2,'Native report is already possibly durable; must not replay');
  assert.equal(await v.f.native.recordNativeBoundaryCAS(v.receipt,v.sender),null);
  assert.equal(v.f.writes,2,'No second occurrence record after owner revocation');
 });
}
for(const [name,setup] of [
 ['replacement document at same tab and URL',v=>{v.f.postWriteDocumentSwapped=true;}],
 ['post-write document frame no longer main frame',v=>{v.f.postWriteDocumentFrameSwapped=true;}],
 ['post-write document identity sees different href',v=>{v.f.postWriteDocumentHrefChanged=true;}],
 ['post-write document not ready',v=>{v.f.postWriteDocumentLoading=true;}],
 ['post-write document read inaccessible',v=>{v.f.postWriteDocumentReadError=true;}],
 ['post-write document missing',v=>{v.f.postWriteDocumentMissing=true;}]
]){
 await check('post-write native report must reject '+name,async()=>{
  const v=await ready();setup(v);
  assert.equal(await v.f.native.recordNativeBoundaryCAS(v.receipt,v.sender),null);
  assert.equal(v.f.writes,2,'One-use native report already possibly committed');
  assert.equal(await v.f.native.recordNativeBoundaryCAS(v.receipt,v.sender),null);
  assert.equal(v.f.writes,2,'No replay after document switch');
 });
}
for(const [name,change] of [
 ['emergency Stop asserted while final document probe returns',f=>{f.session.skipeonStopRecoveryFenceV1={nonce:'urgent-stop-during-probe'};}],
 ['Stop recovery-fence response revoked during final document probe',f=>{delete f.session.skipeonStopRecoveryFenceV1;}],
 ['durable user Stop asserted while final document probe returns',f=>{f.data.automationUserStop=true;}],
 ['durable run epoch changed during final document probe',f=>{f.data.automationRunEpoch='other-run';}],
 ['durable queue owner mutated during final document probe',f=>{f.data.automationState.queue=['replaced','same'];}],
 ['durable one-use report ledger changed during final document probe',f=>{f.data[f.key].version++;}],
 ['physical tab swapped windows during final document probe',f=>{f.tab.windowId=909;}],
 ['physical tab redirected during final document probe',f=>{f.tab.url='https://chatgpt.com/c/foreign';}],
 ['account changed during final document probe',f=>{f.account='other-account';}]
]){
 await check('QA1470 final document probe must deny '+name,async()=>{
  const v=await ready();
  const prior=v.f.testChrome.scripting.executeScript;
  let injected=0;
  v.f.testChrome.scripting.executeScript=async (...args)=>{
   const proof=await prior(...args);
   if(v.f.writes>=2 && !injected){injected++;change(v.f);}
   return proof;
  };
  assert.equal(await v.f.native.recordNativeBoundaryCAS(v.receipt,v.sender),null);
  assert.equal(injected,1,'The race must occur after native report write, during document proof');
  assert.equal(v.f.writes,2,'No duplicate physical record or Send');
  assert.equal(await v.f.native.recordNativeBoundaryCAS(v.receipt,v.sender),null);
  assert.equal(v.f.writes,2,'Unknown send remains one-use after revocation');
 });
}
const failures=results.filter(x=>!x.pass);
const evidence={schema:'QA1438-actual-source-real-Chrome-native-boundary-intake-one-use-physical-report-v1',
 sourceSHA256,tests:results.length,passing:results.length-failures.length,
 failing:failures.length,physicalSends:0,dispatchAuthorized:false,
 cases:results};
fs.writeFileSync(receipt,JSON.stringify(evidence,null,2));
console.log('QA1438_NATIVE_PHYSICAL_REPORT '+JSON.stringify({
 passing:evidence.passing,failing:evidence.failing,tests:evidence.tests,sourceSHA256}));
if(failures.length)console.error(JSON.stringify(failures.slice(0,12)));
process.exitCode=failures.length?1:0;
})().catch(e=>{console.error(e.stack||e);process.exitCode=2;});
