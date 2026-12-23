'use strict';
const {stripTypedSendChangesFromHistoricalMutation}=require('./qa_v4_reconstitute_previous_immutable_source.cjs');
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const [lane]=process.argv.slice(2);
const newFile=require('node:path').resolve('application','background.js');
const {restoreQA132Ledger}=require('./qa_ledger_predecessor_reconstruct.cjs');
const {restoreQA132Suffix}=require('./qa_suffix_predecessor_reconstruct.cjs');
const {restoreUpdateFence}=require('./qa_update_fence_predecessor_reconstruct.cjs');
const {restoreSubmissionBaseline}=require('./qa_submission_baseline_predecessor_reconstruct.cjs');
const {restoreCycleOwnData}=require('./qa_cycle_own_data_predecessor_reconstruct.cjs');
const {restoreRenderedOwnData}=require('./qa_rendered_own_data_predecessor_reconstruct.cjs');
const {restoreSubmissionSnapshot}=require('./qa_submission_snapshot_predecessor_reconstruct.cjs');assert(['PRIMARY','IDENTICAL'].includes(lane));
const sha=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
let modern=fs.readFileSync(newFile,'utf8'),old=restoreQA132Ledger(restoreQA132Suffix(restoreUpdateFence(restoreSubmissionBaseline(restoreSubmissionSnapshot(restoreRenderedOwnData(restoreCycleOwnData(modern)))))));
old=stripTypedSendChangesFromHistoricalMutation(old);
assert.equal(sha(old),'B2177058F4BB7AB25AA6A39D89DD90AF2AAB1BF4EFFCD63F8032EB5907C53AFE');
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
 await test('original unresolved ledger with iterator-concealed hole admitted by predecessor mutant',async()=>{
  const s=state();s.unresolvedSubmissions.length=2;
  s.unresolvedSubmissions[Symbol.iterator]=function*(){yield s.unresolvedSubmissions[0]};
  assert(await previous(s));
 });
 await test('original unresolved ledger with iterator-concealed hole denied by patch',async()=>{
  const s=state();s.unresolvedSubmissions.length=2;
  s.unresolvedSubmissions[Symbol.iterator]=function*(){yield s.unresolvedSubmissions[0]};
  assert.equal(await repaired(s),null);
 });
 await test('recent receipt ledger iterator-concealed hole admitted by predecessor mutant',async()=>{
  const s=state();s.recentOccurrenceReceipts.length=2;
  s.recentOccurrenceReceipts[Symbol.iterator]=function*(){yield s.recentOccurrenceReceipts[0]};
  assert(await previous(s));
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
 await test('predecessor executes unrelated unresolved record getter while hashing -- mutant',async()=>{
  const s=state();let hits=0;
  Object.defineProperty(s.unresolvedSubmissions[0],'unexpected',{enumerable:true,get(){hits++;return 'not safe'}});
  assert(await previous(s));assert(hits>0);
 });
 await test('candidate rejects own getter on original record runEpoch with zero invocations',async()=>{
  const s=state();let hits=0;
  Object.defineProperty(s.unresolvedSubmissions[0],'runEpoch',{enumerable:true,get(){hits++;return 'E'}});
  assert.equal(await repaired(s),null);assert.equal(hits,0);
 });
 await test('predecessor executes original record runEpoch getter -- mutant',async()=>{
  const s=state();let hits=0;
  Object.defineProperty(s.unresolvedSubmissions[0],'runEpoch',{enumerable:true,get(){hits++;return 'E'}});
  assert(await previous(s));assert(hits>0);
 });
 await test('candidate rejects own getter on recent receipt cycle with zero invocations',async()=>{
  const s=state();let hits=0;
  Object.defineProperty(s.recentOccurrenceReceipts[0],'cycle',{enumerable:true,get(){hits++;return 1}});
  assert.equal(await repaired(s),null);assert.equal(hits,0);
 });
 await test('predecessor executes receipt cycle getter -- mutant',async()=>{
  const s=state();let hits=0;
  Object.defineProperty(s.recentOccurrenceReceipts[0],'cycle',{enumerable:true,get(){hits++;return 1}});
  assert(await previous(s));assert(hits>0);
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
 assert.equal(cases.length,32);
 console.log(JSON.stringify({lane,total:cases.length,pass:cases.length,
 priorSHA256:sha(old),candidateSHA256:sha(modern),
 historicalUnsafeMutants:5,physicalSends:0,releaseAuthority:false,cases}));
})().catch(e=>{console.error(e.stack||e);process.exitCode=1});
