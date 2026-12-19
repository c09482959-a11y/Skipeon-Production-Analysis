'use strict';
// Independent read-only negative test of the *actual* QA1752 page-owner and
// one-use ACK trace validation functions. Test-owned objects only, no Chrome
// profile, network, credentials, running worker, storage write or Send.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const vm=require('node:vm'),assert=require('node:assert/strict');
const stage=path.resolve(__dirname,'../..');
const parent=stage;
const sha=b=>crypto.createHash('sha256').update(b).digest('hex').toUpperCase();
const expected='1E4E43CC4AD6390064524CFAEA2331FF187FB7B3C8584A026CFFD38BF80A4B22';
const src=fs.readFileSync(path.resolve(parent,'application/background.js'));
assert.equal(sha(src),expected);
assert.equal(sha(fs.readFileSync(path.resolve(stage,'application/background.js'))),expected);
const source=src.toString('utf8').replace(/\r\n/g,'\n');
function cut(start,end) {
 const a=source.indexOf(start);
 const b=source.indexOf(end,a+start.length);
 assert.ok(a>0&&b>a,'EXACT_RUNTIME_FN_NOT_FOUND '+start);
 return source.slice(a,b);
}
const fragments=[
 cut('function ackPathScopeMatches(', 'function ackPathScope('),
 cut('function ackPathScope(', '/** @param {string} extensionId */'),
 cut('function ackPathSenderMatches(', '/** @param {string} code @param {number} now */')
];
const runtime=vm.runInNewContext(fragments.join('\n')+
 '\n({ackPathScopeMatches,ackPathScope,ackPathSenderMatches})');
const runEpoch='safe-epoch-1';
const target='https://chatgpt.com/c/safety-qa-owned-123';
const token='12345678-1234-1234-1234-123456789abc';
function state() {
 return {status:'RUNNING',phase:'SUBMITTING',submittedUserTurnCommitted:false,
  submittedUserTurnKey:null,runEpoch,tabId:43,targetUrl:target,
  dispatchObservationToken:token,dispatchObservationIntentAt:1700000000000,
  submissionClickLatchedAt:1700000000100,currentMessage:'owned prompt',
  queue:['owned prompt','untouched next']};
}
function receipt(s) {
 return {epoch:s.runEpoch,tabId:s.tabId,target:s.targetUrl,
  token:s.dispatchObservationToken,intentAt:s.dispatchObservationIntentAt};
}
function sender(scope) {
 return {id:'isolated-extension-test-id',frameId:0,
   origin:'https://chatgpt.com',url:scope.target,documentUrl:scope.target,
   tab:{id:scope.tabId,incognito:false,url:scope.target},
   documentId:'isolated-document-1',documentLifecycle:'active'};
}
let passed=0,failed=0;
const negativeResults=[];
function check(label, predicate) {
 try {assert.equal(predicate(),true,label);passed++;}
 catch(err){failed++;negativeResults.push({label,error:String(err)});}
}
let s=state(),r=receipt(s),scope=runtime.ackPathScope(s),who=sender(scope);
check('valid source-bound scope',()=>runtime.ackPathScopeMatches(r,s)===true);
check('valid extension sender with complete ownership',()=>
 runtime.ackPathSenderMatches(scope,who,who.id)===true);
check('real scope projection equals exact source fields',()=>
 JSON.stringify(scope)===JSON.stringify(r));
const scopeMutations=[
 ['forged receipt epoch',(r,s)=>r.epoch='foreign'],
 ['forged receipt tab',(r,s)=>r.tabId=44],
 ['forged receipt target',(r,s)=>r.target='https://evil.example/'],
 ['forged receipt token',(r,s)=>r.token='not-current-token'],
 ['forged receipt intent',(r,s)=>r.intentAt=1700000000999],
 ['stopped controller',(r,s)=>s.status='STOPPED'],
 ['review-required phase',(r,s)=>s.phase='REVIEW_REQUIRED'],
 ['already committed user turn',(r,s)=>s.submittedUserTurnCommitted=true],
 ['already acknowledged turn key',(r,s)=>s.submittedUserTurnKey='old-key'],
 ['empty epoch',(r,s)=>s.runEpoch=''],
 ['foreign tab owner',(r,s)=>s.tabId=44],
 ['foreign queue target',(r,s)=>s.targetUrl='https://chatgpt.com/c/elsewhere'],
 ['invalid observation token',(r,s)=>s.dispatchObservationToken='not-a-uuid'],
 ['different observation intent',(r,s)=>s.dispatchObservationIntentAt=1700000000800],
 ['pre-intent click timestamp',(r,s)=>s.submissionClickLatchedAt=1699999999999],
 ['malformed message type',(r,s)=>s.currentMessage=42],
 ['changed queue head',(r,s)=>s.queue[0]='foreign prompt'],
 ['empty queue',(r,s)=>s.queue=[]],
 ['no durable queue',(r,s)=>s.queue=null],
 ['missing epoch',(r,s)=>delete s.runEpoch],
 ['missing receipt target',(r,s)=>delete r.target]
];
const senderMutations=[
 ['foreign extension',(who,scope)=>who.id='wrong-extension'],
 ['subframe',(who,scope)=>who.frameId=1],
 ['foreign origin',(who,scope)=>who.origin='https://evil.example'],
 ['wrong document URL',(who,scope)=>who.url='https://chatgpt.com/c/other'],
 ['mismatched documentUrl',(who,scope)=>who.documentUrl='https://chatgpt.com/c/other'],
 ['foreign source tab',(who,scope)=>who.tab.id=44],
 ['incognito sender',(who,scope)=>who.tab.incognito=true],
 ['wrong tab URL',(who,scope)=>who.tab.url='https://chatgpt.com/c/other'],
 ['missing sender tab',(who,scope)=>delete who.tab],
 ['missing document ID',(who,scope)=>delete who.documentId],
 ['empty document ID',(who,scope)=>who.documentId=''],
 ['oversized document ID',(who,scope)=>who.documentId='x'.repeat(129)],
 ['prerender lifecycle',(who,scope)=>who.documentLifecycle='prerender']
];
for(const [label,mutate] of scopeMutations) {
 let x=receipt(state()),y=state();
 mutate(x,y);
 check('scope denies '+label,()=>runtime.ackPathScopeMatches(x,y)===false);
}
for(const [label,mutate] of senderMutations) {
 const y=state(),sc=runtime.ackPathScope(y),who=sender(sc);
 mutate(who,sc);
 check('sender denies '+label,()=>
   runtime.ackPathSenderMatches(sc,who,'isolated-extension-test-id')===false);
}
// Reproducible input fuzzing, never mutate source or runtime safety guards.
let seed=0x17531753;
const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed;};
const runs=2048;
const byKind={scope:0,sender:0};
for(let i=0;i<runs;i++) {
 const type=i%2===0?'scope':'sender';
 if(type==='scope') {
  const mut=scopeMutations[rand()%scopeMutations.length];
  const x=receipt(state()),y=state();
  mut[1](x,y);
  check('fuzz scope #'+i+' '+mut[0],()=>runtime.ackPathScopeMatches(x,y)===false);
 } else {
  const mut=senderMutations[rand()%senderMutations.length];
  const y=state(),sc=runtime.ackPathScope(y),w=sender(sc);
  mut[1](w,sc);
  check('fuzz sender #'+i+' '+mut[0],()=>
   runtime.ackPathSenderMatches(sc,w,'isolated-extension-test-id')===false);
 }
 byKind[type]++;
}
const report={
 schema:'QA1753_ADVERSARIAL_ACK_TRACE_SCOPE_AND_SENDER_V1',
 exactApplicationSourceSHA256:expected,
 sourceFunctions:['ackPathScopeMatches','ackPathScope','ackPathSenderMatches'],
 exactSourceFragmentsExtracted:3,
 legitimateScopeAndSenderPositivePasses:3,
 deterministicFuzzSeed:'0x17531753',
 directlyDeniedScopeMutations:scopeMutations.length,
 directlyDeniedSenderMutations:senderMutations.length,
 fuzzScenarios:runs,fuzzByKind:byKind,
 totalPassed:passed,totalFailed:failed,
 errors:negativeResults,
 authenticatedSends:0,realChromeTouched:false,installedProductionTouched:false,
 noRuntimeMutation:true,release:'BLOCKED_NONRELEASE_INDEPENDENT_RESEARCH'
};
const receiptPath=path.resolve(__dirname,'QA1753_SOURCE_EXACT_ACK_SCOPE_SENDER_FUZZ.json');
assert.equal(fs.existsSync(receiptPath),false,'NO_RECEIPT_OVERWRITE');
fs.writeFileSync(receiptPath,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
console.log('ACK_SOURCE_PROPERTY_PASS='+passed+' FAIL='+failed+
 ' SOURCESHA='+expected+' RECEIPT_SHA='+sha(fs.readFileSync(receiptPath)));
if(failed) {console.error(negativeResults.slice(0,5));process.exitCode=1;}
