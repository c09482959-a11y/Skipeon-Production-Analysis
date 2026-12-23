'use strict';
const {stripTypedSendChangesFromHistoricalMutation}=require('./qa_v4_reconstitute_previous_immutable_source.cjs');
const fs=require('node:fs'),crypto=require('node:crypto'),vm=require('node:vm'),assert=require('node:assert/strict');
const [lane]=process.argv.slice(2);
const sourceNew=require('node:path').resolve('application','background.js');
assert(['PRIMARY','IDENTICAL'].includes(lane));
const sha=s=>crypto.createHash('sha256').update(s).digest('hex').toUpperCase();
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
const now=fs.readFileSync(sourceNew,'utf8');
let old=restoreRebootFence(restoreReadyFence(restoreCanonicalLength(restorePostwriteOwner(restoreReadyDigest(restoreQA132Ledger(restoreQA132Suffix(restoreUpdateFence(restoreSubmissionBaseline(restoreSubmissionSnapshot(restoreRenderedOwnData(restoreCycleOwnData(now))))))))))));
for(const [newPart,oldPart] of [
 ['queueItems=Array.isArray(queue)?ownArchiveShallowSnapshot(queue):null,','queueItems=Array.isArray(queue)?queue.slice():null,'],
 ['repeatItems=Array.isArray(repeatRef)?ownArchiveShallowSnapshot(repeatRef):repeatRef,','repeatItems=Array.isArray(repeatRef)?repeatRef.slice():repeatRef,'],
 ['sourceItems=Array.isArray(sourceRef)?ownArchiveShallowSnapshot(sourceRef):sourceRef,','sourceItems=Array.isArray(sourceRef)?sourceRef.slice():sourceRef,'],
 ['? ownArchiveShallowSnapshot(state.userTurnKeysBefore) : state.userTurnKeysBefore,','? state.userTurnKeysBefore.slice() : state.userTurnKeysBefore,']]){
 assert.equal(old.split(newPart).length,2,'unexpected owner capture patch beyond this source gate');
 old=old.replace(newPart,oldPart);
}
old=stripTypedSendChangesFromHistoricalMutation(old);
assert.equal(sha(old),'D64EB24338DF2C791956134EB26B87186CE15A607EE4D2CBBECEA27352F17E5D');
assert.equal(sha(now),'DC90C9D40DAF782C53F93C2862461893F47D28B5CE479A16F2F933ED1AF1C0D0');
const snippet=(source,prefix)=>{
 const a=source.indexOf(prefix),b=source.indexOf('\n}\n',a)+2;
 assert(a>=0&&b>a,prefix);
 return source.slice(a,b);
};
const fixed=snippet(now,'function recoveryOwnerFence(');
const legacy=snippet(old,'function recoveryOwnerFence(');
const comparator=snippet(now,'function sameCanonicalPromptArray(');
const cases=[];
const state=()=>({status:'RUNNING',phase:'READY',runEpoch:'epoch',queue:['a','b'],
 repeatSequence:['a','b'],sourceSequence:['a','b'],userTurnKeysBefore:['user1','user2'],
 tabId:33,targetUrl:'https://chatgpt.com/c/a',currentMessage:null,
 submissionClickLatchedAt:null,sendAttempt:0,cyclesCompleted:0,repeatContinuously:false,
 userCountBefore:2,maxUserTurnOrdinalBefore:2});
function launch(source,st){
 const context=vm.createContext({isRunning:true,controllerGeneration:12,Object,Array,Boolean,String,Number,JSON,Symbol,WeakSet,Reflect,Error});
 vm.runInContext(comparator+'\n'+source,context);
 return context.recoveryOwnerFence(st);
}
async function test(name,fn){await fn();cases.push(name)}
(async()=>{
 await test('baseline predecessor owner true',()=>assert.equal(launch(legacy,state())(),true));
 await test('candidate baseline owner true',()=>assert.equal(launch(fixed,state())(),true));
 await test('candidate detects queue tail mutation',()=>{const s=state(),check=launch(fixed,s);s.queue[1]='intruder';assert.equal(check(),false)});
 await test('candidate detects repeat suffix mutation',()=>{const s=state(),check=launch(fixed,s);s.repeatSequence[1]='other';assert.equal(check(),false)});
 await test('candidate detects source suffix mutation',()=>{const s=state(),check=launch(fixed,s);s.sourceSequence[1]='other';assert.equal(check(),false)});
 await test('candidate detects user key mutation',()=>{const s=state(),check=launch(fixed,s);s.userTurnKeysBefore[1]='other';assert.equal(check(),false)});
 await test('candidate rejects Stop',()=>{const s=state(),check=launch(fixed,s);s.status='STOPPED';assert.equal(check(),false)});
 await test('candidate rejects new epoch',()=>{const s=state(),check=launch(fixed,s);s.runEpoch='new';assert.equal(check(),false)});
 await test('candidate rejects click latch mutation',()=>{const s=state(),check=launch(fixed,s);s.submissionClickLatchedAt=123;assert.equal(check(),false)});
 await test('candidate rejects queue own getter without invocation',()=>{const s=state();let n=0;Object.defineProperty(s.queue,0,{get(){n++;return'a'},configurable:true});const check=launch(fixed,s);assert.equal(n,0);assert.equal(check(),false);assert.equal(n,0)});
 await test('predecessor queue getter invoked -- unsafe predecessor mutant',()=>{const s=state();let n=0;Object.defineProperty(s.queue,0,{get(){n++;return'a'},configurable:true});launch(legacy,s);assert.equal(n,1)});
 await test('candidate rejects repeat own getter without invocation',()=>{const s=state();let n=0;Object.defineProperty(s.repeatSequence,1,{get(){n++;return'b'},configurable:true});const check=launch(fixed,s);assert.equal(check(),false);assert.equal(n,0)});
 await test('predecessor repeat getter invoked -- mutant',()=>{const s=state();let n=0;Object.defineProperty(s.repeatSequence,1,{get(){n++;return'b'},configurable:true});launch(legacy,s);assert.equal(n,1)});
 await test('candidate rejects source-template getter without invocation',()=>{const s=state();let n=0;Object.defineProperty(s.sourceSequence,0,{get(){n++;return'a'},configurable:true});assert.equal(launch(fixed,s)(),false);assert.equal(n,0)});
 await test('predecessor source-template getter invoked -- mutant',()=>{const s=state();let n=0;Object.defineProperty(s.sourceSequence,0,{get(){n++;return'a'},configurable:true});launch(legacy,s);assert.equal(n,1)});
 await test('candidate rejects user-turn-key getter without invocation',()=>{const s=state();let n=0;Object.defineProperty(s.userTurnKeysBefore,0,{get(){n++;return'user1'},configurable:true});assert.equal(launch(fixed,s)(),false);assert.equal(n,0)});
 await test('predecessor user-turn-key getter invoked -- mutant',()=>{const s=state();let n=0;Object.defineProperty(s.userTurnKeysBefore,0,{get(){n++;return'user1'},configurable:true});launch(legacy,s);assert.equal(n,1)});
 await test('candidate rejects sparse queue',()=>{const s=state();delete s.queue[1];assert.equal(launch(fixed,s)(),false)});
 await test('candidate rejects sparse source array',()=>{const s=state();delete s.sourceSequence[0];assert.equal(launch(fixed,s)(),false)});
 await test('candidate rejects sparse user-turn array',()=>{const s=state();delete s.userTurnKeysBefore[0];assert.equal(launch(fixed,s)(),false)});
 await test('candidate ignores custom iterator while capturing',()=>{const s=state();let n=0;s.queue[Symbol.iterator]=()=>{n++;throw Error('iterator')};assert.equal(launch(fixed,s)(),true);assert.equal(n,0)});
 await test('candidate ignores hostile species constructor while capturing',()=>{const s=state();let n=0;const ctor={get [Symbol.species](){n++;throw Error('species')}};s.queue.constructor=ctor;assert.equal(launch(fixed,s)(),true);assert.equal(n,0)});
 await test('predecessor species getter invoked and throws -- mutant',()=>{const s=state();let n=0;const ctor={get [Symbol.species](){n++;throw Error('species')}};s.queue.constructor=ctor;assert.throws(()=>launch(legacy,s),/species/);assert.equal(n,1)});
 await test('candidate rejects descriptor proxy failure without escaping',()=>{const s=state();const a=new Proxy(s.queue,{getOwnPropertyDescriptor(){throw Error('trap')}});s.queue=a;const chk=launch(fixed,s);assert.equal(chk(),false)});
 await test('candidate preserves ordinary empty optional arrays',()=>{const s=state();s.repeatSequence=[];s.sourceSequence=[];s.userTurnKeysBefore=[];assert.equal(launch(fixed,s)(),true)});
 await test('candidate treats null optional arrays identically',()=>{const s=state();s.repeatSequence=null;s.sourceSequence=null;s.userTurnKeysBefore=null;assert.equal(launch(fixed,s)(),true)});
 await test('candidate prevents post-snapshot queue getter injected later',()=>{const s=state();const chk=launch(fixed,s);let n=0;Object.defineProperty(s.queue,0,{get(){n++;return'a'},configurable:true});assert.equal(chk(),false);assert.equal(n,0)});
 await test('candidate detects identical-value array slot replacement with accessor',()=>{const s=state();const chk=launch(fixed,s);let n=0;Object.defineProperty(s.sourceSequence,0,{get(){n++;return'a'},configurable:true});assert.equal(chk(),false);assert.equal(n,0)});
 assert.equal(cases.length,28);
 console.log(JSON.stringify({lane,passed:cases.length,total:28,sourceOldSHA256:sha(old),sourceNewSHA256:sha(now),
 predecessorUnsafeGetterMutants:5,nonReleaseOnly:true,physicalSends:0,releaseAuthority:false,
 names:cases}));
})().catch(e=>{console.error(e.stack||e);process.exitCode=1});
