'use strict';
const fs=require('node:fs'),crypto=require('node:crypto'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=process.argv[2],receipt=process.argv[3],bytes=fs.readFileSync(src);
const sha=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
assert.equal(sha(bytes),'BF2C1A1719BFA15DA86A2ED9DC14996789147563FBCDABFBF63A76E007BB5727');
const txt=bytes.toString('utf8').replace(/\r\n/g,'\n');
function cut(a,b){const s=txt.indexOf(a),e=txt.indexOf(b,s+a.length);assert(s>=0&&e>s,'SOURCE_ANCHOR '+a+' / '+b);return txt.slice(s,e);}
const payload=[cut('function durableStateFingerprint(', '// Normalize developer-visible failures'),
cut('function latchedSendNegativeObservationBudgetMs(', 'function rolloverSafeReady('),
cut('function hasUnconfirmedLatchedOccurrence(', '// Rebinding a lost browser tab')].join('\n');
function create(){
 const state={status:'RUNNING',phase:'SUBMITTING',runEpoch:'epoch1',startedAt:1,
 tabId:77,targetUrl:'https://chatgpt.com/c/owned',
 queue:['Synthetic queued prompt','Synthetic successor'],
 sourceSequence:['Synthetic queued prompt','Synthetic successor'],
 repeatSequence:['Synthetic queued prompt','Synthetic successor'],
 currentMessage:'Synthetic queued prompt',userCountBefore:0,userTurnKeysBefore:[],
 sendAttempt:1,submissionClickLatchedAt:Date.now()-70000,
 lastAttemptOutcome:{kind:'SUBMISSION_INTENT_PENDING'}};
 return {state,local:{automationState:structuredClone(state),automationRunEpoch:'epoch1',
 automationUserStop:false,isRunning:true,skipeonStopPriorityIntentV1:null},
 session:{skipeonStopRecoveryFenceV1:null},owner:true,localReads:0,sessionReads:0,writes:0,
 persistFailure:null,revokeLocalAt:0,revokeSessionAt:0,throwLocalAt:0,
 throwSessionAt:0,lateQueueMutation:false,missingChrome:false};
}
async function run(program,change){
 const c=create();change(c);
 const prev=structuredClone(c.state),queue=JSON.stringify(c.state.queue);
 const context=vm.createContext({
 chrome:c.missingChrome?undefined:{storage:{
 local:{get:async()=>{c.localReads++;if(c.throwLocalAt===c.localReads)throw Error('LOCAL_READ_INJECTED');
 if(c.revokeLocalAt===c.localReads)c.local.automationUserStop=true;return structuredClone(c.local);}},
 session:{get:async()=>{c.sessionReads++;if(c.throwSessionAt===c.sessionReads)throw Error('SESSION_READ_INJECTED');
 if(c.revokeSessionAt===c.sessionReads)c.session.skipeonStopRecoveryFenceV1={stopped:true};
 return structuredClone(c.session);}}}},
 AUTOMATION_STATE_KEY:'automationState',AUTOMATION_STOP_KEY:'automationUserStop',
 AUTOMATION_EPOCH_KEY:'automationRunEpoch',
 isRunning:true,
 recoveryOwnerFence:()=>()=>c.owner,
 persistState:async next=>{c.writes++;if(c.persistFailure==='throw')throw Error('PERSIST_INJECTED');
 if(c.persistFailure==='reject')return false;
 c.local.automationState=structuredClone(next);
 if(c.lateQueueMutation)c.local.automationState.queue[1]='FOREIGN_IN_PLACE';
 return true;}
 });
 vm.runInContext(program,context,{timeout:2500});
 const latched=context.hasUnconfirmedLatchedOccurrence(c.state);
 const expired=context.expiredUnattributedIntent(c.state);
 const budget=context.latchedSendNegativeObservationBudgetMs(c.state.currentMessage);
 let accepted=null,error=null;
 try{accepted=await context.retainExpiredIntentForReview(c.state);}
 catch(e){error=e.message;}
 return {accepted,error,latched,expired,budget,writes:c.writes,
 held:c.state.acknowledgementReviewHold===true,review:c.state.requiresReview===true,
 queueUnchanged:JSON.stringify(c.state.queue)===queue,latchUnchanged:c.state.submissionClickLatchedAt===prev.submissionClickLatchedAt,
 localReads:c.localReads,sessionReads:c.sessionReads};
}
const cases=[
 ['VALID_EXACT',c=>{},'allow'],
 ['VALID_ALREADY_HELD',c=>{c.state.acknowledgementReviewHold=true;c.state.requiresReview=true;
 c.state.recoveryReason='Acknowledgement window expired; checking final progress before continuing without replay.';
 c.local.automationState=structuredClone(c.state);},'allowExisting'],
 ['BLOCK_MISSING_CHROME',c=>{c.missingChrome=true;},'deny'],
 ['BLOCK_MISSING_DURABLE',c=>{delete c.local.automationState;},'deny'],
 ['BLOCK_RUNNING_FALSE',c=>{c.local.isRunning=false;},'deny'],
 ['BLOCK_MANUAL_STOP',c=>{c.local.automationUserStop=true;},'deny'],
 ['BLOCK_PRIORITY_MISSING',c=>{delete c.local.skipeonStopPriorityIntentV1;},'deny'],
 ['BLOCK_PRIORITY_ACTIVE',c=>{c.local.skipeonStopPriorityIntentV1={stop:true};},'deny'],
 ['BLOCK_STORAGE_EPOCH',c=>{c.local.automationRunEpoch='epoch2';},'deny'],
 ['BLOCK_STATE_EPOCH',c=>{c.local.automationState.runEpoch='epoch2';},'deny'],
 ['BLOCK_TAB_REBIND',c=>{c.local.automationState.tabId=3;},'deny'],
 ['BLOCK_URL_REBIND',c=>{c.local.automationState.targetUrl='https://chatgpt.com/c/foreign';},'deny'],
 ['BLOCK_HEAD_REPLACEMENT',c=>{c.local.automationState.currentMessage='foreign';},'deny'],
 ['BLOCK_TAIL_REORDER',c=>{c.local.automationState.queue[1]='foreign';},'deny'],
 ['BLOCK_SOURCE_SEQUENCE',c=>{c.local.automationState.sourceSequence[1]='foreign';},'deny'],
 ['BLOCK_REPEAT_SEQUENCE',c=>{c.local.automationState.repeatSequence.push('foreign');},'deny'],
 ['BLOCK_SESSION_STOP',c=>{c.session.skipeonStopRecoveryFenceV1={stopped:true};},'deny'],
 ['BLOCK_SESSION_TOMBSTONE_ABSENT',c=>{delete c.session.skipeonStopRecoveryFenceV1;},'deny'],
 ['BLOCK_INACTIVE_OWNER',c=>{c.owner=false;},'deny'],
 ['BLOCK_LOCAL_READ_FAULT',c=>{c.throwLocalAt=2;},'deny'],
 ['BLOCK_SESSION_READ_FAULT',c=>{c.throwSessionAt=2;},'deny'],
 ['BLOCK_LAST_PRE_LOCAL_STOP',c=>{c.revokeLocalAt=3;},'deny'],
 ['BLOCK_LAST_PRE_SESSION_STOP',c=>{c.revokeSessionAt=3;},'deny'],
 ['BLOCK_PERSIST_FALSE',c=>{c.persistFailure='reject';},'postdeny'],
 ['BLOCK_PERSIST_THROW',c=>{c.persistFailure='throw';},'throw'],
 ['BLOCK_LAST_POST_LOCAL_STOP',c=>{c.revokeLocalAt=6;},'postdeny'],
 ['BLOCK_LAST_POST_SESSION_STOP',c=>{c.revokeSessionAt=6;},'postdeny'],
 ['BLOCK_POSTWRITE_TAIL_REPLACEMENT',c=>{c.lateQueueMutation=true;},'postdeny']
];
function matches(which,r){
 assert.equal(r.latched,true,'latch classifier');
 assert.equal(r.expired,true,'expired classifier');
 assert.equal(r.budget,60000,'observation budget');
 assert.equal(r.queueUnchanged,true,'canonical queue unchanged');
 assert.equal(r.latchUnchanged,true,'physical possible send latch unchanged');
 if(which==='allow')return r.accepted===true&&r.error===null&&r.writes===1&&r.held&&r.review;
 if(which==='allowExisting')return r.accepted===true&&r.error===null&&r.writes===0&&r.held&&r.review;
 if(which==='throw')return r.accepted===null&&r.error==='PERSIST_INJECTED'&&r.writes===1&&!r.held;
 if(which==='postdeny')return r.accepted===false&&r.error===null&&r.writes===1&&!r.held;
 return r.accepted===false&&r.error===null&&r.writes===0&&!r.held;
}
(async()=>{
 let passes=0;const failures=[],casesSummary=[];
 for(const [name,change,kind] of cases){
  const result=await run(payload,change);
  let ok=false;try{ok=matches(kind,result);}catch(e){failures.push({name,error:e.message,result});continue;}
  if(ok)passes++;else failures.push({name,expected:kind,result});
  casesSummary.push({name,ok,reads:[result.localReads,result.sessionReads],writes:result.writes});
 }
 assert.equal(failures.length,0,JSON.stringify(failures.slice(0,6)));
 const mutants=[
  ['SKIP_RUNNING','control.isRunning===true','true','BLOCK_RUNNING_FALSE'],
  ['SKIP_MANUAL_STOP','control[AUTOMATION_STOP_KEY]===false','true','BLOCK_MANUAL_STOP'],
  ['SKIP_PRIORITY','control.skipeonStopPriorityIntentV1===null','true','BLOCK_PRIORITY_ACTIVE'],
  ['SKIP_EPOCH','control[AUTOMATION_EPOCH_KEY]===expected.runEpoch','true','BLOCK_STORAGE_EPOCH'],
  ['SKIP_TAB_ID','live.tabId===expected.tabId','true','BLOCK_TAB_REBIND'],
  ['SKIP_SESSION_STOP','control.skipeonStopRecoveryFenceV1===null','true','BLOCK_SESSION_STOP']
 ];
 const killed=[],unresolved=[];
 for(const [name,from,to,witness] of mutants){
  assert.equal(payload.split(from).length-1,1,'MUTATION_SITE_NOT_UNIQUE '+name);
  const testcase=cases.find(c=>c[0]===witness);
  const result=await run(payload.replace(from,to),testcase[1]);
  let ok=false;try{ok=matches(testcase[2],result);}catch(e){ok=false;}
  const item={name,witness,mutationSHA256:sha(payload.replace(from,to))};
  (ok?unresolved:killed).push(item);
 }
 const record={schema:'skipeon-qa1812-exact-source-possible-send-hold-stop-faults-v1',
  sourceSHA256:sha(bytes),testedCases:cases.length,passed:passes,failures:[],
  selectedMutants:mutants.length,mutantsDetected:killed.length,
  killed,unresolved,modelCases:casesSummary,
  directLiveChromeUsed:false,exactSourceCoreWithMockedInMemoryGenerationFence:true,
  noPhysicalSendCapable:true,systemMutationCoverageComplete:false,formalVerificationComplete:false,
  release:'BLOCKED_NONRELEASE'};
 fs.writeFileSync(receipt,JSON.stringify(record,null,2)+'\n',{flag:'wx'});
 console.log(JSON.stringify({cases:cases.length,passed:passes,mutantsDetected:killed.length,mutantSurvivors:unresolved}));
 if(unresolved.length)process.exitCode=4;
})().catch(e=>{console.error(e.stack);process.exitCode=1;});
