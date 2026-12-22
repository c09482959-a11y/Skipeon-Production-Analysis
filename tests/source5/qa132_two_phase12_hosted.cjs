'use strict';
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const [lane]=process.argv.slice(2);
const src=require('node:path').resolve('application','background.js');assert(['PRIMARY','IDENTICAL'].includes(lane));
const code=fs.readFileSync(src,'utf8'),sha=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
assert.equal(sha(code),'961715113DEC160AA6E34F3219A65EDF430E8C9E858321ED6695D39E4928BFE6');
const a=code.indexOf('async function reconcileOrSubmit('),b=code.indexOf('async function observeResponse(',a);
assert(a>0&&b>a);
const exact=code.slice(a,b);
const result=[];
const base=()=>({status:'RUNNING',phase:'SUBMITTING',runEpoch:'r',
 currentMessage:'P',queue:['P'],tabId:33,targetUrl:'https://chatgpt.com/c/a',
 userCountBefore:0,userTurnKeysBefore:[],submissionClickLatchedAt:null});
const make=(overrides={},state=null)=>{
 const trace={prepare:0,verify:0,review:0,recovery:0,commitPre:0,commitIntent:0,
  pageClick:0,ack:0,inspections:0,waits:0,sendInstructions:0};
 const c=vm.createContext({
  controllerGeneration:5,isRunning:true,productionHealthCheckpoint:undefined,
  yieldAtUpdateBoundary:async()=>false,normalizeText:x=>String(x||'').trim(),
  hasUnconfirmedLatchedOccurrence:s=>s.acknowledgementReviewHold===true,
  recoverVanishedInFlightNamedChat:async()=>false,
  recoverVanishedInFlightNewChat:async()=>false,
  resolveTargetTab:async()=>({id:33}),
  inspectConversation:async()=>{trace.inspections++;return {
   href:'https://chatgpt.com/c/a',userCount:0,userTurnKeys:[],
   userTurnOrdinals:[],userTexts:[],busy:false,composerText:'',
   errorText:null,conversationLengthLimit:false};},
  findSubmissionEvidence:()=>null,normalizeChatTargetUrl:x=>x,
  reconcileObservedChatTarget:()=>true,expiredUnattributedIntent:()=>false,
  productionAcceptedStageMayBelongToCurrentSubmission:()=>false,
  clickOrConfirmSubmission:async(s,opts)=>{
    if(opts.prepareOnly){trace.prepare++;return {prepared:false,clicked:false,submitted:false,reason:'Editor preparation was not verified'};}
    trace.verify++;trace.sendInstructions++;return {submitted:false,clicked:null,uncertain:true};
  },
  commitPreSendObservation:async()=>{trace.commitPre++;return true},
  commitPreparedSubmissionIntent:async(s)=>{trace.commitIntent++;s.submissionClickLatchedAt=1234;return true},
  commitSubmissionAcknowledgment:async()=>{trace.ack++;return true},
  commitPageClickObservation:async()=>{trace.pageClick++;return true},
  requireManualReview:async(s,reason,kind)=>{trace.review++;s.status='ATTENTION_REQUIRED';s.lastAttemptOutcome={kind};return true},
  enterRecovery:async(s,reason)=>{trace.recovery++;return false},
  sleep:async()=>{trace.waits++;c.isRunning=false},
  notifyPopup:()=>{},
  ...overrides
 });
 vm.runInContext(exact,c);
 return {c,trace,state:state||base()};
};
async function check(name,run){const x=await run();assert.equal(typeof x,'object');result.push(name)}
(async()=>{
await check('preparation fails before any Send and enters pre-click recovery',async()=>{
 const v=make();await v.c.reconcileOrSubmit(v.state);
 assert.equal(v.trace.prepare,1);assert.equal(v.trace.verify,0);
 assert.equal(v.trace.review,0);assert.equal(v.trace.recovery,1);
 assert.equal(v.trace.sendInstructions,0);assert.equal(v.trace.commitPre,1);
 assert.equal(v.state.submissionClickLatchedAt,null);return v.trace;
});
await check('unknown pre-click preparation outcome is not fabricated as possible Send',async()=>{
 const v=make({clickOrConfirmSubmission:async()=>{v.trace.prepare++;return {submitted:false,clicked:null,uncertain:true,reason:'unreturned PREPARE'}}});
 await v.c.reconcileOrSubmit(v.state);assert.equal(v.trace.prepare,1);
 assert.equal(v.trace.verify,0);assert.equal(v.trace.review,0);assert.equal(v.trace.recovery,1);
 assert.equal(v.state.submissionClickLatchedAt,null);return v.trace;
});
await check('valid preparation then unknown verified-only result invokes no replay review',async()=>{
 const v=make({clickOrConfirmSubmission:async(s,o)=>{
  if(o.prepareOnly){v.trace.prepare++;return {prepared:true,clicked:false,submitted:false,preSendStage:'COMPOSER_VERIFIED'};}
  v.trace.verify++;v.trace.sendInstructions++;return {submitted:false,clicked:null,uncertain:true,reason:'lost callback'};
 }});
 await v.c.reconcileOrSubmit(v.state);
 assert.equal(v.trace.prepare,1);assert.equal(v.trace.verify,1);
 assert.equal(v.trace.commitIntent,1);assert.equal(v.trace.review,1);
 assert.equal(v.trace.recovery,0);assert.equal(v.state.submissionClickLatchedAt,1234);
 assert.equal(v.state.lastAttemptOutcome.kind,'UNKNOWN_INJECTION_RESULT');
 assert.equal(v.trace.sendInstructions,1);return v.trace;
});
await check('unknown post-intent result without clicked field enters manual no-replay',async()=>{
 const v=make({clickOrConfirmSubmission:async(s,o)=>{
  if(o.prepareOnly){v.trace.prepare++;return {prepared:true,clicked:false};}
  v.trace.verify++;v.trace.sendInstructions++;return {submitted:false,reason:'callback missing'};
 }});
 await v.c.reconcileOrSubmit(v.state);
 assert.equal(v.trace.review,1);assert.equal(v.trace.verify,1);
 assert.equal(v.state.submissionClickLatchedAt,1234);
 assert.equal(v.trace.sendInstructions,1);return v.trace;
});
await check('after a physical click, verified receipt never triggers immediate second verified click',async()=>{
 const v=make({clickOrConfirmSubmission:async(s,o)=>{
  if(o.prepareOnly){v.trace.prepare++;return {prepared:true,clicked:false};}
  v.trace.verify++;v.trace.sendInstructions++;return {submitted:false,clicked:true,busyAfterClick:true};
 }});
 await v.c.reconcileOrSubmit(v.state);
 assert.equal(v.trace.pageClick,1);assert.equal(v.trace.verify,1);
 assert.equal(v.trace.waits,1);assert.equal(v.trace.sendInstructions,1);
 assert.equal(v.state.submissionClickLatchedAt,1234);return v.trace;
});
await check('signed-out or manual stop is not a Send authority',async()=>{
 const v=make({isRunning:false});await v.c.reconcileOrSubmit(v.state);
 assert.equal(v.trace.prepare,0);assert.equal(v.trace.verify,0);return v.trace;
});
await check('stopped state never starts another Send',async()=>{
 const s=base();s.status='STOPPED';
 const v=make({},s);await v.c.reconcileOrSubmit(v.state);
 assert.equal(v.trace.prepare,0);assert.equal(v.trace.verify,0);return v.trace;
});
await check('stale owner generation never invokes Send entrypoint',async()=>{
 const v=make();await v.c.reconcileOrSubmit(v.state,4);
 assert.equal(v.trace.prepare,0);assert.equal(v.trace.verify,0);return v.trace;
});
await check('owner equal generation can enter preflight without Send',async()=>{
 const v=make();await v.c.reconcileOrSubmit(v.state,5);
 assert.equal(v.trace.prepare,1);assert.equal(v.trace.verify,0);return v.trace;
});
await check('post-Send result submitted only after a prepared intent',async()=>{
 const v=make({clickOrConfirmSubmission:async(s,o)=>{
  if(o.prepareOnly){v.trace.prepare++;return {prepared:true,clicked:false};}
  v.trace.verify++;v.trace.sendInstructions++;return {submitted:true,userCount:1,userTurnKey:'P1'};
 }});
 await v.c.reconcileOrSubmit(v.state);
 assert.equal(v.trace.commitIntent,1);assert.equal(v.trace.ack,1);assert.equal(v.trace.verify,1);return v.trace;
});
await check('ambiguous preparation result missing prepared never enters verified stage',async()=>{
 const v=make({clickOrConfirmSubmission:async(s,o)=>{v.trace.prepare++;return {prepared:false,clicked:null,uncertain:true};}});
 await v.c.reconcileOrSubmit(v.state);
 assert.equal(v.trace.prepare,1);assert.equal(v.trace.verify,0);assert.equal(v.trace.sendInstructions,0);return v.trace;
});
await check('preparation throws and no physical click follows',async()=>{
 const v=make({clickOrConfirmSubmission:async()=>{v.trace.prepare++;throw Error('preparation injection error')}});
 await v.c.reconcileOrSubmit(v.state);
 assert.equal(v.trace.prepare,1);assert.equal(v.trace.verify,0);assert.equal(v.trace.sendInstructions,0);return v.trace;
});
assert.equal(result.length,12);
console.log(JSON.stringify({lane,sourceSHA256:sha(code),
 exactReconcileFunctionSHA256:sha(exact),casesPassed:result.length,
 tests:result,simulationOnly:true,notProofOfLiveChrome:true,
 physicalSends:0,productionWrites:0,releaseAuthority:false}));
})().catch(e=>{console.error(e&&e.stack||e);process.exitCode=1});
