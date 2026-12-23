'use strict';
const {stripTypedSendChangesFromHistoricalMutation}=require('./qa_v4_reconstitute_previous_immutable_source.cjs');
const fs=require('node:fs'),crypto=require('node:crypto'),assert=require('node:assert/strict'),vm=require('node:vm');
const [lane]=process.argv.slice(2);
const newFile=require('node:path').resolve('application','background.js');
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
let modern=fs.readFileSync(newFile,'utf8'),previous=restoreReadyDigest(restoreQA132Ledger(restoreQA132Suffix(restoreUpdateFence(restoreSubmissionBaseline(restoreSubmissionSnapshot(restoreRenderedOwnData(restoreCycleOwnData(modern))))))));
previous=stripTypedSendChangesFromHistoricalMutation(previous);
assert.equal(sha(previous),'C42FB1310C35D9830DD920880126EF22C767ED980098BE1C6DF5C4183B656A19');
assert.equal(sha(modern),'DC90C9D40DAF782C53F93C2862461893F47D28B5CE479A16F2F933ED1AF1C0D0');
const fn=src=>{const a=src.indexOf('function readyBusyTurnFingerprint('),b=src.indexOf('\n}\n',a)+2;assert(a>0&&b>a);return src.slice(a,b);};
const ctx=src=>{const c=vm.createContext({Array,Object,String,Number,Math,JSON,parseInt,encodeURIComponent,
 normalizeText:x=>String(x||'').trim()});vm.runInContext(fn(src),c);return c.readyBusyTurnFingerprint};
const prior=ctx(previous),now=ctx(modern);
const expected=a=>crypto.createHash('sha256').update('Skipeon:ordered-queue:v1\0'+JSON.stringify(a),'utf8').digest('hex');
const tests=[];
async function test(name,run){await run();tests.push(name);}
const getTrap=(arr,replacement,onCall)=>new Proxy(arr,{get(target,key,receiver){
 if(key==='length'){onCall();if(replacement instanceof Error)throw replacement;return replacement;}
 return Reflect.get(target,key,receiver);
}});
(async()=>{
 await test('base ordered two prompts is exact native SHA-256',()=>assert.equal(now(['first','second']),expected(['first','second'])));
 await test('old base digest agrees with new for genuine data',()=>assert.equal(prior(['first','second']),now(['first','second'])));
 await test('one prompt is exact native SHA-256',()=>assert.equal(now(['first']),expected(['first'])));
 await test('zero queue retains empty historical proof',()=>assert.equal(now([]),''));
 await test('two different prompts change digest',()=>assert.notEqual(now(['one','two']),now(['one','three'])));
 await test('different order changes digest',()=>assert.notEqual(now(['one','two']),now(['two','one'])));
 await test('two duplicate prompts keep ordinal',()=>assert.equal(now(['x','x']),expected(['x','x'])));
 await test('Unicode prompts use exact UTF-8',()=>assert.equal(now(['é','你好','⚙️']),expected(['é','你好','⚙️'])));
 await test('JSON escapes remain unambiguous',()=>assert.equal(now(['"','\\','\n','\u0000']),expected(['"','\\','\n','\u0000'])));
 await test('empty string is still a byte-valued string',()=>assert.equal(now(['']),expected([''])));
 await test('new length getter spoof one cannot truncate queue',()=>{
  let calls=0;const arr=getTrap(['first','second'],1,()=>calls++);
  assert.equal(now(arr),expected(['first','second']));assert.equal(calls,0);
 });
 await test('predecessor length spoof one hashes prefix -- unsafe mutant',()=>{
  const arr=getTrap(['first','changed'],1,()=>{});
  assert.equal(prior(arr),expected(['first']));
 });
 await test('new shorter spoof rejects altered tail digest equality',()=>{
  const arr=getTrap(['first','changed'],1,()=>{});
  assert.notEqual(now(arr),expected(['first']));
 });
 await test('predecessor zero-length spoof omits valid queue -- unsafe mutant',()=>{
  const arr=getTrap(['first','second'],0,()=>{});
  assert.equal(prior(arr),'');
 });
 await test('new ignores zero-length spoof and hashes all own slots',()=>{
  const arr=getTrap(['first','second'],0,()=>{});
  assert.equal(now(arr),expected(['first','second']));
 });
 await test('predecessor executes Proxy length getter -- unsafe mutant',()=>{
  let calls=0;const arr=getTrap(['a','b'],2,()=>calls++);
  assert.equal(prior(arr),expected(['a','b']));assert(calls>0);
 });
 await test('new never executes Proxy length getter',()=>{
  let calls=0;const arr=getTrap(['a','b'],2,()=>calls++);
  assert.equal(now(arr),expected(['a','b']));assert.equal(calls,0);
 });
 await test('new safely hashes despite throwing length getter',()=>{
  let calls=0;const arr=getTrap(['a','b'],new Error('unsafe length'),()=>calls++);
  assert.equal(now(arr),expected(['a','b']));assert.equal(calls,0);
 });
 await test('predecessor catches unsafe length get but executes it -- mutant',()=>{
  let calls=0;const arr=getTrap(['a','b'],new Error('unsafe length'),()=>calls++);
  assert.equal(prior(arr),'');assert(calls>0);
 });
 await test('new hostile iterator not invoked',()=>{
  let calls=0;const a=['a','b'];a[Symbol.iterator]=()=>{calls++;throw Error('iterator')};
  assert.equal(now(a),expected(['a','b']));assert.equal(calls,0);
 });
 await test('new hostile Array species not invoked',()=>{
  let calls=0;const a=['a','b'];a.constructor={get [Symbol.species](){calls++;throw Error('species')}};
  assert.equal(now(a),expected(['a','b']));assert.equal(calls,0);
 });
 await test('new own slot getter never executed',()=>{
  let calls=0;const a=['a','b'];Object.defineProperty(a,1,{get(){calls++;return 'b'},configurable:true});
  assert.equal(now(a),'');assert.equal(calls,0);
 });
 await test('new throwing slot getter never executed',()=>{
  let calls=0;const a=['a','b'];Object.defineProperty(a,1,{get(){calls++;throw Error('get')},configurable:true});
  assert.equal(now(a),'');assert.equal(calls,0);
 });
 await test('new inherited sparse slot fails closed',()=>{
  const a=['a','b'];delete a[1];Object.setPrototypeOf(a,Object.assign(Object.create(Array.prototype),{1:'b'}));
  assert.equal(now(a),'');
 });
 await test('new sparse slot fails closed',()=>{
  const a=['a','b'];delete a[1];assert.equal(now(a),'');
 });
 await test('new non-string slot fails closed',()=>assert.equal(now(['a',null]),''));
 await test('new non-string numeric element fails closed',()=>assert.equal(now(['a',5]),''));
 await test('new length descriptor Proxy trap fails closed',()=>{
  const a=new Proxy(['a','b'],{getOwnPropertyDescriptor(t,k){if(k==='length')throw Error('length trap');return Reflect.getOwnPropertyDescriptor(t,k)}});
  assert.equal(now(a),'');
 });
 await test('new slot descriptor Proxy trap fails closed',()=>{
  const a=new Proxy(['a','b'],{getOwnPropertyDescriptor(t,k){if(k==='1')throw Error('slot trap');return Reflect.getOwnPropertyDescriptor(t,k)}});
  assert.equal(now(a),'');
 });
 await test('new 10001 element queue fails closed without hash',()=>assert.equal(now(Array(10001).fill('x')),''));
 await test('new genuine length 10k accepted with deterministic digest',()=>{
  const a=Array(10000).fill('x');assert.equal(now(a),expected(a));
 });
 await test('new spoofed absurd length ignored in favor of own descriptor',()=>{
  const arr=getTrap(['a','b'],10000000,()=>{throw Error('length get')});
  assert.equal(now(arr),expected(['a','b']));
 });
 await test('new nonarray null baseline retains historical behavior',()=>assert.equal(now(null),''));
 await test('new nonarray snapshot userCount zero parity',()=>{
  const snap={userCount:0,latestUserTurnKey:null,latestUserText:null};
  assert.equal(now(snap),prior(snap));
 });
 await test('new nonarray snapshot real prior turn parity',()=>{
  const snap={userCount:1,latestUserTurnKey:'turn1',latestUserText:'hi'};
  assert.equal(now(snap),prior(snap));
 });
 await test('new nonarray snapshot invalid turn still denied',()=>assert.equal(now({userCount:1,latestUserTurnKey:'fallback-turn-1',latestUserText:'hi'}),''));
 assert.equal(tests.length,36);
 console.log(JSON.stringify({lane,total:tests.length,passed:tests.length,
 oldSourceSHA256:sha(previous),newSourceSHA256:sha(modern),
 historicalUnsafeMutants:4,physicalSends:0,releaseAuthority:false,names:tests}));
})().catch(e=>{console.error(e.stack||e);process.exitCode=1});
