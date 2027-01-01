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
assert(begin===0&&finish>begin&&raw.includes('async function creditNativeCAS'));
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
 docOverride:null,docMissing:false,reorderReadback:false,
 terminalMode:false,sourceGuardValid:true,obsCounter:0,
 obsOverrides:[],mutateAfterFirst:null,
 mutationBeforeWrite:null,terminalSetError:false};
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
   result:{href:f.terminalMode?f.tab.url:'https://chatgpt.com/',ready:'complete'}}];
 }}};
 const context={crypto:crypto.webcrypto,TextEncoder,Uint8Array,
 structuredClone,chrome,Date,Set,Object,Array,Number,JSON,Promise,
 serializedStorageMutation:async op=>{if(f.lockError)throw Error('NO_LOCK');return op();},
 durableStateFingerprint:s=>JSON.stringify(s),
 sameDurableSerializedOwners:(x,y)=>x===y,
 recoveryOwnerFence:()=>()=>!f.blockedFence,
 readBoundChatGPTSessionIdentity:async()=>f.account,
 verifyArchivalSourceGuard:async()=>f.sourceGuardValid,
 inspectConversation:async()=>{
  await new Promise(resolve=>setTimeout(resolve,4));
  f.obsCounter++;
  if(f.obsCounter===2&&f.mutateAfterFirst)f.mutateAfterFirst(f);
  const snapshot={
   ok:true,observerDocumentId:f.p.documentId,
   href:f.tab.url,userCount:1,assistantCount:1,
   matchingUserIndex:0,latestTurnRole:'assistant',
   latestUserTurnKey:'exact-turn-77',
   latestAssistantSignature:'assistant-terminal-sig-1',
   userTurnStableKeys:['exact-turn-77'],
   userStrictRenderText:['same'],
   userExactTextVariants:[['same']],
   latestAssistantHasContent:true,
   latestAssistantPostResponseAction:true,
   busy:false,composerExists:true,composerText:'',
   accountChangedNotice:false,
   platformFailureBlocksSend:false,conversationLengthLimit:false
  };
  return f.obsOverrides[f.obsCounter-1]?
   {...snapshot,...f.obsOverrides[f.obsCounter-1]}:snapshot;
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
 const once=await f.native.reserveNativeCAS(f.state,f.p);
 assert(once&&once.durableVersion===2);
 assert.equal(f.writes,1);
 f.p.reservationOnly=false;
 f.p.creditOnly=true;
 f.p.terminalCreditRequested=true;
 f.p.expectedVersion=2;
 f.p.now=Date.now()+6000;
 // SYNTHETIC PHYSICAL REPORT: the production dispatcher must generate
 // this durable receipt itself after the real native call. No test Sends.
 const clickedAt=Date.now();
 f.data[f.key].physicalReports={'occurrence-2':{
  schema:'QA1425_NATIVE_OCCURRENCE_PHYSICAL_CALL_REPORTED_V1',
  runEpoch:f.p.runEpoch,occurrenceId:'run-1/1/2',
  occurrenceNonce:f.p.occurrenceNonce,attemptNonce:f.p.attemptNonce,
  tabId:f.p.tabId,windowId:f.p.windowId,documentId:f.p.documentId,
  creationNonce:f.p.creationNonce,accountDigest:f.p.accountDigest,
  promptDigest:ref.hash('same'),clickedAt,recordedAt:clickedAt,
  delivery:'UNCONFIRMED',replayAllowed:false}};
 f.tab.url='https://chatgpt.com/c/turn-77';
 f.terminalMode=true;
 return f;
}
(async()=>{
await check('terminal cannot credit an intent without a physical click report',async()=>{
 const f=await ready();
 delete f.data[f.key].physicalReports;
 assert.equal(await f.native.creditNativeCAS(f.state,f.p),null,
  'Durable possible-Send reservation alone is NOT physical Send proof');
 assert.equal(f.writes,1,'No terminal state commit without native click report');
});
await check('actual source native terminal writer publishes one verified occurrence and canonical state',async()=>{
 const f=await ready();
 const credit=await f.native.creditNativeCAS(f.state,f.p);
 assert(credit, 'credit did not commit');
 assert.equal(credit.credited,true);
 assert.equal(credit.physicalSendAuthorized,false);
 assert.equal(credit.dispatchAuthorized,false);
 assert.equal(f.writes,2);
 assert.deepEqual(f.data.automationState.queue,['same']);
 assert.equal(f.data.automationState.recentOccurrenceReceipts.length,2);
 const last=f.data.automationState.recentOccurrenceReceipts[1];
 assert.equal(last.kind,'VERIFIED_RESPONSE');
 assert.equal(last.id,'run-1/1/2');
 assert.equal(last.messageSha256,ref.hash('same'));
 assert.equal(last.userTurnKey,'exact-turn-77');
 const ledger=f.data[f.key];
 assert.equal(ledger.version,3);
 assert.equal(ledger.attempts['occurrence-2'].possibleSend,true);
 assert.equal(ledger.attempts['occurrence-2'].replayAllowed,false);
 assert.equal(ledger.terminalCredits['occurrence-2'].userTurnKey,'exact-turn-77');
 assert.equal(ledger.terminalCredits['occurrence-2'].schema,'QA1422_NATIVE_TERMINAL_ONCE_V1');
});
await check('duplicate terminal attempt after canonical credit is rejected',async()=>{
 const f=await ready();
 assert(await f.native.creditNativeCAS(f.state,f.p));
 assert.equal(await f.native.creditNativeCAS(f.state,f.p),null);
 assert.equal(f.writes,2);
});
const reject=[
 ['no native CAS reservation in storage',f=>{delete f.data[f.key].attempts['occurrence-2'];}],
 ['ledger version does not match',f=>{f.data[f.key].version=3;}],
 ['ledger historical nonce mutated',f=>{f.data[f.key].attempts['occurrence-2'].nonce='other';}],
 ['ledger terminal already claimed',f=>{f.data[f.key].terminalCredits={'occurrence-2':{userTurnKey:'turn'}};}],
 ['native physical report null',f=>{f.data[f.key].physicalReports=null;}],
 ['native physical report empty',f=>{f.data[f.key].physicalReports={};}],
 ['native click report schema forged',f=>{f.data[f.key].physicalReports['occurrence-2'].schema='WRONG';}],
 ['native click report attempt nonce mismatched',f=>{f.data[f.key].physicalReports['occurrence-2'].attemptNonce='other';}],
 ['native click report occurrence wrong',f=>{f.data[f.key].physicalReports['occurrence-2'].occurrenceId='run-1/1/3';}],
 ['native click report document changed',f=>{f.data[f.key].physicalReports['occurrence-2'].documentId='other';}],
 ['native click report account changed',f=>{f.data[f.key].physicalReports['occurrence-2'].accountDigest='other';}],
 ['native click report tab swapped',f=>{f.data[f.key].physicalReports['occurrence-2'].tabId=999;}],
 ['native click report text hash mismatch',f=>{f.data[f.key].physicalReports['occurrence-2'].promptDigest='other';}],
 ['native click report claims delivered',f=>{f.data[f.key].physicalReports['occurrence-2'].delivery='CONFIRMED';}],
 ['native click report is replayable',f=>{f.data[f.key].physicalReports['occurrence-2'].replayAllowed=true;}],
 ['native click report future-dated',f=>{f.data[f.key].physicalReports['occurrence-2'].recordedAt=f.p.now+1;}],
 ['native click report predates durable intent',f=>{f.data[f.key].physicalReports['occurrence-2'].clickedAt=1;}],
 ['native click report unknown extra data',f=>{f.data[f.key].physicalReports['occurrence-2'].rogue=true;}],
 ['native click report duplicate intent claim',f=>{
  f.data[f.key].physicalReports['duplicate']={...f.data[f.key].physicalReports['occurrence-2']};}],

 ['owner runEpoch changed',f=>{f.data.automationRunEpoch='other';}],
 ['saved state STOPPED',f=>{f.data.automationState.status='STOPPED';}],
 ['saved canonical queue altered',f=>{f.data.automationState.queue=['replaced','same'];}],
 ['saved original-source guard altered',f=>{f.data.automationState.archiveSourceGuard.sourceMessage='other';}],
 ['manual Stop pending',f=>{f.data.automationUserStop=true;}],
 ['Stop priority intent present',f=>{f.data.skipeonStopPriorityIntentV1={nonce:'stop'};}],
 ['session Stop fence active',f=>{f.session.skipeonStopRecoveryFenceV1='stop';}],
 ['source quarantine cannot re-verify',f=>{f.sourceGuardValid=false;}],
 ['account switched',f=>{f.account='different-account';}],
 ['physical tab still unsent root',f=>{f.tab.url='https://chatgpt.com/';}],
 ['physical tab is foreign route',f=>{f.tab.url='https://chatgpt.com/settings';}],
 ['physical tab loading',f=>{f.tab.status='loading';}],
 ['physical tab wrong window',f=>{f.tab.windowId=999;}],
 ['physical tab incognito',f=>{f.tab.incognito=true;}],
 ['physical tab pending another URL',f=>{f.tab.pendingUrl='https://example.com/';}],
 ['physical document changed',f=>{f.docOverride={documentId:'another',frameId:0,result:{href:f.tab.url,ready:'complete'}};}],
 ['physical document wrong frame',f=>{f.docOverride={documentId:f.p.documentId,frameId:1,result:{href:f.tab.url,ready:'complete'}};}],
 ['physical document missing',f=>{f.docMissing=true;}],
 ['physical document still loading',f=>{f.docOverride={documentId:f.p.documentId,frameId:0,result:{href:f.tab.url,ready:'loading'}};}],
 ['untrusted terminal observation',f=>{f.obsOverrides=[{ok:false}];}],
 ['missing user key',f=>{f.obsOverrides=[{latestUserTurnKey:''}];}],
 ['fallback user key',f=>{f.obsOverrides=[{latestUserTurnKey:'fallback-turn-123'}];}],
 ['missing assistant signature',f=>{f.obsOverrides=[{latestAssistantSignature:''}];}],
 ['wrong document observer',f=>{f.obsOverrides=[{observerDocumentId:'other'}];}],
 ['different physical observed URL',f=>{f.obsOverrides=[{href:'https://chatgpt.com/c/other'}];}],
 ['user text differs by one byte',f=>{f.obsOverrides=[{userStrictRenderText:['same ']}];}],
 ['unobservable exact user text',f=>{f.obsOverrides=[{userExactTextVariants:[['different']]}];}],
 ['unproven assistant completion',f=>{f.obsOverrides=[{latestAssistantPostResponseAction:false}];}],
 ['assistant still busy',f=>{f.obsOverrides=[{busy:true}];}],
 ['composer has unsubmitted draft',f=>{f.obsOverrides=[{composerText:'draft'}];}],
 ['account changed notice',f=>{f.obsOverrides=[{accountChangedNotice:true}];}],
 ['platform failure',f=>{f.obsOverrides=[{platformFailureBlocksSend:true}];}],
 ['different second physical user turn',f=>{f.obsOverrides=[{}, {latestUserTurnKey:'new-user-turn',userTurnStableKeys:['new-user-turn']}];}],
 ['different second assistant signature',f=>{f.obsOverrides=[{}, {latestAssistantSignature:'new-assistant'}];}],
 ['source physical tab changes after first observation',f=>{f.mutateAfterFirst=f=>{f.tab.url='https://chatgpt.com/c/different';};}],
 ['account changes between snapshots',f=>{f.mutateAfterFirst=f=>{f.account='other';};}],
 ['stop asserted between snapshots',f=>{f.mutateAfterFirst=f=>{f.data.automationUserStop=true;};}],
 ['missing native creditOnly gate',f=>{delete f.p.creditOnly;}],
 ['native creditOnly false',f=>{f.p.creditOnly=false;}],
 ['reservationOnly not explicitly false',f=>{f.p.reservationOnly=true;}],
 ['dispatchAuthorized true',f=>{f.p.dispatchAuthorized=true;}],
 ['in-memory currentMessage not empty',f=>{f.state.currentMessage='same';}],
 ['in-memory source witness changed',f=>{f.state.archiveSourceGuard.clickLatchedAt=999;}],
 ['in-memory revoked fence',f=>{f.blockedFence=true;}],
 ['native canonical lock unavailable',f=>{f.lockError=true;}]
];
for(const [name,mutate] of reject){
 await check('terminal writer rejects: '+name,async()=>{
  const f=await ready();
  mutate(f);
  assert.equal(await f.native.creditNativeCAS(f.state,f.p),null);
  assert.equal(f.writes,1,'failed terminal should never publish');
  assert.equal(f.data.automationState.recentOccurrenceReceipts.length,1);
 });
}
for(const [name,mutate] of [
 ['post-write storage rejection cannot retry credit',f=>{f.postWriteThrow=true;}],
 ['Stop changes at commit cannot grant second credit',f=>{f.changeStopAfterSet=true;}],
 ['epoch changes at commit cannot grant second credit',f=>{f.changeEpochAfterSet=true;}]
]){
 await check('terminal uncertain write fail closed: '+name,async()=>{
  const f=await ready();mutate(f);
  assert.equal(await f.native.creditNativeCAS(f.state,f.p),null);
  assert.equal(f.writes,2);
  assert.equal(f.data[f.key].version,3);
  assert.equal(f.data[f.key].terminalCredits['occurrence-2'].userTurnKey,'exact-turn-77');
  assert.equal(await f.native.creditNativeCAS(f.state,f.p),null);
  assert.equal(f.writes,2);
 });
}
await check('no native physical send added or invokeable via terminal writer',async()=>{
 const f=await ready();
 assert.equal(Object.hasOwn(f.native,'submit'),false);
 assert.equal(Object.hasOwn(f.native,'send'),false);
 assert.equal(Object.hasOwn(f.native,'clickOrConfirmSubmission'),false);
 assert.equal(f.writes,1);
});
const failures=results.filter(x=>!x.pass);
const report={schema:'QA1422-native-document-Chrome-terminal-double-proof-once-credit-source-bound-v1',
 sourceSHA256,tests:results.length,passing:results.length-failures.length,
 failing:failures.length,physicalSends:0,dispatchAuthorized:false,
 cases:results};
fs.writeFileSync(receipt,JSON.stringify(report,null,2));
console.log('QA1422_NATIVE_TERMINAL_CREDIT '+JSON.stringify({
 sourceSHA256,passing:report.passing,failing:report.failing,total:report.tests}));
if(failures.length)console.error(JSON.stringify(failures.slice(0,8)));
process.exitCode=failures.length?1:0;
})().catch(e=>{console.error(e.stack||e);process.exitCode=2;});
