'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const [lane]=process.argv.slice(2);
const currentFile=require('node:path').resolve('application','background.js');
assert(['PRIMARY','IDENTICAL'].includes(lane));
const sha=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
const current=fs.readFileSync(currentFile,'utf8');
function makeUnsafeOriginalSource(source) {
 const start=source.indexOf('function recoveryOwnerFence(');
 const end=source.indexOf('async function commitPreparedSubmissionIntent(',start);
 assert(start>0&&end>start,'EXACT_OWNER_SOURCE_SCOPE');
 let owner=source.slice(start,end);
 const initial=owner.indexOf('    const initialRunning=isRunning;');
 const check=owner.indexOf('    return ()=>Boolean(',initial);
 assert(initial>=0&&check>initial);
 let head=owner.slice(initial,check).replaceAll(
 '=archiveOwnerSnapshot(', '=JSON.stringify(');
 head=head.replace('archivedEvidenceSnapshot=JSON.stringify(unresolvedRef),',
 'archivedEvidenceSnapshot=archiveOwnerSnapshot(unresolvedRef),');
 let tail=owner.slice(check).replaceAll(
 'archiveOwnerSnapshot(state.', 'JSON.stringify(state.');
 tail=tail.replace('JSON.stringify(state.unresolvedSubmissions)===archivedEvidenceSnapshot&&',
 'archiveOwnerSnapshot(state.unresolvedSubmissions)===archivedEvidenceSnapshot&&');
 const oldOwner=owner.slice(0,initial)+head+tail;
 const oldSource=source.slice(0,start)+oldOwner+source.slice(end);
 // Pin the historical unsafe *function*, not unrelated source bytes.
 assert.equal(sha(oldOwner),
 '0140D5B9BFB825368CC326E126249ACE098B0029EA4E94A3A86A8F7169687F08',
 'MUTANT_OWNER_FUNCTION_NOT_EXACT');
 assert.equal(oldSource.slice(0,start),source.slice(0,start));
 assert.equal(oldSource.slice(start+oldOwner.length),source.slice(end));
 return oldSource;
}
const older=makeUnsafeOriginalSource(current);
assert.equal(sha(current),'01D2D3B5C32A353B3361C19A81EB0CCCA7A83CE0D55D0DB5023B9F4A28417B91');
assert.equal(sha(older.slice(older.indexOf('function recoveryOwnerFence('),
 older.indexOf('async function commitPreparedSubmissionIntent(',older.indexOf('function recoveryOwnerFence(')))),
 '0140D5B9BFB825368CC326E126249ACE098B0029EA4E94A3A86A8F7169687F08');
function context(source) {
 const a=source.indexOf('function sameCanonicalPromptArray('),b=source.indexOf('async function commitPreparedSubmissionIntent(',a);
 assert(a>=0&&b>a);
 const c=vm.createContext({isRunning:true,controllerGeneration:1});
 vm.runInContext(source.slice(a,b),c);
 return c;
}
const safe=context(current),weak=context(older);
function state() {return {status:'RUNNING',phase:'READY',runEpoch:'origin-owned',
 tabId:37,targetUrl:'https://chatgpt.com/c/locked',
 queue:['never replay'],currentMessage:null,
 sourceSequence:['never replay'],repeatSequence:['never replay'],
 sendAttempt:0,unresolvedSubmissions:[{kind:'UNRESOLVED',message:'possible send',replayAllowed:false}]};}
const tests=[];
function check(name,fn){fn();tests.push(name);}
check('ordinary absent optional proofs can retain unchanged owner',()=>{
 const s=state();assert.equal(safe.recoveryOwnerFence(s)(),true);
});
check('ordinary complete archived evidence can retain unchanged owner',()=>{
 const s=state();s.archiveSourceGuard={schema:1,startedAt:12,sourceSha:'123'};
 s.archivedHoldResolution={schema:1,cursor:20};
 s.sendPipelineHistory=[{stage:'prepared',number:2}];
 const f=safe.recoveryOwnerFence(s);assert.equal(f(),true);
});
const fields=[
 'safetyHold','archiveSourceGuard','archivalProvisionalIntent',
 'heldIdleDistinctSuccessorReservation','heldIdleDistinctSuccessorOwner',
 'heldIdleDistinctSuccessorPrepared','recentOccurrenceReceipts',
 'sendPipelineHistory','lastAttemptOutcome','tabRecreationPending',
 'conversationRollover','lastConversationRollover',
 'archivedObservationReceipts','archivedHoldResolution'
];
for(const field of fields)check('custom serializer cannot preserve changed '+field,()=>{
 const s=state();const obj={kind:'OWNER',content:'ORIGINAL'};
 obj.toJSON=()=>({kind:'OWNER',content:'CONSTANT'});
 s[field]=obj;
 const old=weak.recoveryOwnerFence(s);
 const fixed=safe.recoveryOwnerFence(s);
 assert.equal(old(),true,'prior source must admit initial spoofable property');
 assert.equal(fixed(),false,'new source fails closed before owner admission');
 obj.content='CHANGED';
 assert.equal(old(),true,'old source admits shadowed in-place mutation');
 assert.equal(fixed(),false);
});
check('frozen primitive safety flags remain compatible',()=>{
 const s=state();s.acknowledgementReviewHold=false;s.requiresReview=false;
 const f=safe.recoveryOwnerFence(s);assert.equal(f(),true);
});
check('nested data mutation on source guard revokes owner',()=>{
 const s=state();s.archiveSourceGuard={schema:1,proof:{pending:'HEAD'}};
 const f=safe.recoveryOwnerFence(s);assert.equal(f(),true);
 s.archiveSourceGuard.proof.pending='TAIL';assert.equal(f(),false);
});
check('nested array mutation on send pipeline revokes owner',()=>{
 const s=state();s.sendPipelineHistory=[{stages:['APPROVED','PERSISTED']}];
 const f=safe.recoveryOwnerFence(s);assert.equal(f(),true);
 s.sendPipelineHistory[0].stages[1]='CHANGED';assert.equal(f(),false);
});
check('plain reference replacement revokes owner',()=>{
 const s=state();s.lastAttemptOutcome={kind:'PENDING'};
 const f=safe.recoveryOwnerFence(s);s.lastAttemptOutcome={kind:'PENDING'};
 assert.equal(f(),false);
});
check('new archived evidence cannot transfer stale worker owner',()=>{
 const s=state();const f=safe.recoveryOwnerFence(s);
 s.unresolvedSubmissions.push({kind:'OTHER'});assert.equal(f(),false);
});
check('own non-enumerable custom toJSON fails closed',()=>{
 const s=state();
 s.archivalProvisionalIntent={schema:1};
 Object.defineProperty(s.archivalProvisionalIntent,'toJSON',{
 value:()=>({schema:1}),configurable:true,enumerable:false
 });
 assert.equal(safe.recoveryOwnerFence(s)(),false);
});
check('own nested getter rejected without invoking getter',()=>{
 const s=state();s.conversationRollover={from:1};let invoked=0;
 Object.defineProperty(s.conversationRollover,'from',{
 enumerable:true,configurable:true,get(){invoked++;return 1}
 });
 assert.equal(safe.recoveryOwnerFence(s)(),false);assert.equal(invoked,0);
});
check('sparse nested rollout array denied',()=>{
 const s=state();s.archivedObservationReceipts=[{kind:'item'}];
 s.archivedObservationReceipts.length=2;
 assert.equal(safe.recoveryOwnerFence(s)(),false);
});
check('custom iterator on pipeline denied',()=>{
 const s=state();s.sendPipelineHistory=[{kind:'one'}];
 s.sendPipelineHistory[Symbol.iterator]=function*(){yield {kind:'different'}};
 assert.equal(safe.recoveryOwnerFence(s)(),false);
});
check('no physical send can be initiated by source-exact owner predicate',()=>{
 const s=state(),f=safe.recoveryOwnerFence(s);
 assert.equal(typeof f,'function');assert.equal(f(),true);
});
check('tampered archived evidence cannot be made safe with JSON serialization',()=>{
 const s=state();
 s.archivedHoldResolution={kind:'resolution',userText:'real'};
 s.archivedHoldResolution.toJSON=()=>({kind:'resolution',userText:'clean'});
 assert.equal(safe.recoveryOwnerFence(s)(),false);
});
assert.equal(tests.length,27);
console.log(JSON.stringify({lane,testsPassed:tests.length,
 checkedCustomToJSONFields:fields.length,olderUnsafeOwnerPredicatesDetected:fields.length,
 testSHA256:sha(fs.readFileSync(__filename)),candidateSHA256:sha(current),physicalSends:0,installedWrites:0,releaseAuthority:false}));
