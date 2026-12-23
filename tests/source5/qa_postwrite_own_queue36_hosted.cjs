'use strict';
const {stripTypedSendChangesFromHistoricalMutation}=require('./qa_v4_reconstitute_previous_immutable_source.cjs');
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const [lane]=process.argv.slice(2);
const newPath=require('node:path').resolve('application','background.js');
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
let updated=fs.readFileSync(newPath,'utf8'),older=restorePostwriteOwner(restoreReadyDigest(restoreQA132Ledger(restoreQA132Suffix(restoreUpdateFence(restoreSubmissionBaseline(restoreSubmissionSnapshot(restoreRenderedOwnData(restoreCycleOwnData(updated)))))))));
older=stripTypedSendChangesFromHistoricalMutation(older);
assert.equal(sha(older),'EF310D666B6357198074FF7321562588E26235F9CEC9C1EE3871C56DF689FC2F');
assert.equal(sha(updated),'DC90C9D40DAF782C53F93C2862461893F47D28B5CE479A16F2F933ED1AF1C0D0');
const extract=src=>{const a=src.indexOf('async function exactReadyPostwriteOwner('),b=src.indexOf('\n}\n',a)+2;assert(a>0&&b>a);return src.slice(a,b)};
const oldSrc=extract(older),nowSrc=extract(updated);
const names=[];
async function test(name,fn){await fn();names.push(name)}
function setup(fn,opts={}){
 let localReads=0,sessionReads=0,ownedReads=0;
 const state=opts.state||{status:'RUNNING',runEpoch:'E1',queue:['a','b']};
 const fingerprint=st=>JSON.stringify({status:st?.status,runEpoch:st?.runEpoch,queue:st?.queue});
 const local=()=>({isRunning:true,automationUserStop:false,automationRunEpoch:state.runEpoch,
  automationState:opts.storedState||state,skipeonStopPriorityIntentV1:null});
 const session=()=>({skipeonStopRecoveryFenceV1:null});
 const ctx=vm.createContext({
  AUTOMATION_STATE_KEY:'automationState',
  AUTOMATION_EPOCH_KEY:'automationRunEpoch',
  AUTOMATION_STOP_KEY:'automationUserStop',
  durableStateFingerprint:fingerprint,
  sameDurableSerializedOwners:(a,b)=>a===b,
  chrome:{storage:{
    local:{get:async()=>{
     localReads++;if(opts.onLocal) return opts.onLocal(localReads,local(),state);
     return local();
    }},
    session:{get:async()=>{
     sessionReads++;if(opts.onSession) return opts.onSession(sessionReads,session(),state);
     return session();
    }}
  }},
  Object,Array,Number,Boolean,String,JSON,Error
 });
 vm.runInContext(fn,ctx);
 return {run:()=>ctx.exactReadyPostwriteOwner(state,()=>{
  ownedReads++;return opts.stillOwned?opts.stillOwned(ownedReads,state):true;
 }),state,counts:()=>({local:localReads,session:sessionReads,owned:ownedReads})};
}
const spoof=(a,arr)=>{a[Symbol.iterator]=()=>arr[Symbol.iterator]();return a};
(async()=>{
 await test('new canonical two-prompt postwrite accepted after triple Stop recheck',async()=>{
  const x=setup(nowSrc);assert.equal(await x.run(),true);assert.deepEqual(x.counts(),{local:3,session:3,owned:7});
 });
 await test('predecessor ordinary canonical queue accepted for parity',async()=>{
  const x=setup(oldSrc);assert.equal(await x.run(),true);
 });
 await test('new empty queue retains historical validator behavior',async()=>{
  const x=setup(nowSrc,{state:{status:'RUNNING',runEpoch:'E1',queue:[]}});assert.equal(await x.run(),true);
 });
 await test('new Unicode string queue accepted',async()=>{
  const x=setup(nowSrc,{state:{status:'RUNNING',runEpoch:'E1',queue:['é','⚙️','你好']}});assert.equal(await x.run(),true);
 });
 await test('new missing queue fails before any Chrome read',async()=>{
  const x=setup(nowSrc,{state:{status:'RUNNING',runEpoch:'E1'}});assert.equal(await x.run(),false);assert.equal(x.counts().local,0);
 });
 await test('new queue null fails before Chrome read',async()=>{
  const x=setup(nowSrc,{state:{status:'RUNNING',runEpoch:'E1',queue:null}});assert.equal(await x.run(),false);assert.equal(x.counts().local,0);
 });
 await test('new sparse array fails before any Chrome read',async()=>{
  const a=['a','b'];delete a[1];const x=setup(nowSrc,{state:{status:'RUNNING',runEpoch:'E1',queue:a}});
  assert.equal(await x.run(),false);assert.equal(x.counts().local,0);
 });
 await test('new inherited hole fails before Chrome read',async()=>{
  const a=['a','b'];delete a[1];const base=Object.create(Array.prototype);base[1]='b';
  Object.setPrototypeOf(a,base);const x=setup(nowSrc,{state:{status:'RUNNING',runEpoch:'E1',queue:a}});
  assert.equal(await x.run(),false);assert.equal(x.counts().local,0);
 });
 await test('predecessor inherited slot may be accepted -- unsafe mutant',async()=>{
  const a=['a','b'];delete a[1];const base=Object.create(Array.prototype);base[1]='b';
  Object.setPrototypeOf(a,base);const x=setup(oldSrc,{state:{status:'RUNNING',runEpoch:'E1',queue:a}});
  assert.equal(await x.run(),true);
 });
 await test('new own getter must not be invoked',async()=>{
  const a=['a','b'];let n=0;Object.defineProperty(a,1,{get(){n++;return 'b'},configurable:true});
  const x=setup(nowSrc,{state:{status:'RUNNING',runEpoch:'E1',queue:a}});
  assert.equal(await x.run(),false);assert.equal(n,0);assert.equal(x.counts().local,0);
 });
 await test('predecessor own getter executes -- unsafe mutant',async()=>{
  const a=['a','b'];let n=0;Object.defineProperty(a,1,{get(){n++;return 'b'},configurable:true});
  const x=setup(oldSrc,{state:{status:'RUNNING',runEpoch:'E1',queue:a}});
  assert.equal(await x.run(),true);assert(n>0);
 });
 await test('new throwing own getter ignored and safely rejected',async()=>{
  const a=['a','b'];let n=0;Object.defineProperty(a,1,{get(){n++;throw Error('unsafe accessor')},configurable:true});
  const x=setup(nowSrc,{state:{status:'RUNNING',runEpoch:'E1',queue:a}});
  assert.equal(await x.run(),false);assert.equal(n,0);
 });
 await test('new spoofed iterator cannot launder numeric queue',async()=>{
  const a=spoof(['a',17],['a','b']);const x=setup(nowSrc,{state:{status:'RUNNING',runEpoch:'E1',queue:a}});
  assert.equal(await x.run(),false);assert.equal(x.counts().local,0);
 });
 await test('predecessor spoofed iterator launders numeric queue -- unsafe mutant',async()=>{
  const a=spoof(['a',17],['a','b']);const x=setup(oldSrc,{state:{status:'RUNNING',runEpoch:'E1',queue:a}});
  assert.equal(await x.run(),true);
 });
 await test('new spoofed iterator cannot launder sparse queue',async()=>{
  const a=['a','b'];delete a[1];spoof(a,['a','b']);const x=setup(nowSrc,{state:{status:'RUNNING',runEpoch:'E1',queue:a}});
  assert.equal(await x.run(),false);assert.equal(x.counts().local,0);
 });
 await test('predecessor spoofed iterator launders sparse queue -- unsafe mutant',async()=>{
  const a=['a','b'];delete a[1];spoof(a,['a','b']);const x=setup(oldSrc,{state:{status:'RUNNING',runEpoch:'E1',queue:a}});
  assert.equal(await x.run(),true);
 });
 await test('new hostile throwing Symbol.iterator never invoked',async()=>{
  const a=['a','b'];let n=0;Object.defineProperty(a,Symbol.iterator,{get(){n++;throw Error('unsafe iterator')}});
  const x=setup(nowSrc,{state:{status:'RUNNING',runEpoch:'E1',queue:a}});
  assert.equal(await x.run(),true);assert.equal(n,0);
 });
 await test('predecessor getter for Symbol.iterator executes -- mutant',async()=>{
  const a=['a','b'];let n=0;Object.defineProperty(a,Symbol.iterator,{get(){n++;throw Error('unsafe iterator')}});
  const x=setup(oldSrc,{state:{status:'RUNNING',runEpoch:'E1',queue:a}});
  await assert.rejects(x.run(),/unsafe iterator/);assert.equal(n,1);
 });
 await test('new non-string slot fails',async()=>{
  const a=['a',null];const x=setup(nowSrc,{state:{status:'RUNNING',runEpoch:'E1',queue:a}});
  assert.equal(await x.run(),false);assert.equal(x.counts().local,0);
 });
 await test('new number slot fails',async()=>{
  const a=['a',4];const x=setup(nowSrc,{state:{status:'RUNNING',runEpoch:'E1',queue:a}});
  assert.equal(await x.run(),false);assert.equal(x.counts().local,0);
 });
 await test('new length descriptor Proxy trap fails closed',async()=>{
  const a=new Proxy(['a','b'],{getOwnPropertyDescriptor(t,k){if(k==='length')throw Error('trap');return Reflect.getOwnPropertyDescriptor(t,k)}});
  const x=setup(nowSrc,{state:{status:'RUNNING',runEpoch:'E1',queue:a}});
  assert.equal(await x.run(),false);assert.equal(x.counts().local,0);
 });
 await test('new slot descriptor Proxy trap fails closed',async()=>{
  const a=new Proxy(['a','b'],{getOwnPropertyDescriptor(t,k){if(k==='1')throw Error('slot trap');return Reflect.getOwnPropertyDescriptor(t,k)}});
  const x=setup(nowSrc,{state:{status:'RUNNING',runEpoch:'E1',queue:a}});
  assert.equal(await x.run(),false);assert.equal(x.counts().local,0);
 });
 await test('new Proxy length get trap not invoked during validation',async()=>{
  const a=new Proxy(['a','b'],{get(t,k,r){if(k==='length')throw Error('length read');return Reflect.get(t,k,r)}});
  const x=setup(nowSrc,{state:{status:'RUNNING',runEpoch:'E1',queue:a}});
  // Stub durable fingerprint will enumerate; any post-validation read errors
  // are caught by full function. Must never hit this during validation phase.
  assert.equal(await x.run(),false);
  assert.equal(x.counts().local,1);
 });
 await test('new overlong 10001 queue fails safely before Chrome read',async()=>{
  const a=Array(10001).fill('x');const x=setup(nowSrc,{state:{status:'RUNNING',runEpoch:'E1',queue:a}});
  assert.equal(await x.run(),false);assert.equal(x.counts().local,0);
 });
 await test('new invalid blank epoch fails before Chrome read',async()=>{
  const x=setup(nowSrc,{state:{status:'RUNNING',runEpoch:' ',queue:['a']}});
  assert.equal(await x.run(),false);assert.equal(x.counts().local,0);
 });
 await test('new non-running state fails before Chrome read',async()=>{
  const x=setup(nowSrc,{state:{status:'STOPPED',runEpoch:'E1',queue:['a']}});
  assert.equal(await x.run(),false);assert.equal(x.counts().local,0);
 });
 await test('new missing owner function fails before Chrome read',async()=>{
  const ctx=vm.createContext({Object,Number,Array});
  vm.runInContext(nowSrc,ctx);assert.equal(await ctx.exactReadyPostwriteOwner(
  {status:'RUNNING',runEpoch:'E1',queue:['a']},null),false);
 });
 await test('new immediate Stop fence denies before storage',async()=>{
  const x=setup(nowSrc,{stillOwned:()=>false});assert.equal(await x.run(),false);assert.equal(x.counts().local,0);
 });
 await test('new local persistent Stop blocks',async()=>{
  const x=setup(nowSrc,{onLocal:(n,record)=>({...record,automationUserStop:true})});
  assert.equal(await x.run(),false);assert.equal(x.counts().local,1);
 });
 await test('new session Stop blocks',async()=>{
  const x=setup(nowSrc,{onSession:()=>({skipeonStopRecoveryFenceV1:{kind:'STOP'}})});
  assert.equal(await x.run(),false);assert.equal(x.counts().local,1);assert.equal(x.counts().session,1);
 });
 await test('new missing own durable local control property denies',async()=>{
  const x=setup(nowSrc,{onLocal:(n,record)=>{delete record.automationUserStop;return record}});
  assert.equal(await x.run(),false);
 });
 await test('new inherited durable Stop field denied',async()=>{
  const x=setup(nowSrc,{onLocal:(n,record)=>{delete record.automationUserStop;const p=Object.create({automationUserStop:false});Object.assign(p,record);return p}});
  assert.equal(await x.run(),false);
 });
 await test('new old durable epoch denied',async()=>{
  const x=setup(nowSrc,{onLocal:(n,record)=>({...record,automationRunEpoch:'E0'})});
  assert.equal(await x.run(),false);
 });
 await test('new session Stop appears after first read and denies',async()=>{
  const x=setup(nowSrc,{onSession:(n,record)=>n===2?{skipeonStopRecoveryFenceV1:{stop:true}}:record});
  assert.equal(await x.run(),false);
 });
 await test('new concurrent owner loss during second durable read denies',async()=>{
  let owner=true;const x=setup(nowSrc,{onLocal:(n,record)=>{if(n===2)owner=false;return record},stillOwned:()=>owner});
  assert.equal(await x.run(),false);
 });
 await test('new persistent owner queue different from postimage denies',async()=>{
  const next={status:'RUNNING',runEpoch:'E1',queue:['a','b']};
  const x=setup(nowSrc,{state:next,storedState:{status:'RUNNING',runEpoch:'E1',queue:['a','c']}});
  assert.equal(await x.run(),false);
 });
 assert.equal(names.length,36);
 console.log(JSON.stringify({lane,total:names.length,passed:names.length,
 candidateSHA256:sha(updated),predecessorSHA256:sha(older),
 unsafePredecessorMutantsReproduced:5,physicalAuthenticatedSends:0,
 realProductionWrites:0,releaseAuthority:false,names}));
})().catch(e=>{console.error(e.stack||e);process.exitCode=1});
