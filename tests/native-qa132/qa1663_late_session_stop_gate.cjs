'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const crypto=require('node:crypto'),vm=require('node:vm');
const root=path.resolve(__dirname,'../..');
const source=fs.readFileSync(path.join(root,'application/background.js'),'utf8');
const hash=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
const parentSHA='C984E627C9242D6AC2E1C3FAD7225A27175AD5F9B81C3F0EE18C6A8FAA7B9151';
const actual=process.env.QA1663_EXPECTED_SHA||parentSHA;
assert.equal(hash(source),actual);
function part(a,b){const i=source.indexOf(a),j=source.indexOf(b,i+a.length);
 assert.ok(i>=0&&j>i,'Missing exact source fragment '+a);return source.slice(i,j);}
const durable=part('function durableStateFingerprint(', '// Normalize developer-visible failures');
const review=part('async function retainExpiredIntentForReview(', 'function durableReceiptClippedView(');
assert.ok(review.includes('const exactReviewOwner = async (expected, requireExact=true) => {'));
assert.ok(review.includes("'skipeonStopPriorityIntentV1'"));
const reason='Possible submission retained; observing original conversation only. No further Send is permitted.';
const base=()=>({
 status:'RUNNING',phase:'SUBMITTING',runEpoch:'e1662',
 tabId:41,targetUrl:'https://chatgpt.com/c/a',queue:['prompt'],repeatSequence:['prompt'],
 currentMessage:'prompt',sendAttempt:1,
 acknowledgementReviewHold:true,requiresReview:true,
 submissionClickLatchedAt:16500,lastAttemptOutcome:{kind:'SUBMISSION_INTENT_PENDING'},
 recoveryReason:reason,updatedAt:100
});
function create(opts={}){
 let localCalls=0,sessionCalls=0,alive=true,writes=0;
 const next=base(),control={
  automationState:structuredClone(next),automationRunEpoch:next.runEpoch,
  automationUserStop:false,skipeonStopPriorityIntentV1:null,isRunning:true
 },session={skipeonStopRecoveryFenceV1:null};
 if(opts.patchLocal)Object.assign(control,opts.patchLocal);
 if(opts.removeLocal)delete control[opts.removeLocal];
 if(opts.patchSession)Object.assign(session,opts.patchSession);
 if(opts.removeSession)delete session[opts.removeSession];
 const chrome={storage:{
  local:{get:async()=>{
   localCalls++;
   if(opts.throwLocal===localCalls)throw Error('INJECTED_STORAGE_FAILURE');
   if(opts.revokeAtLocal===localCalls)alive=false;
   const x=structuredClone(control);
   if(opts.falseAtLocal===localCalls)x.isRunning=false;
   if(opts.queueMutatedAtLocal===localCalls)x.automationState.queue.push('different');
   if(opts.priorityStopAtLocal===localCalls)x.skipeonStopPriorityIntentV1='STOP';
   if(opts.localStopAtLocal===localCalls)x.automationUserStop=true;
   if(opts.stopSessionAtLocal===localCalls)session.skipeonStopRecoveryFenceV1='STOP';
   return x;
  }},
  session:{get:async()=>{
   sessionCalls++;
   if(opts.throwSession===sessionCalls)throw Error('INJECTED_SESSION_FAILURE');
   if(opts.revokeAtSession===sessionCalls)alive=false;
   const x=structuredClone(session);
   if(opts.sessionStopAt===sessionCalls)x.skipeonStopRecoveryFenceV1='STOP';
   return x;
  }}
 }};
 const ctx=vm.createContext({
  chrome,Object,Boolean,Array,JSON,Date,
  AUTOMATION_STATE_KEY:'automationState',AUTOMATION_EPOCH_KEY:'automationRunEpoch',
  AUTOMATION_STOP_KEY:'automationUserStop',
  recoveryOwnerFence:()=>()=>alive,
  expiredUnattributedIntent:()=>false,
  persistState:async()=>{writes++;return true;}
 });
 vm.runInContext(durable+'\n'+review,ctx,{filename:'qa1662-exact-source-recovery-fragments.js'});
 return {call:()=>ctx.retainExpiredIntentForReview(next),stats:()=>({localCalls,sessionCalls,writes})};
}
const cases=[
 ['unchanged authenticated held owner',{},true],
 ['local Stop explicitly true',{patchLocal:{automationUserStop:true}},false],
 ['priority Stop marked',{patchLocal:{skipeonStopPriorityIntentV1:'STOP'}},false],
 ['priority Stop marker absent',{removeLocal:'skipeonStopPriorityIntentV1'},false],
 ['session Stop marked',{patchSession:{skipeonStopRecoveryFenceV1:'STOP'}},false],
 ['session Stop marker absent',{removeSession:'skipeonStopRecoveryFenceV1'},false],
 ['different epoch',{patchLocal:{automationRunEpoch:'new-epoch'}},false],
 ['different canonical queue',{patchLocal:{automationState:{...base(),queue:['different']}}},false],
 ['recovery owner revoked on second local read',{revokeAtLocal:2},false],
 ['last local read rejected',{throwLocal:3},false],
 ['last session read rejected',{throwSession:2},false],
 ['local STOP true at last read',{localStopAtLocal:3},false],
 ['priority Stop at last read',{priorityStopAtLocal:3},false],
 ['session Stop at second read',{sessionStopAt:2},false],
 ['durable isRunning false',{patchLocal:{isRunning:false}},false],
 ['durable isRunning absent',{removeLocal:'isRunning'},false],
 ['durable isRunning false at final local read',{falseAtLocal:3},false],
 ['emergency Stop published during final local read',{stopSessionAtLocal:3},false],
 ['emergency session read fails on final recheck',{throwSession:3},false]
];
(async()=>{
 const failures=[],passing=[];
 for(const [name,opts,expected] of cases){
  const ctx=create(opts),got=await ctx.call(),stats=ctx.stats();
  if(got!==expected)failures.push({name,expected,got,stats});else passing.push(name);
 }
 console.log('QA1663_EXACT_LATE_SESSION_STOP_RACE '+JSON.stringify({
  sourceSHA256:hash(source),cases:cases.length,passed:passing.length,failed:failures.length,
  failures,originalSourceFunctions:true,actualChromeStateModified:false,
  physicalAuthenticatedSends:0,release:'BLOCKED'}));
 assert.equal(failures.length,0,'Held review owner accepted disabled durable running control');
})().catch(err=>{console.error(err.stack);process.exitCode=1});
