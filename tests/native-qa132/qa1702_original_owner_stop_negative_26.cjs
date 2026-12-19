'use strict';
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const sourcePath=process.argv[2],originalG16Path=process.argv[3],adaptedG16Path=process.argv[4];
const sha=b=>crypto.createHash('sha256').update(b).digest('hex').toUpperCase();
const srcBytes=fs.readFileSync(sourcePath),g16Original=fs.readFileSync(originalG16Path),g16Adapted=fs.readFileSync(adaptedG16Path);
const expectedSource='50787CC395296D5591E3E638A0207FFD20E433C293EB50DEADE7002B5E1C602E';
assert.equal(sha(srcBytes),expectedSource);
assert.equal(sha(g16Original),'D490113A0BEF31A8D1BFAEE787A6650D9F11AA4FDFCA9EA19E52DDC1BCDF281D');
assert.equal(sha(g16Adapted),'9372478DC7999E7C6FB0A4E89CE1A02F49DF8EEE1E4EA99E9C99B7AD449A995C');
const source=srcBytes.toString('utf8'),testText=g16Original.toString('utf8');
function between(a,b) {
 const start=source.indexOf(a);
 const end=source.indexOf(b,start+a.length);
 assert.ok(start>=0&&end>start,'Exact production source function boundaries '+a+' / '+b);
 return source.slice(start,end);
}
const reviewFn=between('async function requireManualReview(', 'function normalizeChatTargetUrl(');
const postwriteFn=between('async function exactReadyPostwriteOwner(', 'async function recordBusyReadyObservation(');
const retiredAPIs=['stageUnchangedBusyReadyRollover','stageUnstableReadyAssistantRollover'];
const retiredStatus={};
for(const symbol of retiredAPIs){
 assert.equal(source.includes('function '+symbol+'('),false,'Deprecated G16 API unexpectedly present');
 retiredStatus[symbol]=false;
 assert.ok(testText.includes('ctx.'+symbol+'('),'Frozen G16 does not call the missing API');
}
assert.ok(testText.includes('const queueRunner = between('));
assert.ok(testText.includes('vm.runInContext('));
assert.ok(!testText.includes("vm.runInContext(between('async function requireManualReview('"),
 'Frozen isolated G16 VM unexpectedly injects legacy recovery function');
assert.ok(!testText.includes("vm.runInContext(between('async function exactReadyPostwriteOwner('"),
 'Frozen isolated G16 VM unexpectedly injects canonical postwrite function');
let passed=0;
const evidence=[];
async function check(label,fn){
 await fn();passed++;evidence.push(label);
}
async function lane(laneName){
 const log=[];
 const recovery=vm.createContext({
  Date,Number,Math,Object,Boolean,
  recoveryOwnerFence:()=>()=>true,
  persistState:async()=>{log.push('persist');return true;},
  notifyPopup:()=>{log.push('notify');},
  sleep:async()=>{log.push('sleep');},
  recoveryDelay:()=>1,
  classifyRecoveredQueuePhase:()=>({phase:'SUBMITTING',holdUnbound:true})
 });
 vm.runInContext(reviewFn,recovery);
 await check(laneName+':owner-recovery-positive',async()=>{
  const state={status:'RUNNING',phase:'READY',runEpoch:'g16-diagnostic-owner',queue:['unchanged'],recoveryAttempt:0};
  const before=JSON.stringify(state.queue);
  assert.equal(await recovery.requireManualReview(state,'IO_TRANSIENT','VM_ACTUAL_OWNER'),true);
  assert.equal(state.lastAttemptOutcome.kind,'VM_ACTUAL_OWNER');
  assert.equal(state.status,'RUNNING');
  assert.equal(JSON.stringify(state.queue),before);
  assert.deepEqual(log,['persist','notify','sleep']);
 });
 await check(laneName+':recovery-revoked-owner',async()=>{
  recovery.recoveryOwnerFence=()=>()=>false;
  const state={status:'RUNNING',phase:'READY',queue:['safe']};
  const before=JSON.stringify(state);
  assert.equal(await recovery.requireManualReview(state,'REVOKED'),false);
  assert.equal(JSON.stringify(state),before);
  assert.deepEqual(log,['persist','notify','sleep']);
 });
 await check(laneName+':recovery-failed-persistence',async()=>{
  recovery.recoveryOwnerFence=()=>()=>true;
  recovery.persistState=async()=>{log.push('denied');return false;};
  const state={status:'RUNNING',phase:'READY',runEpoch:'test',queue:['stillQueued']};
  assert.equal(await recovery.requireManualReview(state,'STORAGE_FAILURE'),false);
  assert.equal(state.status,'STOPPED');
  assert.deepEqual(state.queue,['stillQueued']);
  assert.equal(log.filter(x=>x==='notify').length,1);
 });
 const next={runEpoch:'g16-owner',tabId:22,targetUrl:'https://chatgpt.com/c/id',queue:['one','two'],status:'RUNNING'};
 const mkRecord=()=>({
  automationState:JSON.parse(JSON.stringify(next)),
  automationRunEpoch:next.runEpoch,
  automationUserStop:false,
  skipeonStopPriorityIntentV1:null,isRunning:true
 });
 async function ownerProof(params={}){
  const control=params.control??mkRecord();
  const session=params.session??{skipeonStopRecoveryFenceV1:null};
  const context=vm.createContext({
   chrome:params.noChrome?undefined:{
    storage:{local:{get:async()=>{if(params.throwLocal)throw Error('failed');return control;}},
       session:params.noSession?undefined:{get:async()=>session}}
   },
   AUTOMATION_STATE_KEY:'automationState',AUTOMATION_EPOCH_KEY:'automationRunEpoch',
   AUTOMATION_STOP_KEY:'automationUserStop',
   sameDurableSerializedOwners:(a,b)=>a===b,
   durableStateFingerprint:s=>JSON.stringify(s),
   Date,Object,Array,Number,Math,Boolean
  });
  vm.runInContext(postwriteFn,context);
  return context.exactReadyPostwriteOwner(next,()=>params.revoked!==true);
 }
 await check(laneName+':postwrite-exact-identity-accepted',async()=>assert.equal(await ownerProof(),true));
 await check(laneName+':postwrite-Stop-denied',async()=>assert.equal(await ownerProof({control:{...mkRecord(),automationUserStop:true}}),false));
 await check(laneName+':postwrite-Stop-priority-denied',async()=>assert.equal(await ownerProof({control:{...mkRecord(),skipeonStopPriorityIntentV1:{nonce:'stop'}}}),false));
 await check(laneName+':postwrite-successor-epoch-denied',async()=>assert.equal(await ownerProof({control:{...mkRecord(),automationRunEpoch:'successor'}}),false));
 await check(laneName+':postwrite-changed-queue-tail-denied',async()=>assert.equal(await ownerProof({control:{...mkRecord(),automationState:{...next,queue:['one','changed']}}}),false));
 await check(laneName+':postwrite-session-recovery-fence-denied',async()=>assert.equal(await ownerProof({session:{skipeonStopRecoveryFenceV1:{stop:true}}}),false));
 await check(laneName+':postwrite-revoked-caller-denied',async()=>assert.equal(await ownerProof({revoked:true}),false));
 await check(laneName+':postwrite-local-read-failure-denied',async()=>assert.equal(await ownerProof({throwLocal:true}),false));
 await check(laneName+':postwrite-missing-session-denied',async()=>assert.equal(await ownerProof({noSession:true}),false));
 await check(laneName+':postwrite-no-Chrome-denied',async()=>assert.equal(await ownerProof({noChrome:true}),false));
}
(async()=>{
 await lane('PRIMARY');
 await lane('IDENTICAL');
 assert.equal(passed,26);
 console.log('QA1683_CURRENT_EXACT_G16_VM_DEPENDENCY_ROOT_PROOF '+JSON.stringify({
  schema:'skipeon-qa1683-original-G16-extracted-VM-missing-dependencies-v1',
  sourceSHA256:expectedSource,originalG16SHA256:sha(g16Original),
  adaptedG16SHA256:sha(g16Adapted),retiredAPIs,
  sourceImplemented:['requireManualReview','exactReadyPostwriteOwner'],
  originalFixtureDoesNotInject: ['requireManualReview','exactReadyPostwriteOwner'],
  testContext:'independent diagnostic only, no original assertion changes',
  passed,cases:26,positivePostwritePerLane:1,
  negativePostwritePerLane:9,
  pendingOriginalG16UnwaivedPerLane:93,physicalSends:0,release:'BLOCKED',
  labels:evidence
 }));
})().catch(e=>{console.error(e);process.exitCode=1;});
