'use strict';
const vm=require('node:vm'),fs=require('node:fs'),crypto=require('node:crypto');
const assert=require('node:assert/strict'),path=require('node:path');
const sourcePath=process.argv[2],prototypePath=process.argv[3],receiptPath=process.argv[4];
if(!sourcePath||!prototypePath||!receiptPath)throw Error('SOURCE_PROTO_RECEIPT_REQUIRED');
const raw=fs.readFileSync(sourcePath,'utf8');
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase();
const srcsha=sha(fs.readFileSync(sourcePath));
const start='// QA1379_NATIVE_QA132_BROWSER_WEBCRYPTO_START',end='// QA1379_NATIVE_QA132_BROWSER_WEBCRYPTO_END';
const a=raw.indexOf(start),b=raw.indexOf(end,a);
assert(a>=0&&b>a&&raw.indexOf(start,a+2)<0);
const block=raw.slice(a,b+end.length);
const native=vm.runInNewContext(block+'\nQA132_NATIVE_OCCURRENCE;',
 {crypto:crypto.webcrypto,TextEncoder,structuredClone,Uint8Array});
const P=require(path.resolve(prototypePath));
const norm=x=>JSON.parse(JSON.stringify(x));
const entries=[];
async function test(name,fn) {
 try{await fn();entries.push({name,pass:true});}
 catch(e){entries.push({name,pass:false,error:String(e.stack||e)});}
}
function fixtures(){
 const original='original',prompt='same';
 const guard={schema:'ARCHIVE_SOURCE_PRE_SEND_GUARD_V1',runEpoch:'run-1',
  sourceMessage:original,sourceTabId:11,sourceUrl:'https://chatgpt.com/c/abc',
   sourceUserCount:0,sourceUserKeys:'[]',
  documentId:'document-original',clickLatchedAt:100};
 const u={runEpoch:'run-1',message:original,replayAllowed:false,
  possibleSubmission:true,sourceTabId:11,sourceUrlAtSend:guard.sourceUrl,
  sourceClickIntentAt:100};
 const state={status:'RUNNING',phase:'READY',runEpoch:'run-1',
  cyclesCompleted:0,repeatSequence:[original,prompt,prompt],
  queue:[prompt,prompt],currentMessage:null,sendAttempt:0,
  submissionClickLatchedAt:null,submittedUserTurnCommitted:false,
  submittedUserTurnKey:null,archiveSourceGuard:guard,
  unresolvedSubmissions:[u],
  recentOccurrenceReceipts:[{id:'run-1/1/1',runEpoch:'run-1',
  cycle:1,ordinal:1,kind:'UNRESOLVED'}]};
 const env={stop:false,priorityStop:null,runEpoch:'run-1',isRunning:true,
  tabId:21,windowId:2,documentId:'new-document-2',accountDigest:'account-D',
  sourceAccountDigest:'account-D',creationNonce:'new-create-2',
  sourceCreationNonce:'old-create',occurrenceNonce:'occurrence-2',
  previousOccurrenceNonce:'occurrence-1',extensionCreated:true,
  authenticatedDocument:true,url:'https://chatgpt.com/',clickLatched:false,
  duplicateAttemptExists:false,manualStopPending:false,now:5000,
  stopEpoch:'session-fence-1',ownerFingerprint:'owner-fp-1',
  expectedVersion:1,attemptNonce:'native-attempt-2'};
 const durable={version:1,stop:false,priorityStop:null,runEpoch:'run-1',
  epoch:'session-fence-1',activeOwnerFingerprint:'owner-fp-1',attempts:{}};
 return {state,env,durable};
}
(async()=>{
const rawPayloads=[
 'same', 'Café 🍁 漢字', ['same','same'], ['different\nspaces','same'],
 {nested:{a:2},strings:['🔐','\t']},null,1,true,{},''];
for(let i=0;i<rawPayloads.length;i++){
 await test('browser WebCrypto exact Node SHA256 hash '+i,async()=>
  assert.equal(await native.hash(rawPayloads[i]),P.hash(rawPayloads[i])));
}
const {state,env,durable}=fixtures(),nativeOwner=await native.prepare(state,env),
 nodeOwner=P.prepare(state,env);
await test('native currentOccurrence exactly equals hardened reference',async()=>assert.deepEqual(
 norm(await native.currentOccurrence(state)),norm(P.currentOccurrence(state))));
await test('native prepare exactly equals hardened reference',async()=>assert.deepEqual(
 norm(nativeOwner),norm(nodeOwner)));
await test('browser ownerIntact true with canonical owner',async()=>
 assert.equal(await native.ownerIntact(state,env,nativeOwner),true));
await test('browser ownerIntact denies forged owner',async()=>
 assert.equal(await native.ownerIntact(state,env,{...nativeOwner,promptDigest:'fake'}),false));
const nativeDurable=await native.reserveAttempt(state,env,nativeOwner,durable);
const nodeDurable=P.reserveAttempt(state,env,nodeOwner,durable);
await test('browser one-use reservation exact detached CAS candidate',async()=>
 assert.deepEqual(norm(nativeDurable),norm(nodeDurable)));
await test('browser one-use attempt remains possible Send and nonreplayable',async()=>{
 const x=nativeDurable?.attempts?.['occurrence-2'];
 assert(x);assert.equal(x.possibleSend,true);assert.equal(x.replayAllowed,false);
 assert.equal(x.occurrenceId,'run-1/1/2');
});
const observation=(observedAt)=>({runEpoch:'run-1',occurrenceId:'run-1/1/2',
 creationNonce:'new-create-2',tabId:21,documentId:'new-document-2',
 accountDigest:'account-D',occurrenceNonce:'occurrence-2',
 promptDigest:P.hash('same'),url:'https://chatgpt.com/',
 userTurnKey:'physical-turn-2',assistantSignature:'assistant-terminal-2',
 observedAt,terminalConfirmed:true,originalSourceStillQuarantined:true});
const obs=[observation(6000),observation(7000)];
const env2={...env,now:8000,expectedVersion:2};
const terminal=await native.terminalCredit(state,env2,nativeOwner,nativeDurable,obs);
await test('browser terminalCredit exact detached candidate only',async()=>
 assert.deepEqual(norm(terminal),norm(P.terminalCredit(state,env2,nodeOwner,nodeDurable,obs))));
await test('browser terminal credit preserves original archived source and queue',async()=>{
 assert.deepEqual(state.queue,['same','same']);
 assert.equal(terminal.next.archiveSourceGuard.sourceMessage,'original');
 assert.equal(terminal.next.queue.length,1);
 assert.equal(terminal.next.recentOccurrenceReceipts[1].ordinal,2);
});
await test('browser terminal credit denies reused historical physical turn key',async()=>{
 const s=structuredClone(state);
 s.recentOccurrenceReceipts[0].userTurnKey='physical-turn-2';
 assert.equal(await native.terminalCredit(s,env2,nativeOwner,nativeDurable,obs),null);
});
await test('browser terminal credit denies single observation',async()=>
 assert.equal(await native.terminalCredit(state,env2,nativeOwner,nativeDurable,[obs[0]]),null));
await test('browser terminal credit denies duplicate physical observation object',async()=>
 assert.equal(await native.terminalCredit(state,env2,nativeOwner,nativeDurable,[obs[0],obs[0]]),null));
await test('browser terminal credit denies mismatched physical key',async()=>
 assert.equal(await native.terminalCredit(state,env2,nativeOwner,nativeDurable,[obs[0],{...obs[1],userTurnKey:'foreign'}]),null));
await test('browser terminal credit denies forged assistant signature',async()=>
 assert.equal(await native.terminalCredit(state,env2,nativeOwner,nativeDurable,[obs[0],{...obs[1],assistantSignature:'other'}]),null));
await test('browser terminal credit rejects two observations without final terminal',async()=>
 assert.equal(await native.terminalCredit(state,env2,nativeOwner,nativeDurable,[obs[0],{...obs[1],terminalConfirmed:false}]),null));
const variants=[
 ['safetyHold',s=>s.safetyHold={kind:'POSSIBLE_SEND_ORIGINAL'}],
 ['requiresReview',s=>s.requiresReview=true],
 ['acknowledgementReviewHold',s=>s.acknowledgementReviewHold=true],
 ['activeRollover',s=>s.conversationRollover={reason:'SOURCE_REVIEW_PENDING'}],
 ['inheritedClick',s=>s.submissionClickLatchedAt=100],
 ['staleReservation',s=>s.heldIdleDistinctSuccessorReservation={nonce:'stale'}],
 ['stalePrepared',s=>s.heldIdleDistinctSuccessorPrepared={nonce:'stale'}],
 ['staleOwner',s=>s.heldIdleDistinctSuccessorOwner={nonce:'stale'}],
 ['priorNativeDispatch',s=>s.nativePhysicalSendAttempt={nonce:'prior'}],
 ['archivalIntent',s=>s.archivalProvisionalIntent={nonce:'prior'}],
 ['preClickFailure',s=>s.preClickFailureWitness={kind:'FAIL'}],
 ['previousOutcome',s=>s.lastAttemptOutcome={kind:'UNCERTAIN_CLICK'}],
 ['tabRecreationPending',s=>s.tabRecreationPending={nonce:'pending'}],
 ['queueCorruption',s=>s.queue=['forged','same']],
 ['sourceGuardCorruption',s=>s.archiveSourceGuard.sourceMessage='other'],
 ['duplicateArchivedSend',s=>s.unresolvedSubmissions.push({...s.unresolvedSubmissions[0]})],
 ['futureOrWrongEpoch',s=>s.runEpoch='new-epoch']
];
for(const [name,change] of variants){
 await test('browser native source denies '+name,async()=>{
  const f=fixtures();change(f.state);
  assert.equal(await native.currentOccurrence(f.state),null);
  assert.equal(await native.prepare(f.state,f.env),null);
  assert.equal(await native.reserveAttempt(f.state,f.env,nativeOwner,f.durable),null);
 });
}
for(const [name,change] of [
 ['manualStop',p=>p.stop=true],['priorityStop',p=>p.priorityStop={nonce:'stop'}],
 ['changedRunEpoch',p=>p.runEpoch='different'],['foreignAccount',p=>p.accountDigest='other'],
 ['reusedCreationNonce',p=>p.creationNonce='old-create'],
 ['reusedOccurrenceNonce',p=>p.occurrenceNonce='occurrence-1'],
 ['nonChromeTarget',p=>p.url='https://example.com/'],
 ['notAuthenticatedDocument',p=>p.authenticatedDocument=false],
 ['alreadyClickLatched',p=>p.clickLatched=true],
 ['manualStopPending',p=>p.manualStopPending=true]
]){
 await test('browser native preflight denies '+name,async()=>{
  const f=fixtures();change(f.env);
  assert.equal(await native.prepare(f.state,f.env),null);
 });
}
await test('browser CAS rejects stale durable version',async()=>{
 const stale={...durable,version:3};
 assert.equal(await native.reserveAttempt(state,env,nativeOwner,stale),null);
});
await test('browser CAS rejects duplicate physical attempt',async()=>{
 const dup={...durable,attempts:{'occurrence-2':nativeDurable.attempts['occurrence-2']}};
 assert.equal(await native.reserveAttempt(state,env,nativeOwner,dup),null);
});
await test('browser CAS rejects changed stop epoch',async()=>{
 const stale={...durable,epoch:'new-stop'};
 assert.equal(await native.reserveAttempt(state,env,nativeOwner,stale),null);
});
await test('browser CAS rejects unsafe historical intent entry',async()=>{
 const corrupt={...durable,attempts:{old:{...nativeDurable.attempts['occurrence-2'],occurrenceNonce:'old',replayAllowed:true}}};
 assert.equal(await native.reserveAttempt(state,env,nativeOwner,corrupt),null);
});
await test('browser port is invoked from archived READY multi branch',async()=>{
 assert(/await QA132_NATIVE_OCCURRENCE\.currentOccurrence\(state\)/.test(raw));
 assert(raw.includes('state.queue.length>1'));
 assert(raw.includes('state.queue.length===1'));
});
await test('browser port cannot authorize an irreversible Send',async()=>{
 assert.equal(Object.hasOwn(native,'dispatch'),false);
 assert.equal(Object.hasOwn(native,'clickOrConfirmSubmission'),false);
 assert.equal(nativeOwner.dispatchAuthorized,false);
 assert.equal(nativeOwner.creditAuthorized,false);
 assert.equal(nativeOwner.terminalAccepted,false);
});

// New negative assertions. These do not replace or waive the 57 original
// parity cases; the source must reject incomplete and ambiguous provenance.
for(const [name,change] of [
 ['missing source user keys',s=>delete s.archiveSourceGuard.sourceUserKeys],
 ['missing source user count',s=>delete s.archiveSourceGuard.sourceUserCount],
 ['noncanonical serialized user keys',s=>{
   s.archiveSourceGuard.sourceUserCount=1;
   s.archiveSourceGuard.sourceUserKeys='[ "user-a" ]';}],
 ['duplicated archived user key',s=>{
   s.archiveSourceGuard.sourceUserCount=2;
   s.archiveSourceGuard.sourceUserKeys='["user-a","user-a"]';}],
 ['archived user count disagrees with keys',s=>{
   s.archiveSourceGuard.sourceUserCount=1;
   s.archiveSourceGuard.sourceUserKeys='[]';}]
]){
 await test('source-exact browser rejects '+name,async()=>{
   const x=fixtures();
   change(x.state);
   assert.equal(await native.currentOccurrence(x.state),null);
   assert.equal(await native.prepare(x.state,x.env),null);
   assert.equal(await native.reserveAttempt(x.state,x.env,nativeOwner,x.durable),null);
 });
}
const failures=entries.filter(x=>!x.pass);
const output={schema:'QA1379-real-native-source-WebCrypto-QA132-protocol-analytical-parity-v1',
 sourceSHA256:srcsha,existingHardenedPrototypeSHA256:sha(fs.readFileSync(prototypePath)),
 totalCases:entries.length,passing:entries.length-failures.length,failing:failures.length,
 nativeBrowserWebCryptoUsed:true,sourceWorkerWiredReadOnly:true,productionSendAuthorized:false,
 cases:entries};
fs.writeFileSync(receiptPath,JSON.stringify(output,null,2));
console.log('NATIVE_QA132_SOURCE_PARITY '+JSON.stringify({passed:output.passing,
 failing:output.failing,sourceSHA256:srcsha}));
if(failures.length){console.error(JSON.stringify(failures.slice(0,7)));process.exitCode=1;}
})().catch(e=>{console.error(e.stack||e);process.exitCode=2;});
