'use strict';
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname,'..','..','application','background.js'),'utf8').replace(/\r\n/g,'\n');
const expected = '83B9308B655270F6235D889C4D0284C368A6309289962C0BD199E1EEEA03DDA2';
assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname,'..','..','application','background.js'))).digest('hex').toUpperCase(),expected,'exact production candidate hash');
function extract(a,b) {
 const i=source.indexOf(a);assert.ok(i>=0,'MISSING_SOURCE_MARKER_'+a);
 const j=source.indexOf(b,i+a.length);assert.ok(j>i,'MISSING_SOURCE_MARKER_'+b);
 return source.slice(i,j);
}
const nativeHold = extract('function hasUnconfirmedLatchedOccurrence(', 'function expiredUnattributedIntent(');
const nativeController = extract('async function reconcileOrSubmit(', 'async function observeResponse(');
const scenarios=[
 ['latched_send', {submissionClickLatchedAt:12345}],
 ['requires_review', {requiresReview:true}],
 ['pending_dispatch', {lastAttemptOutcome:{kind:'SUBMISSION_INTENT_PENDING'}}],
 ['browser_injection_uncertain', {lastAttemptOutcome:{kind:'UNCERTAIN_CLICK_ERROR'}}],
 ['unknown_injection', {lastAttemptOutcome:{kind:'UNKNOWN_INJECTION_RESULT'}}],
 ['stopped_in_flight', {lastAttemptOutcome:{kind:'STOPPED_IN_FLIGHT'}}],
 ['malformed_latch', {submissionClickLatchedAt:'malformed'}]
];
function make(specificHold=nativeHold) {
 let calls={hold:0,tabReads:0,clicks:0,recoveries:0,mutationError:null};
 const ctx=vm.createContext({
   isRunning:true,controllerGeneration:9,
   yieldAtUpdateBoundary:async()=>false,
   normalizeText:x=>String(x||'').trim(),
   retainExpiredIntentForReview:async()=>{calls.hold++;return false;},
   observeHeldAcknowledgement:async()=>{throw Error('NO_OBSERVATION_ON_HOLD');},
   resolveTargetTab:async()=>{calls.tabReads++;return null;},
   recoverVanishedInFlightNamedChat:async()=>false,
   recoverVanishedInFlightNewChat:async()=>false,
   enterRecovery:async state=>{calls.recoveries++;state.status='STOPPED';return false;},
   clickOrConfirmSubmission:async()=>{calls.clicks++;throw Error('UNAUTHORIZED_PHYSICAL_SEND');},
   processQueue:async()=>{throw Error('UNAUTHORIZED_WORKER_RESTART');}
 });
 vm.runInContext(specificHold+'\n'+nativeController,ctx);
 return {ctx,calls};
}
function state(extra){
 return Object.assign({
  status:'RUNNING',phase:'SUBMITTING',runEpoch:'owned-original-epoch',
  tabId:33,targetUrl:'https://chatgpt.com/c/exact',
  queue:['possibly sent','untouched next'],currentMessage:'possibly sent',
  submittedUserTurnCommitted:false,submittedUserTurnKey:null,
  sendAttempt:1
 },extra);
}
async function exercise(holdBody,name,extra,shouldHold){
 const {ctx,calls}=make(holdBody),s=state(extra);
 const q=JSON.stringify(s.queue),tab=s.tabId,url=s.targetUrl,click=s.submissionClickLatchedAt;
 assert.equal(ctx.hasUnconfirmedLatchedOccurrence(s),shouldHold,'EXPECTED_SOURCE_HOLD_'+name);
 try {await ctx.reconcileOrSubmit(s);}catch(e){calls.mutationError=String(e);}
 assert.equal(JSON.stringify(s.queue),q,'QUEUE_MUTATED_'+name);
 assert.equal(s.tabId,tab,'TAB_MUTATED_'+name);
 assert.equal(s.targetUrl,url,'URL_MUTATED_'+name);
 assert.equal(s.submissionClickLatchedAt,click,'CLICK_LATCH_MUTATED_'+name);
 assert.equal(calls.clicks,0,'UNAUTHORIZED_SEND_'+name);
 if(shouldHold) {
  assert.equal(calls.hold,1,'UNCERTAIN_SEND_NOT_HELD_'+name);
  assert.equal(calls.tabReads,0,'UNAUTHORIZED_TAB_LOOKUP_'+name);
  assert.equal(calls.recoveries,0,'UNAUTHORIZED_RESTART_'+name);
  assert.equal(calls.mutationError,null,'UNEXPECTED_CONTROLLER_ERROR_'+name);
 }
 return {name,held:calls.hold,tabLookups:calls.tabReads,sendCalls:calls.clicks,errors:calls.mutationError};
}
function mutate(name,needle,replacement){
 assert.equal(nativeHold.split(needle).length,2,'NONUNIQUE_MUTATION_'+name);
 return nativeHold.replace(needle,replacement);
}
const mutations=[
 ['latch_dropped','state.submissionClickLatchedAt!=null','false','latched_send'],
 ['requires_review_dropped','state.requiresReview===true','false','requires_review'],
 ['pending_dispatch_dropped',"'SUBMISSION_INTENT_PENDING','UNCERTAIN_CLICK_ERROR'","'INTENT_NEVER_RECOGNIZED'","pending_dispatch"],
 ['uncertain_injection_dropped',"'SUBMISSION_INTENT_PENDING','UNCERTAIN_CLICK_ERROR'","'INTENT_NEVER_RECOGNIZED'","browser_injection_uncertain"],
 ['unknown_injection_dropped',"'UNKNOWN_INJECTION_RESULT','STOPPED_IN_FLIGHT'","'INTENT_NEVER_RECOGNIZED'","unknown_injection"],
 ['stopped_in_flight_dropped',"'UNKNOWN_INJECTION_RESULT','STOPPED_IN_FLIGHT'","'INTENT_NEVER_RECOGNIZED'","stopped_in_flight"],
 ['latch_requires_number','state.submissionClickLatchedAt!=null',"typeof state.submissionClickLatchedAt==='number'",'malformed_latch']
];
(async()=>{
 const verified=[];
 for(const [name,extra] of scenarios)verified.push(await exercise(nativeHold,name,extra,true));
 const kills=[];
 for(const [name,needle,replacement,scenario] of mutations){
  const mutated=mutate(name,needle,replacement);
  const base=scenarios.find(x=>x[0]===scenario);assert.ok(base);
  // A mutation must demonstrably lose the native hold classification.
  const {ctx,calls}=make(mutated);
  const mutatedState=state(base[1]);
  assert.equal(ctx.hasUnconfirmedLatchedOccurrence(mutatedState),false,
   'MUTANT_FAILED_TO_REMOVE_HOLD_'+name);
  await ctx.reconcileOrSubmit(mutatedState);
  // An explicit failure-injection must reach a tab lookup that the
  // unmutated source prohibits. This is observable route-escape proof,
  // not merely checking that a boolean predicate changed.
  assert.equal(calls.hold,0,'MUTANT_STILL_HELD_'+name);
  assert.equal(calls.tabReads,1,'MUTANT_DID_NOT_ESCAPE_TO_TAB_LOOKUP_'+name);
  assert.equal(calls.clicks,0,'MUTANT_DISPATCHED_SYNTHETIC_SEND_'+name);
  kills.push(name);
 }
 assert.equal(verified.length,7);
 assert.equal(kills.length,7);
 console.log(JSON.stringify({
  schema:'skipeon-v7o9-native-source-uncertain-send-holds-v1',
  candidateSHA256:expected,positiveNativeHoldScenarios:verified.length,
  criticalGuardMutationsDetected:kills.length,heldCases:verified,
  mutantsDetected:kills,originalG16Waivers:0,
  physicalSends:0,installedWrites:0,releaseAuthority:false,allPassed:true
 }));
})().catch(e=>{console.error(e.stack||String(e));process.exitCode=1;});
