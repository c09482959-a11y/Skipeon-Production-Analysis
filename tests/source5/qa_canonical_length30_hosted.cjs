'use strict';
const {stripTypedSendChangesFromHistoricalMutation}=require('./qa_v4_reconstitute_previous_immutable_source.cjs');
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const [lane]=process.argv.slice(2);
const newFile=require('node:path').resolve('application','background.js');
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
let modern=fs.readFileSync(newFile,'utf8'),old=restoreCanonicalLength(restorePostwriteOwner(restoreReadyDigest(restoreQA132Ledger(restoreQA132Suffix(restoreUpdateFence(restoreSubmissionBaseline(restoreSubmissionSnapshot(restoreRenderedOwnData(restoreCycleOwnData(modern))))))))));
old=stripTypedSendChangesFromHistoricalMutation(old);
assert.equal(sha(old),'5ACFCA9938D43683B5973D38F1F90D21B0508940D45A7255E5CE1AEF54FA002F');
assert.equal(sha(modern),'DC90C9D40DAF782C53F93C2862461893F47D28B5CE479A16F2F933ED1AF1C0D0');
function fn(src){
 const a=src.indexOf('function sameCanonicalPromptArray('),b=src.indexOf('\n}\n',a)+2;
 assert(a>0&&b>a);return src.slice(a,b);
}
function c(source){
 const ctx=vm.createContext({Array,Object,Number,Boolean});
 vm.runInContext(fn(source),ctx);
 return ctx.sameCanonicalPromptArray;
}
const prev=c(old),next=c(modern),done=[];
async function test(name,func){await func();done.push(name);}
const lengthSpy=(base,spy)=>new Proxy(base,{get(target,key,receiver){if(key==='length')return spy(target.length);return Reflect.get(target,key,receiver);}});
(async()=>{
 await test('plain identical queue succeeds',()=>assert.equal(next(['a','b'],['a','b']),true));
 await test('plain different tail fails',()=>assert.equal(next(['a','b'],['a','c']),false));
 await test('plain different head fails',()=>assert.equal(next(['a','b'],['c','b']),false));
 await test('plain different length fails',()=>assert.equal(next(['a','b'],['a']),false));
 await test('plain empty arrays succeed',()=>assert.equal(next([],[]),true));
 await test('both null remain same',()=>assert.equal(next(null,null),true));
 await test('undefined and null same historical semantics',()=>assert.equal(next(undefined,null),true));
 await test('one absent array fails',()=>assert.equal(next([],null),false));
 await test('one non-array object fails',()=>assert.equal(next({},{}),false));
 await test('equal one-element queues succeed',()=>assert.equal(next(['only'],['only']),true));
 await test('holes never accepted even when both holey',()=>{const a=['x','y'];delete a[1];const b=['x','y'];delete b[1];assert.equal(next(a,b),false)});
 await test('own accessor never invoked by new comparator',()=>{
 const a=['a','b'];let called=0;Object.defineProperty(a,1,{get(){called++;return'b'},configurable:true});
 assert.equal(next(a,['a','b']),false);assert.equal(called,0);
 });
 await test('new comparator ignores hostile custom iterator',()=>{
 const a=['a','b'];let called=0;a[Symbol.iterator]=()=>{called++;throw Error('iterator')};
 assert.equal(next(a,['a','b']),true);assert.equal(called,0);
 });
 await test('new comparator ignores hostile species constructor',()=>{
 const a=['a','b'];let called=0;a.constructor={get [Symbol.species](){called++;throw Error('species')}};
 assert.equal(next(a,['a','b']),true);assert.equal(called,0);
 });
 await test('new ignores spoofed shorter length for changed tail',()=>{
 const arr=lengthSpy(['a','changed'],()=>1);
 assert.equal(next(arr,['a','original']),false);
 });
 await test('old incorrectly permits spoofed shorter length and changed tail -- mutant',()=>{
 const arr=lengthSpy(['a','changed'],()=>1);
 const right=lengthSpy(['a','original'],()=>1);
 assert.equal(prev(arr,right),true);
 });
 await test('new ignores spoofed longer length for unchanged queue',()=>{
 const arr=lengthSpy(['a','b'],()=>500);
 assert.equal(next(arr,['a','b']),true);
 });
 await test('new does not invoke length getter trap',()=>{
 let called=0;const arr=lengthSpy(['a','b'],len=>{called++;return len});
 assert.equal(next(arr,['a','b']),true);assert.equal(called,0);
 });
 await test('old invokes length getter trap -- mutant',()=>{
 let called=0;const arr=lengthSpy(['a','b'],len=>{called++;return len});
 assert.equal(prev(arr,['a','b']),true);assert(called>0);
 });
 await test('new does not throw if length get trap throws',()=>{
 let called=0;const arr=lengthSpy(['a','b'],()=>{called++;throw Error('unsafe length read')});
 assert.equal(next(arr,['a','b']),true);assert.equal(called,0);
 });
 await test('old throws if length get trap throws -- mutant',()=>{
 const arr=lengthSpy(['a','b'],()=>{throw Error('unsafe length read')});
 assert.throws(()=>prev(arr,['a','b']),/unsafe length read/);
 });
 await test('new descriptor trap fails closed before queue access',()=>{
 let called=0;const arr=new Proxy(['a','b'],{getOwnPropertyDescriptor(t,k){
 called++;if(k==='length')throw Error('descriptor failure');return Reflect.getOwnPropertyDescriptor(t,k)}});
 assert.equal(next(arr,['a','b']),false);assert.equal(called,1);
 });
 await test('new right descriptor trap fails closed',()=>{
 const arr=new Proxy(['a','b'],{getOwnPropertyDescriptor(t,k){if(k==='length')throw Error('right descriptor failure');return Reflect.getOwnPropertyDescriptor(t,k)}});
 assert.equal(next(['a','b'],arr),false);
 });
 await test('new slot descriptor trap fails closed',()=>{
 const arr=new Proxy(['a','b'],{getOwnPropertyDescriptor(t,k){if(k==='1')throw Error('unsafe slot');return Reflect.getOwnPropertyDescriptor(t,k)}});
 assert.equal(next(arr,['a','b']),false);
 });
 await test('equal 10k queue remains accepted',()=>{
 const a=Array(10000).fill('x'),b=Array(10000).fill('x');
 assert.equal(next(a,b),true);
 });
 await test('overlong 10001 queue fails closed',()=>{
 const a=Array(10001).fill('x'),b=Array(10001).fill('x');
 assert.equal(next(a,b),false);
 });
 await test('queue mutates via own value after capture comparator rejects',()=>{
 const a=['a','b'],snapshot=['a','b'];a[1]='c';assert.equal(next(a,snapshot),false);
 });
 await test('object identity unchanged if same references',()=>{
 const ref={x:1};assert.equal(next([ref],[ref]),true);
 });
 await test('object values are not incorrectly deep equal',()=>{
 assert.equal(next([{x:1}],[{x:1}]),false);
 });
 await test('custom own nonindex metadata ignored as historical semantics',()=>{
 const arr=['a'];arr.metadata='x';assert.equal(next(arr,['a']),true);
 });
 assert.equal(done.length,30);
 console.log(JSON.stringify({lane,total:done.length,passed:done.length,
 predecessorMutants:3,oldSHA256:sha(old),candidateSHA256:sha(modern),
 physicalSends:0,productionWrites:0,releaseAuthority:false,cases:done}));
})().catch(e=>{console.error(e&&e.stack||e);process.exitCode=1});
