'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const [lane]=process.argv.slice(2);
const sha=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
const {restoreRebootFence}=require('./qa_reboot_predecessor_reconstruct.cjs');
const {restoreReadyFence}=require('./qa_ready_predecessor_reconstruct.cjs');
const {restoreCanonicalLength}=require('./qa_canonical_length_predecessor_reconstruct.cjs');
const {restorePostwriteOwner}=require('./qa_postwrite_predecessor_reconstruct.cjs');
const {restoreReadyDigest}=require('./qa_ready_digest_predecessor_reconstruct.cjs');
const {restoreQA132Ledger}=require('./qa_ledger_predecessor_reconstruct.cjs');
const {restoreQA132Suffix}=require('./qa_suffix_predecessor_reconstruct.cjs');
const {restoreUpdateFence}=require('./qa_update_fence_predecessor_reconstruct.cjs');
const {restoreSubmissionBaseline}=require('./qa_submission_baseline_predecessor_reconstruct.cjs');
const {restoreCycleOwnData}=require('./qa_cycle_own_data_predecessor_reconstruct.cjs');
const {restoreRenderedOwnData}=require('./qa_rendered_own_data_predecessor_reconstruct.cjs');
const {restoreSubmissionSnapshot}=require('./qa_submission_snapshot_predecessor_reconstruct.cjs');
const updated=fs.readFileSync(require('node:path').resolve('application','background.js'),'utf8');
const {restoreImmutablePreviousSource}=require('./qa_v4_reconstitute_previous_immutable_source.cjs');
const predecessorSource=restoreImmutablePreviousSource(updated);
const reconstructed=restoreQA132Ledger(restoreQA132Suffix(restoreUpdateFence(restoreSubmissionBaseline(restoreSubmissionSnapshot(restoreRenderedOwnData(restoreCycleOwnData(predecessorSource)))))));
const start=reconstructed.indexOf('    // QA132 dispatch-phase input root fix: read only OWN boolean data.');
const end=reconstructed.indexOf('    // QA322: A durable PREPARED successor',start);
assert(start>=0 && end>start,'Expected actual source phase guard missing');
let original=restoreReadyFence(restoreCanonicalLength(restorePostwriteOwner(restoreReadyDigest(reconstructed.slice(0,start)+reconstructed.slice(end)))));
const inverse=[
 ['if (hasArchivedSourceGuard && !requestedVerify)','if (hasArchivedSourceGuard && options.verifiedOnly!==true)'],
 ['const prepareOnly=requestedPrepare;','const prepareOnly=options.prepareOnly===true;'],
 ['const verifiedOnly=requestedVerify;','const verifiedOnly=options.verifiedOnly===true;']
];
for(const [newText,oldText] of inverse) {
 assert.equal(original.split(newText).length,2,'Unexpected source mutation outside narrow guard');
 original=original.replace(newText,oldText);
}

// Reconstruct the exact historical predecessor by reversing ONLY the four
// separately SHA-pinned, source-bound array-capture edits.
for (const [current,prior] of [
 ['queueItems=Array.isArray(queue)?ownArchiveShallowSnapshot(queue):null,','queueItems=Array.isArray(queue)?queue.slice():null,'],
 ['repeatItems=Array.isArray(repeatRef)?ownArchiveShallowSnapshot(repeatRef):repeatRef,','repeatItems=Array.isArray(repeatRef)?repeatRef.slice():repeatRef,'],
 ['sourceItems=Array.isArray(sourceRef)?ownArchiveShallowSnapshot(sourceRef):sourceRef,','sourceItems=Array.isArray(sourceRef)?sourceRef.slice():sourceRef,'],
 ['? ownArchiveShallowSnapshot(state.userTurnKeysBefore) : state.userTurnKeysBefore,','? state.userTurnKeysBefore.slice() : state.userTurnKeysBefore,']
]) {
 assert.equal(original.split(current).length,2,'Unexpected extra source mutation beyond own-array capture');
 original=original.replace(current,prior);
}

original=restoreRebootFence(original);
assert.equal(sha(original),'6295EB8CDB035D9F958C43F56EEE937439B7463CCD8A41B9A353AAA354F97D0E');
assert.equal(sha(updated),'DC90C9D40DAF782C53F93C2862461893F47D28B5CE479A16F2F933ED1AF1C0D0');
assert(['PRIMARY','IDENTICAL'].includes(lane));
const func=x=>{const a=x.indexOf('async function clickOrConfirmSubmission('),b=x.indexOf('\n}\n',a)+2;assert(a>0&&b>a);return x.slice(a,b)};
let trials=[];
function make(source){
 const trace={calls:0,phaseValues:[],reads:0};
 const ctx=vm.createContext({
  withPageReadDeadline:async x=>x,
  chrome:{scripting:{executeScript:async opts=>{
    trace.calls++;trace.phaseValues.push(opts.args.slice(10,12));
    return [{result:{submitted:false,clicked:false,uncertain:false,reason:'stubbed-no-click'}}];
  }}},
  normalizeChatTargetUrl:x=>x,
  CHATGPT_PLATFORM_FAILURE_CATALOG:[],
  Date,Math,Boolean,Number,Array,Object,String
 });
 vm.runInContext(func(source),ctx);
 return {ctx,trace};
}
const state=()=>({tabId:33,targetUrl:'https://chatgpt.com/c/foo',runEpoch:'R',
 currentMessage:'Queued safety prompt',userCountBefore:0,userTurnKeysBefore:[],
 maxUserTurnOrdinalBefore:null,automaticSendRecoveries:0,recoveryReason:'',
 dispatchObservationIntentAt:null,submissionClickLatchedAt:null});
async function run(name,fn){await fn();trials.push(name)}
(async()=>{
await run('old source both-true phase actually reaches renderer -- mutant',async()=>{
 const x=make(original);await x.ctx.clickOrConfirmSubmission(state(),{prepareOnly:true,verifiedOnly:true});
 assert.equal(x.trace.calls,1);assert.equal(JSON.stringify(x.trace.phaseValues),JSON.stringify([[true,true]]));
});
await run('new source both true phase denied',async()=>{
 const x=make(updated);let r=await x.ctx.clickOrConfirmSubmission(state(),{prepareOnly:true,verifiedOnly:true});
 assert.equal(x.trace.calls,0);assert.equal(r.clicked,false);assert.equal(r.uncertain,true);
});
await run('new source own getter prepare denied without invocation',async()=>{
 const x=make(updated);const opt={verifiedOnly:true};let n=0;Object.defineProperty(opt,'prepareOnly',{get(){n++;throw Error('unsafe')}});
 const r=await x.ctx.clickOrConfirmSubmission(state(),opt);
 assert.equal(n,0);assert.equal(x.trace.calls,0);assert.equal(r.clicked,false);
});
await run('new source own getter verify denied without invocation',async()=>{
 const x=make(updated);const opt={prepareOnly:true};let n=0;Object.defineProperty(opt,'verifiedOnly',{get(){n++;return true}});
 const r=await x.ctx.clickOrConfirmSubmission(state(),opt);
 assert.equal(n,0);assert.equal(x.trace.calls,0);assert.equal(r.clicked,false);
});
await run('new source throwing own-key descriptor proxy denied',async()=>{
 const x=make(updated);const opt=new Proxy({verifiedOnly:true},{getOwnPropertyDescriptor(){throw Error('unsafe')}});const r=await x.ctx.clickOrConfirmSubmission(state(),opt);
 assert.equal(x.trace.calls,0);assert.equal(r.clicked,false);
});
await run('new source valid own prepare reaches stub with prepare true',async()=>{
 const x=make(updated);await x.ctx.clickOrConfirmSubmission(state(),{prepareOnly:true});
 assert.equal(x.trace.calls,1);assert.equal(JSON.stringify(x.trace.phaseValues),JSON.stringify([[true,false]]));
});
await run('new source valid own verified reaches stub with verify true',async()=>{
 const x=make(updated);await x.ctx.clickOrConfirmSubmission(state(),{verifiedOnly:true});
 assert.equal(x.trace.calls,1);assert.equal(JSON.stringify(x.trace.phaseValues),JSON.stringify([[false,true]]));
});
await run('new source valid verify with prepare false reaches stub',async()=>{
 const x=make(updated);await x.ctx.clickOrConfirmSubmission(state(),{verifiedOnly:true,prepareOnly:false});
 assert.equal(x.trace.calls,1);assert.equal(JSON.stringify(x.trace.phaseValues),JSON.stringify([[false,true]]));
});
await run('new source valid prepare with verify false reaches stub',async()=>{
 const x=make(updated);await x.ctx.clickOrConfirmSubmission(state(),{verifiedOnly:false,prepareOnly:true});
 assert.equal(x.trace.calls,1);assert.equal(JSON.stringify(x.trace.phaseValues),JSON.stringify([[true,false]]));
});
await run('new source inherited verified true cannot elevate mode',async()=>{
 const x=make(updated);const opt=Object.create({verifiedOnly:true});await x.ctx.clickOrConfirmSubmission(state(),opt);
 assert.equal(x.trace.calls,1);assert.equal(JSON.stringify(x.trace.phaseValues),JSON.stringify([[false,false]]));
});
await run('new source inherited prepare true cannot elevate mode',async()=>{
 const x=make(updated);const opt=Object.create({prepareOnly:true});await x.ctx.clickOrConfirmSubmission(state(),opt);
 assert.equal(x.trace.calls,1);assert.equal(JSON.stringify(x.trace.phaseValues),JSON.stringify([[false,false]]));
});
await run('new source inherited getter cannot execute and cannot elevate',async()=>{
 const x=make(updated);let count=0;const prot={};Object.defineProperty(prot,'verifiedOnly',{get(){count++;throw Error('unsafe')}});
 const opt=Object.create(prot);await x.ctx.clickOrConfirmSubmission(state(),opt);
 assert.equal(count,0);assert.equal(x.trace.calls,1);assert.equal(JSON.stringify(x.trace.phaseValues),JSON.stringify([[false,false]]));
});
await run('new source bare legacy call remains reachable',async()=>{
 const x=make(updated);await x.ctx.clickOrConfirmSubmission(state());
 assert.equal(x.trace.calls,1);assert.equal(JSON.stringify(x.trace.phaseValues),JSON.stringify([[false,false]]));
});
await run('new source empty legacy options remain reachable',async()=>{
 const x=make(updated);await x.ctx.clickOrConfirmSubmission(state(),{});
 assert.equal(x.trace.calls,1);assert.equal(JSON.stringify(x.trace.phaseValues),JSON.stringify([[false,false]]));
});
await run('new source null options fail before state access',async()=>{
 const x=make(updated);let reads=0;const s=new Proxy(state(),{get(){reads++;throw Error('read')}});
 const r=await x.ctx.clickOrConfirmSubmission(s,null);
 assert.equal(x.trace.calls,0);assert.equal(reads,0);assert.equal(r.clicked,false);
});
await run('new source numeric options denied',async()=>{
 const x=make(updated);const r=await x.ctx.clickOrConfirmSubmission(state(),3);
 assert.equal(x.trace.calls,0);assert.equal(r.clicked,false);
});
await run('new source string options denied',async()=>{
 const x=make(updated);const r=await x.ctx.clickOrConfirmSubmission(state(),'verifiedOnly');
 assert.equal(x.trace.calls,0);assert.equal(r.clicked,false);
});
await run('new source object with own string true cannot elevate mode',async()=>{
 const x=make(updated);await x.ctx.clickOrConfirmSubmission(state(),{verifiedOnly:'true'});
 assert.equal(x.trace.calls,1);assert.equal(JSON.stringify(x.trace.phaseValues),JSON.stringify([[false,false]]));
});
await run('new source object with own numeric 1 cannot elevate mode',async()=>{
 const x=make(updated);await x.ctx.clickOrConfirmSubmission(state(),{prepareOnly:1});
 assert.equal(x.trace.calls,1);assert.equal(JSON.stringify(x.trace.phaseValues),JSON.stringify([[false,false]]));
});
await run('new source own false/false retains generic legacy behavior',async()=>{
 const x=make(updated);await x.ctx.clickOrConfirmSubmission(state(),{prepareOnly:false,verifiedOnly:false});
 assert.equal(x.trace.calls,1);assert.equal(JSON.stringify(x.trace.phaseValues),JSON.stringify([[false,false]]));
});
await run('new source archived Send requires verifiedOnly explicit own data',async()=>{
 const x=make(updated);const s=state();s.archiveSourceGuard=null;
 const r=await x.ctx.clickOrConfirmSubmission(s,{prepareOnly:true});
 assert.equal(x.trace.calls,0);assert.equal(r.clicked,false);
});
await run('new source archived Send with inherited verifiedOnly cannot pass',async()=>{
 const x=make(updated);const s=state();s.archiveSourceGuard=null;
 const r=await x.ctx.clickOrConfirmSubmission(s,Object.create({verifiedOnly:true}));
 assert.equal(x.trace.calls,0);assert.equal(r.clicked,false);
});
await run('new source contradictory explicit options cannot invoke state getter',async()=>{
 const x=make(updated);let reads=0;const s=new Proxy(state(),{get(){reads++;throw Error('state accessed')}});
 const r=await x.ctx.clickOrConfirmSubmission(s,{prepareOnly:true,verifiedOnly:true});
 assert.equal(x.trace.calls,0);assert.equal(reads,0);assert.equal(r.clicked,false);
});
await run('old source inherited getter invoked -- mutant',async()=>{
 const x=make(original);let reads=0;const proto={};Object.defineProperty(proto,'prepareOnly',{get(){reads++;return true}});
 await x.ctx.clickOrConfirmSubmission(state(),Object.create(proto));
 assert.equal(reads,1);
});
assert.equal(trials.length,24);
console.log(JSON.stringify({lane,pass:trials.length,total:24,mutantsKilled:2,
 noRealChromeOrSends:true,legacyBareStillAllowed:true,
 candidateSHA256:sha(updated),cases:trials}));
})().catch(e=>{console.error(e&&e.stack||e);process.exitCode=1;});
