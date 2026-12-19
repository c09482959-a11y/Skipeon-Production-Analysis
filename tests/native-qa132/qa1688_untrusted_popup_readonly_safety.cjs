'use strict';
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto'),
 assert=require('node:assert/strict');
const sourcePath=process.argv[2];
const source=fs.readFileSync(sourcePath,'utf8');
const digest=crypto.createHash('sha256').update(fs.readFileSync(sourcePath)).digest('hex').toUpperCase();
assert.equal(digest,'DE398BA9E5A62F2D794A392063CC881CAD006A8CFE4A4D967BC41C30CCE21305',
  'Test must use the exact nonreleased candidate popup');
function between(start,end){
 const from=source.indexOf(start),to=source.indexOf(end,from+start.length);
 assert.ok(from>=0&&to>from,'Missing source function boundary '+start);
 return source.slice(from,to);
}
const ctx=vm.createContext({Object,Array,String,Number,Boolean,RegExp,Math});
for(const [start,end] of [
 ['function isSafePromptArray(', 'function originalSequence('],
 ['function safetyPausedMessage(', 'function sendPipelineStatus('],
 ['function sendPipelineStatus(', 'function retainedSubmissionReview('],
 ['function retainedSubmissionReview(', 'function stoppedReviewStatus('],
 ['function continuousQueueStatus(', 'function chatTargetUrl('],
 ['function parsePopupState(', '// Initial Sync and Listener']
])vm.runInContext(between(start,end),ctx);
const rows=[];
function test(name,callback){callback();rows.push(name);}
for(const [label,value] of [
 ['null',null],['undefined',undefined],['number',2],['text','RUNNING'],
 ['array',[]],['array with status',[{status:'RUNNING'}]],['boolean',true]
])test('read-only untrusted state rejects '+label,()=>assert.equal(ctx.parsePopupState(value),null));
const valid={status:'RUNNING',runEpoch:'owner',queue:['prompt']};
test('valid object preserves read-only identity',()=>assert.equal(ctx.parsePopupState(valid),valid));
test('object without owner stays an inert view',()=>{
 const obj=ctx.parsePopupState({});
 assert.equal(obj.status,undefined);
});
test('empty array is valid empty prompt list',()=>assert.equal(ctx.isSafePromptArray([]),true));
test('whitespace prompt rejected',()=>assert.equal(ctx.isSafePromptArray(['  ']),false));
test('nonstring prompt rejected',()=>assert.equal(ctx.isSafePromptArray(['safe',null]),false));
test('sparse prompt rejected',()=>{
 const sparse=['safe','second'];delete sparse[1];
 assert.equal(ctx.isSafePromptArray(sparse),false);
});
test('held running owner reports safety without authorizing Send',()=>{
 const s={...valid,safetyHold:{kind:'REPEATED_UNVERIFIED_FIRST_SEND',runEpoch:'owner'}};
 assert.match(ctx.safetyPausedMessage(s),/queued prompts preserved/);
 assert.equal(ctx.safetyPausedMessage({...s,status:'STOPPED'}),null);
 assert.equal(ctx.safetyPausedMessage({...s,runEpoch:'successor'}),null);
});
test('current Send pipeline is observational only',()=>{
 const s={status:'RUNNING',phase:'SUBMITTING',runEpoch:'owner',
  tabId:15,sendAttempt:1,
  lastSendPipelineReceipt:{stage:'TEXT_VERIFIED',runEpoch:'owner',tabId:15,attempt:1}};
 assert.match(ctx.sendPipelineStatus(s),/not delivery proof/);
 assert.equal(ctx.sendPipelineStatus({...s,runEpoch:'new'}),'');
 assert.equal(ctx.sendPipelineStatus({...s,lastSendPipelineReceipt:{...s.lastSendPipelineReceipt,stage:'CLICK'} }),'');
});
test('stale pre-click witness never presents new-current acceptance',()=>{
 const s={status:'RUNNING',phase:'SUBMITTING',runEpoch:'owner',tabId:15,sendAttempt:2,
  preClickFailureWitness:{runEpoch:'previous',sourceTabId:15,sendAttempt:2,count:3,promptChars:4,kind:'COMPOSER_NOT_FOUND'},
  currentMessage:'abcd'};
 assert.equal(ctx.sendPipelineStatus(s),'');
});
test('untyped stage and failure kind cannot become displayed proof',()=>{
 const s={status:'RUNNING',phase:'SUBMITTING',runEpoch:'owner',tabId:15,sendAttempt:1,
  lastSendPipelineReceipt:{runEpoch:'owner',tabId:15,attempt:1,stage:1},
  preClickFailureWitness:{runEpoch:'owner',sourceTabId:15,sendAttempt:1,count:1,promptChars:4,kind:{toString:()=> 'COMPOSER_NOT_FOUND'}},
  currentMessage:'abcd'};
 assert.equal(ctx.sendPipelineStatus(s),'');
});
test('negative and noninteger safety witness counts never create evidence',()=>{
 const s={status:'RUNNING',phase:'SUBMITTING',runEpoch:'owner',tabId:15,sendAttempt:1,currentMessage:'abcd',
  preClickFailureWitness:{runEpoch:'owner',sourceTabId:15,sendAttempt:1,count:0.3,promptChars:4,kind:'COMPOSER_NOT_FOUND'}};
 assert.equal(ctx.sendPipelineStatus(s),'');
});
test('continuous queue status is a display, never a Send receipt',()=>{
 const s={status:'RUNNING',phase:'READY',runEpoch:'owner',queue:['one','two'],cyclesCompleted:4,submittedUserTurnCommitted:false};
 const v=ctx.continuousQueueStatus(s,4);
 assert.ok(typeof v==='string');
 assert.match(v,/queued prompts remaining/);
 assert.doesNotMatch(v,/submitted and awaiting/);
});
assert.equal(rows.length,19);
console.log('QA1688_POPUP_SOURCE_EXACT_READONLY_NEGATIVES '+JSON.stringify({
 schema:'QA1688-readonly-untrusted-chrome-storage-and-popup-pipeline-negative-v1',
 popupSHA256:digest,passed:rows.length,total:19,
 noChromeActions:true,noAuthenticatedSends:true,
 noMutationOfStoredQueues:true,release:'BLOCKED',names:rows
}));
