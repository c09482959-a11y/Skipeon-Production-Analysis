'use strict';
const {stripTypedSendChangesFromHistoricalMutation}=require('./qa_v4_reconstitute_previous_immutable_source.cjs');
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const [lane]=process.argv.slice(2);assert(['PRIMARY','IDENTICAL'].includes(lane));
const newFile=require('node:path').resolve('application','background.js');
const {restoreQA132Suffix}=require('./qa_suffix_predecessor_reconstruct.cjs');
const {restoreUpdateFence}=require('./qa_update_fence_predecessor_reconstruct.cjs');
const {restoreSubmissionBaseline}=require('./qa_submission_baseline_predecessor_reconstruct.cjs');
const {restoreCycleOwnData}=require('./qa_cycle_own_data_predecessor_reconstruct.cjs');
const {restoreRenderedOwnData}=require('./qa_rendered_own_data_predecessor_reconstruct.cjs');
const {restoreSubmissionSnapshot}=require('./qa_submission_snapshot_predecessor_reconstruct.cjs');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
let modern=fs.readFileSync(newFile,'utf8'),old=restoreQA132Suffix(restoreUpdateFence(restoreSubmissionBaseline(restoreSubmissionSnapshot(restoreRenderedOwnData(restoreCycleOwnData(modern))))));
old=stripTypedSendChangesFromHistoricalMutation(old);
assert.equal(sha(old),'983656E549EBA732D1A7B2C20A9CCC1A170C7C5E62A58CEC5F64194B2A2FDD35');
assert.equal(sha(modern),'DC90C9D40DAF782C53F93C2862461893F47D28B5CE479A16F2F933ED1AF1C0D0');
const pick=(s,name)=>{const a=s.indexOf(name),b=s.indexOf('\n}\n',a)+2;assert(a>=0&&b>a,name);return s.slice(a,b)};
const dense=(s)=>{const a=s.indexOf('function denseStrings(xs){'),b=s.indexOf('/** @param {unknown} a @param {unknown} b */',a);assert(a>0&&b>a);return s.slice(a,b)};
function launch(source) {
 const parts=[dense(source),pick(source,'function safeEqual(a,b){'),
 ...(source.includes('function ownQA132LedgerRows(')?[pick(source,'function ownQA132LedgerRows(')]:[]),
 ...(source.includes('function ownQA132Prompts(')?[pick(source,'function ownQA132Prompts(')]:[]),
 pick(source,'async function currentOccurrence(s){')];
 const ctx=vm.createContext({Array,Object,Number,Boolean,String,JSON,Math,
  id:(e,c,o)=>e+'/'+c+'/'+o,
  hash:async obj=>crypto.createHash('sha256').update(JSON.stringify(obj),'utf8').digest('hex')});
 vm.runInContext(parts.join('\n'),ctx);
 return ctx.currentOccurrence;
}
const previous=launch(old),repaired=launch(modern),cases=[];
const hash=x=>crypto.createHash('sha256').update(JSON.stringify(x),'utf8').digest('hex');
function state(){
 const g={schema:'ARCHIVE_SOURCE_PRE_SEND_GUARD_V1',runEpoch:'E',sourceMessage:'source',sourceUrl:'https://chatgpt.com/c/abcd',
  sourceTabId:17,documentId:'document-1',clickLatchedAt:100,sourceUserCount:0,sourceUserKeys:'[]'};
 const orig={runEpoch:'E',sourceTabId:17,sourceUrlAtSend:g.sourceUrl,sourceClickIntentAt:100,
  replayAllowed:false,possibleSubmission:true,message:'source'};
 const receipt={runEpoch:'E',cycle:1,ordinal:1,id:'E/1/1',kind:'UNRESOLVED',messageSha256:hash('source')};
 return {status:'RUNNING',phase:'READY',runEpoch:'E',cyclesCompleted:0,
  currentMessage:null,sendAttempt:0,submissionClickLatchedAt:null,
  repeatSequence:['source','next'],queue:['next'],
  unresolvedSubmissions:[orig],recentOccurrenceReceipts:[receipt],archiveSourceGuard:g};
}
async function test(name,fn){await fn();cases.push(name)}
(async()=>{
 await test('genuine historic physical source evidence admits intended second ordinal',async()=>{
  const s=state(),o=await repaired(s);
  assert(o);assert.equal(o.ordinal,2);assert.equal(o.occurrenceId,'E/1/2');assert.equal(o.promptDigest,hash('next'));
 });
 await test('genuine baseline source output digest parity',async()=>{
  const s=state(),a=await previous(s),b=await repaired(s);assert.deepEqual(JSON.parse(JSON.stringify(a)),JSON.parse(JSON.stringify(b)));
 });
 await test('genuine unrelated flat unresolved ledger record preserved',async()=>{
  const s=state();s.unresolvedSubmissions.push({runEpoch:'outside',sourceTabId:200,sourceUrlAtSend:'x',sourceClickIntentAt:2,
  replayAllowed:false,possibleSubmission:true,message:'outside'});
  assert(await repaired(s));assert(await previous(s));
 });
 await test('predecessor rejects inherited unresolved ledger iterator-concealed hole',async()=>{
  const s=state();s.unresolvedSubmissions.length=2;
  s.unresolvedSubmissions[Symbol.iterator]=function*(){yield s.unresolvedSubmissions[0]};
  assert.equal(await previous(s),null);
 });
 await test('original unresolved ledger with iterator-concealed hole denied by patch',async()=>{
  const s=state();s.unresolvedSubmissions.length=2;
  s.unresolvedSubmissions[Symbol.iterator]=function*(){yield s.unresolvedSubmissions[0]};
  assert.equal(await repaired(s),null);
 });
 await test('predecessor rejects inherited receipt ledger iterator-concealed hole',async()=>{
  const s=state();s.recentOccurrenceReceipts.length=2;
  s.recentOccurrenceReceipts[Symbol.iterator]=function*(){yield s.recentOccurrenceReceipts[0]};
  assert.equal(await previous(s),null);
 });
 await test('recent receipt ledger iterator-concealed hole denied by patch',async()=>{
  const s=state();s.recentOccurrenceReceipts.length=2;
  s.recentOccurrenceReceipts[Symbol.iterator]=function*(){yield s.recentOccurrenceReceipts[0]};
  assert.equal(await repaired(s),null);
 });
 await test('candidate never executes unrelated own getter on unresolved record',async()=>{
  const s=state();let hits=0;
  Object.defineProperty(s.unresolvedSubmissions[0],'unexpected',{enumerable:true,get(){hits++;return 'not safe'}});
  assert.equal(await repaired(s),null);assert.equal(hits,0);
 });
 await test('predecessor already rejects unrelated unresolved record getter',async()=>{
  const s=state();let hits=0;
  Object.defineProperty(s.unresolvedSubmissions[0],'unexpected',{enumerable:true,get(){hits++;return 'not safe'}});
  assert.equal(await previous(s),null);assert.equal(hits,0);
 });
 await test('candidate rejects own getter on original record runEpoch with zero invocations',async()=>{
  const s=state();let hits=0;
  Object.defineProperty(s.unresolvedSubmissions[0],'runEpoch',{enumerable:true,get(){hits++;return 'E'}});
  assert.equal(await repaired(s),null);assert.equal(hits,0);
 });
 await test('predecessor already rejects original record runEpoch getter',async()=>{
  const s=state();let hits=0;
  Object.defineProperty(s.unresolvedSubmissions[0],'runEpoch',{enumerable:true,get(){hits++;return 'E'}});
  assert.equal(await previous(s),null);assert.equal(hits,0);
 });
 await test('candidate rejects own getter on recent receipt cycle with zero invocations',async()=>{
  const s=state();let hits=0;
  Object.defineProperty(s.recentOccurrenceReceipts[0],'cycle',{enumerable:true,get(){hits++;return 1}});
  assert.equal(await repaired(s),null);assert.equal(hits,0);
 });
 await test('predecessor already rejects receipt cycle getter',async()=>{
  const s=state();let hits=0;
  Object.defineProperty(s.recentOccurrenceReceipts[0],'cycle',{enumerable:true,get(){hits++;return 1}});
  assert.equal(await previous(s),null);assert.equal(hits,0);
 });
 await test('candidate denies descriptor Proxy trap on unresolved array',async()=>{
  const s=state();s.unresolvedSubmissions=new Proxy(s.unresolvedSubmissions,{getOwnPropertyDescriptor(t,k){if(k==='0')throw Error('trap');return Reflect.getOwnPropertyDescriptor(t,k)}});
  assert.equal(await repaired(s),null);
 });
 await test('candidate denies descriptor Proxy trap on receipt array',async()=>{
  const s=state();s.recentOccurrenceReceipts=new Proxy(s.recentOccurrenceReceipts,{getOwnPropertyDescriptor(t,k){if(k==='length')throw Error('trap');return Reflect.getOwnPropertyDescriptor(t,k)}});
  assert.equal(await repaired(s),null);
 });
 await test('candidate denies Proxy descriptor trap on receipt record',async()=>{
  const s=state();s.recentOccurrenceReceipts[0]=new Proxy(s.recentOccurrenceReceipts[0],{getOwnPropertyDescriptor(t,k){if(k==='cycle')throw Error('trap');return Reflect.getOwnPropertyDescriptor(t,k)}});
  assert.equal(await repaired(s),null);
 });
 await test('candidate ignores iterator entirely on dense ledgers',async()=>{
  const s=state();let n=0;
  s.unresolvedSubmissions[Symbol.iterator]=()=>{n++;throw Error('custom iterator')};
  s.recentOccurrenceReceipts[Symbol.iterator]=()=>{n++;throw Error('custom iterator')};
  assert(await repaired(s));assert.equal(n,0);
 });
 await test('candidate denies nested extra object in source record',async()=>{
  const s=state();s.unresolvedSubmissions[0].metadata={nested:true};assert.equal(await repaired(s),null);
 });
 await test('candidate accepts primitive extra data in source record',async()=>{
  const s=state();s.unresolvedSubmissions[0].extra='x';assert(await repaired(s));
 });
 await test('candidate rejects unresolved ledger nonarray',async()=>{
  const s=state();s.unresolvedSubmissions={0:s.unresolvedSubmissions[0],length:1};assert.equal(await repaired(s),null);
 });
 await test('candidate rejects recent ledger nonarray',async()=>{
  const s=state();s.recentOccurrenceReceipts=[];assert.equal(await repaired(s),null);
 });
 await test('candidate rejects malicious replayAllowed true original',async()=>{
  const s=state();s.unresolvedSubmissions[0].replayAllowed=true;assert.equal(await repaired(s),null);
 });
 await test('candidate rejects contradictory matching source original',async()=>{
  const s=state();s.unresolvedSubmissions.push({...s.unresolvedSubmissions[0]});assert.equal(await repaired(s),null);
 });
 await test('candidate rejects mismatch in source URL',async()=>{
  const s=state();s.archiveSourceGuard.sourceUrl='https://chatgpt.com/c/other';assert.equal(await repaired(s),null);
 });
 await test('candidate rejects cycle wrong receipt kind',async()=>{
  const s=state();s.recentOccurrenceReceipts[0].kind='VERIFIED_RESPONSE';assert.equal(await repaired(s),null);
 });
 await test('candidate rejects missing original receipt',async()=>{
  const s=state();s.recentOccurrenceReceipts=[];assert.equal(await repaired(s),null);
 });
 await test('candidate rejects review flag even with correct source',async()=>{
  const s=state();s.requiresReview=true;assert.equal(await repaired(s),null);
 });
 await test('candidate rejects manual acknowledgement hold',async()=>{
  const s=state();s.acknowledgementReviewHold=true;assert.equal(await repaired(s),null);
 });
 await test('candidate rejects safetyHold',async()=>{
  const s=state();s.safetyHold={reason:'STOP'};assert.equal(await repaired(s),null);
 });
 await test('candidate rejects current message already active',async()=>{
  const s=state();s.currentMessage='next';assert.equal(await repaired(s),null);
 });
 await test('candidate rejects physical click latch',async()=>{
  const s=state();s.submissionClickLatchedAt=999;assert.equal(await repaired(s),null);
 });
 await test('candidate rejects nonzero send attempt',async()=>{
  const s=state();s.sendAttempt=1;assert.equal(await repaired(s),null);
 });

 await test('new rejects spoofed template length that hides a changed final prompt',async()=>{
  const s=state();s.repeatSequence=new Proxy(['source','next','DIFFERENT'],{get(t,k,r){if(k==='length')return 2;return Reflect.get(t,k,r)}});
  assert.equal(await repaired(s),null);
 });
 await test('predecessor accepts forged shorter template despite changed final prompt -- mutant',async()=>{
  const s=state();s.repeatSequence=new Proxy(['source','next','DIFFERENT'],{get(t,k,r){if(k==='length')return 2;return Reflect.get(t,k,r)}});
  const o=await previous(s);assert(o);assert.equal(o.ordinal,2);
 });
 await test('new returns real suffix digest despite spoofed shorter template length for valid template',async()=>{
  const s=state(),expected=hash(['source','next']);
  let reads=0;s.repeatSequence=new Proxy(['source','next'],{get(t,k,r){if(k==='length'){reads++;return 1}return Reflect.get(t,k,r)}});
  const o=await repaired(s);assert(o);assert.equal(o.templateDigest,expected);assert.equal(reads,0);
 });
 await test('new rejects template own length descriptor Proxy trap',async()=>{
  const s=state();s.repeatSequence=new Proxy(s.repeatSequence,{getOwnPropertyDescriptor(t,k){if(k==='length')throw Error('descriptor');return Reflect.getOwnPropertyDescriptor(t,k)}});
  assert.equal(await repaired(s),null);
 });
 await test('new handles throwing template length getter without triggering it',async()=>{
  const s=state();let count=0;
  s.repeatSequence=new Proxy(s.repeatSequence,{get(t,k,r){if(k==='length'){count++;throw Error('unsafe get length')}return Reflect.get(t,k,r)}});
  const o=await repaired(s);assert(o);assert.equal(count,0);
 });
 await test('predecessor throws on hostile length getter -- unsafe mutation',async()=>{
  const s=state();let count=0;
  s.repeatSequence=new Proxy(s.repeatSequence,{get(t,k,r){if(k==='length'){count++;throw Error('unsafe get length')}return Reflect.get(t,k,r)}});
  await assert.rejects(previous(s),/unsafe get length/);assert(count>0);
 });
 await test('new ignores forged custom Array species that returns a matching suffix',async()=>{
  const s=state();s.repeatSequence=['source','WRONG'];
  let calls=0;
  s.repeatSequence.constructor={[Symbol.species]:function(n){
   calls++;const arr=Array(n).fill('next');
   return new Proxy(arr,{defineProperty(){return true}});
  }};
  assert.equal(await repaired(s),null);assert.equal(calls,0);
 });
 await test('predecessor trusts custom Array species that launders mismatched template -- mutant',async()=>{
  const s=state();s.repeatSequence=['source','WRONG'];
  let calls=0;
  s.repeatSequence.constructor={[Symbol.species]:function(n){
   calls++;const arr=Array(n).fill('next');
   return new Proxy(arr,{defineProperty(){return true}});
  }};
  const o=await previous(s);assert(o);assert(calls>0);
 });
 await test('new ignores throwing Array species getter',async()=>{
  const s=state();let calls=0;
  s.repeatSequence.constructor={get [Symbol.species](){calls++;throw Error('species unsafe')}};
  assert(await repaired(s));assert.equal(calls,0);
 });
 await test('predecessor invokes throwing Array species getter -- mutant',async()=>{
  const s=state();let calls=0;
  s.repeatSequence.constructor={get [Symbol.species](){calls++;throw Error('species unsafe')}};
  await assert.rejects(previous(s),/species unsafe/);assert.equal(calls,1);
 });
 await test('new binds prompt digest to own data despite getter-spoofed queue index',async()=>{
  const s=state();let calls=0;
  s.queue=new Proxy(['next'],{get(t,k,r){if(k==='0'){calls++;return 'FAKE'}return Reflect.get(t,k,r)}});
  const o=await repaired(s);assert(o);assert.equal(o.promptDigest,hash('next'));assert.equal(calls,0);
 });
 await test('predecessor computes wrong digest from getter-spoofed queue index -- mutant',async()=>{
  const s=state();let calls=0;
  s.queue=new Proxy(['next'],{get(t,k,r){if(k==='0'){calls++;return 'FAKE'}return Reflect.get(t,k,r)}});
  const o=await previous(s);assert(o);assert.equal(o.promptDigest,hash('FAKE'));assert(calls>0);
 });
 await test('new rejects spoofed queue length that hides invalid prompt tail',async()=>{
  const s=state();
  s.queue=new Proxy(['next','UNEXPECTED'],{get(t,k,r){if(k==='length')return 1;return Reflect.get(t,k,r)}});
  assert.equal(await repaired(s),null);
 });
 await test('predecessor accepts spoofed shorter queue despite hidden tail -- mutant',async()=>{
  const s=state();
  s.queue=new Proxy(['next','UNEXPECTED'],{get(t,k,r){if(k==='length')return 1;return Reflect.get(t,k,r)}});
  assert(await previous(s));
 });
 await test('new rejects sparse template with forged small length',async()=>{
  const s=state();const a=['source','next','third'];delete a[2];
  s.repeatSequence=new Proxy(a,{get(t,k,r){if(k==='length')return 2;return Reflect.get(t,k,r)}});
  assert.equal(await repaired(s),null);
 });
 await test('new rejects hostile queue iterator and uses genuine own queue',async()=>{
  const s=state();let calls=0;
  s.queue[Symbol.iterator]=()=>{calls++;throw Error('unsafe iterator')};
  const o=await repaired(s);assert(o);assert.equal(calls,0);
 });
 await test('new compares duplicate prompt ordinals exactly',async()=>{
  const s=state();s.repeatSequence=['source','next','next'];s.queue=['next'];
  s.recentOccurrenceReceipts.push({
   runEpoch:'E',cycle:1,ordinal:2,id:'E/1/2',kind:'VERIFIED_RESPONSE',messageSha256:hash('next')
  });
  const o=await repaired(s);assert(o);assert.equal(o.ordinal,3);
 });
 await test('new still rejects queue not matching actual suffix',async()=>{
  const s=state();s.repeatSequence=['source','old'];s.queue=['new'];
  assert.equal(await repaired(s),null);
 });
 await test('new refuses prototype-inherited queue slot even with value',async()=>{
  const s=state();const arr=['next'];delete arr[0];
  Object.setPrototypeOf(arr,Object.assign(Object.create(Array.prototype),{0:'next'}));
  s.queue=arr;assert.equal(await repaired(s),null);
 });
 await test('new queue length descriptor throwing proxy fails closed',async()=>{
  const s=state();s.queue=new Proxy(s.queue,{getOwnPropertyDescriptor(t,k){if(k==='length')throw Error('invalid length');return Reflect.getOwnPropertyDescriptor(t,k)}});
  assert.equal(await repaired(s),null);
 });
 assert.equal(cases.length,52);
 console.log(JSON.stringify({lane,total:cases.length,pass:cases.length,
 priorSHA256:sha(old),candidateSHA256:sha(modern),
 historicalUnsafeMutants:5,physicalSends:0,releaseAuthority:false,cases}));
})().catch(e=>{console.error(e.stack||e);process.exitCode=1});
