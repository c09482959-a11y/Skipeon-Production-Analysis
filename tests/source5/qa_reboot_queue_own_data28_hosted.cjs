'use strict';
const {stripTypedSendChangesFromHistoricalMutation}=require('./qa_v4_reconstitute_previous_immutable_source.cjs');
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const [lane]=process.argv.slice(2);
const sourceNew=require('node:path').resolve('application','background.js');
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
assert(['PRIMARY','IDENTICAL'].includes(lane));
const sha=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
let updated=fs.readFileSync(sourceNew,'utf8'),orig=restoreRebootFence(restoreReadyFence(restoreCanonicalLength(restorePostwriteOwner(restoreReadyDigest(restoreQA132Ledger(restoreQA132Suffix(restoreUpdateFence(restoreSubmissionBaseline(restoreSubmissionSnapshot(restoreRenderedOwnData(restoreCycleOwnData(updated))))))))))));
orig=stripTypedSendChangesFromHistoricalMutation(orig);
assert.equal(sha(orig),'C5B9CF1B0AEED12D825B06AE2533CE5471BEE9ACD72145A8468948D9190E4F5D');
assert.equal(sha(updated),'DC90C9D40DAF782C53F93C2862461893F47D28B5CE479A16F2F933ED1AF1C0D0');
const fn=(txt,name)=>{const start=txt.indexOf(name),end=txt.indexOf('\n}\n',start)+2;assert(start>=0&&end>start);return txt.slice(start,end)};
const compare=fn(updated,'function sameCanonicalPromptArray(');
const oldFn=fn(orig,'async function awaitPostRebootQuiescence(');
const newFn=fn(updated,'async function awaitPostRebootQuiescence(');
const cases=[];
const makeState=()=>({status:'RUNNING',runEpoch:'E1',phase:'READY',
 queue:['one','two','three'],tabId:33,targetUrl:'https://chatgpt.com/c/foo',
 submissionClickLatchedAt:null,sendAttempt:0});
function context(script,mutateDuringLocal=null,mutateDuringSession=null,other={}){
 const ctx=vm.createContext({
  isRunning:false,controllerGeneration:9,stopRequestRevision:12,
  chrome:{storage:{local:{get:async()=>{if(mutateDuringLocal)mutateDuringLocal(ctx);return {};}},
    session:{get:async()=>{if(mutateDuringSession)mutateDuringSession(ctx);return {skipeonStopRecoveryFenceV1:null};}}}},
  sameCanonicalPromptArray:undefined,
  Number,Array,Object,JSON,Reflect,Boolean,Error,String,
  ...other
 });
 vm.runInContext(compare+'\n'+script,ctx);
 return ctx;
}
async function test(name,check){await check();cases.push(name)}
(async()=>{
 await test('plain queue no recovery marker accepts current owner',async()=>{
  const ctx=context(newFn);assert.equal(await ctx.awaitPostRebootQuiescence(makeState()),true);
 });
 await test('old source ordinary queue still accepts current owner',async()=>{
  const ctx=context(oldFn);assert.equal(await ctx.awaitPostRebootQuiescence(makeState()),true);
 });
 await test('unchanged empty queue maintains historical behavior',async()=>{
  const ctx=context(newFn),s=makeState();s.queue=[];assert.equal(await ctx.awaitPostRebootQuiescence(s),true);
 });
 await test('exact Stop state rejects immediately',async()=>{
  const ctx=context(newFn),s=makeState();s.status='STOPPED';assert.equal(await ctx.awaitPostRebootQuiescence(s),false);
 });
 await test('generation change during storage read denies owner',async()=>{
  const ctx=context(newFn,c=>{c.controllerGeneration++});assert.equal(await ctx.awaitPostRebootQuiescence(makeState()),false);
 });
 await test('stop revision change during storage read denies owner',async()=>{
  const ctx=context(newFn,c=>{c.stopRequestRevision++});assert.equal(await ctx.awaitPostRebootQuiescence(makeState()),false);
 });
 await test('epoch change during storage read denies owner',async()=>{
  const s=makeState(),ctx=context(newFn,()=>{s.runEpoch='E2'});assert.equal(await ctx.awaitPostRebootQuiescence(s),false);
 });
 await test('queue head change during Stop session read denies owner',async()=>{
  const s=makeState(),ctx=context(newFn,null,()=>{s.queue[0]='other'});
  assert.equal(await ctx.awaitPostRebootQuiescence(s),false);
 });
 await test('queue tail change during Stop session read denies owner',async()=>{
  const s=makeState(),ctx=context(newFn,null,()=>{s.queue[2]='other'});
  assert.equal(await ctx.awaitPostRebootQuiescence(s),false);
 });
 await test('queue replacement during Stop session read denies owner',async()=>{
  const s=makeState(),ctx=context(newFn,null,()=>{s.queue=[...s.queue]});
  assert.equal(await ctx.awaitPostRebootQuiescence(s),false);
 });
 await test('phase change during Stop session read denies owner',async()=>{
  const s=makeState(),ctx=context(newFn,null,()=>{s.phase='SUBMITTING'});
  assert.equal(await ctx.awaitPostRebootQuiescence(s),false);
 });
 await test('click latch change during Stop session read denies owner',async()=>{
  const s=makeState(),ctx=context(newFn,null,()=>{s.submissionClickLatchedAt=124});
  assert.equal(await ctx.awaitPostRebootQuiescence(s),false);
 });
 await test('malformed present Stop session fence rejects',async()=>{
  const ctx=context(newFn,null,null,{chrome:{storage:{local:{get:async()=>({})},
   session:{get:async()=>({skipeonStopRecoveryFenceV1:{incomplete:true}})}}}});
  assert.equal(await ctx.awaitPostRebootQuiescence(makeState()),false);
 });
 await test('queue own data accessor never executes in new source',async()=>{
  const s=makeState();let calls=0;Object.defineProperty(s.queue,1,{get(){calls++;return'two'},configurable:true});
  const ctx=context(newFn);assert.equal(await ctx.awaitPostRebootQuiescence(s),false);assert.equal(calls,0);
 });
 await test('old source queue accessor executed, unsafe predecessor reproduced',async()=>{
  const s=makeState();let calls=0;Object.defineProperty(s.queue,1,{get(){calls++;return'two'},configurable:true});
  const ctx=context(oldFn);await ctx.awaitPostRebootQuiescence(s);assert(calls>=1);
 });
 await test('throwing queue own accessor fails closed without invocation',async()=>{
  const s=makeState();let calls=0;Object.defineProperty(s.queue,1,{get(){calls++;throw Error('danger')},configurable:true});
  const ctx=context(newFn);assert.equal(await ctx.awaitPostRebootQuiescence(s),false);assert.equal(calls,0);
 });
 await test('sparse queue array fails closed',async()=>{
  const s=makeState();delete s.queue[1];const ctx=context(newFn);
  assert.equal(await ctx.awaitPostRebootQuiescence(s),false);
 });
 await test('queue slot with non-string fails closed',async()=>{
  const s=makeState();s.queue[2]=3;const ctx=context(newFn);
  assert.equal(await ctx.awaitPostRebootQuiescence(s),false);
 });
 await test('queue descriptor trap fails closed',async()=>{
  const s=makeState(),arr=s.queue;
  s.queue=new Proxy(arr,{getOwnPropertyDescriptor(){throw Error('untrusted descriptor')}});
  const ctx=context(newFn);assert.equal(await ctx.awaitPostRebootQuiescence(s),false);
 });
 await test('custom iterator is not invoked by new source',async()=>{
  const s=makeState();let calls=0;
  s.queue[Symbol.iterator]=()=>{calls++;throw Error('iter')};
  const ctx=context(newFn);assert.equal(await ctx.awaitPostRebootQuiescence(s),true);
  assert.equal(calls,0);
 });
 await test('old source uses hostile iterator and throws, unsafe predecessor reproduced',async()=>{
  const s=makeState();let calls=0;
  s.queue[Symbol.iterator]=()=>{calls++;throw Error('iter')};
  const ctx=context(oldFn);await assert.rejects(ctx.awaitPostRebootQuiescence(s),/iter/);
  assert.equal(calls,1);
 });
 await test('custom species getter is not invoked by new source',async()=>{
  const s=makeState();let calls=0;
  s.queue.constructor={get [Symbol.species](){calls++;throw Error('species')}};
  const ctx=context(newFn);assert.equal(await ctx.awaitPostRebootQuiescence(s),true);
  assert.equal(calls,0);
 });
 await test('old source triggers custom species getter, unsafe predecessor reproduced',async()=>{
  const s=makeState();let calls=0;
  s.queue.constructor={get [Symbol.species](){calls++;throw Error('species')}};
  const ctx=context(oldFn);await assert.rejects(ctx.awaitPostRebootQuiescence(s),/species/);
  assert.equal(calls,1);
 });
 await test('array over 10000 bounded without triggering accessors',async()=>{
  const s=makeState();s.queue=Array.from({length:10001},()=> 'x');const ctx=context(newFn);
  assert.equal(await ctx.awaitPostRebootQuiescence(s),false);
 });
 await test('queue accessor appearing only after first snapshot denies',async()=>{
  const s=makeState();let calls=0;
  const ctx=context(newFn,null,()=>{Object.defineProperty(s.queue,0,{get(){calls++;return 'one'},configurable:true})});
  assert.equal(await ctx.awaitPostRebootQuiescence(s),false);assert.equal(calls,0);
 });
 await test('late Stop during session read denies',async()=>{
  const s=makeState(),ctx=context(newFn,null,()=>{s.status='STOPPED'});
  assert.equal(await ctx.awaitPostRebootQuiescence(s),false);
 });
 await test('late generation update during session read denies',async()=>{
  const ctx=context(newFn,null,c=>{c.controllerGeneration=10});
  assert.equal(await ctx.awaitPostRebootQuiescence(makeState()),false);
 });
 await test('nonexistent queue denies without throwing',async()=>{
  const s=makeState();s.queue=null;const ctx=context(newFn);
  assert.equal(await ctx.awaitPostRebootQuiescence(s),false);
 });
 assert.equal(cases.length,28);
 console.log(JSON.stringify({lane,total:cases.length,passed:cases.length,
 sourceOldSha:sha(orig),sourceNewSha:sha(updated),predecessorUnsafeMutantsReproduced:3,
 syntheticIsolatedOnly:true,authenticatedPhysicalSends:0,releaseAuthority:false,
 cases}));
})().catch(e=>{console.error(e&&e.stack||e);process.exitCode=1;});
