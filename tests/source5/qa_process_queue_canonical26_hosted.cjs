'use strict';
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const [lane]=process.argv.slice(2);
const freshPath=require('node:path').resolve('application','background.js');
assert(['PRIMARY','IDENTICAL'].includes(lane));
const sha=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
const fresh=fs.readFileSync(freshPath,'utf8');
const oldBlock="    const captureQueueRecoveryOwner = () => {\n        const epoch=state.runEpoch,phase=state.phase;\n        const tab=state.tabId,url=state.targetUrl;\n        const queue=state.queue,queueValue=JSON.stringify(queue);\n        const source=state.sourceSequence,sourceValue=JSON.stringify(source);\n        const repeat=state.repeatSequence,repeatValue=JSON.stringify(repeat);\n        const current=state.currentMessage;\n        const attempt=state.sendAttempt,attemptValue=JSON.stringify(attempt);\n        const click=state.submissionClickLatchedAt;\n        const outcome=state.lastAttemptOutcome,outcomeValue=JSON.stringify(outcome);\n        const unresolved=state.unresolvedSubmissions,\n            unresolvedValue=JSON.stringify(unresolved);\n        const rollover=state.conversationRollover,\n            rolloverValue=JSON.stringify(rollover);\n        const hold=state.safetyHold,holdValue=JSON.stringify(hold);\n        const stopRevision=typeof stopRequestRevision==='number'\n            ? stopRequestRevision:null;\n        const generation=typeof controllerGeneration==='number'\n            ? controllerGeneration:null;\n        return (requireRunning=true)=>Boolean(state.status==='RUNNING' &&\n            (!requireRunning || isRunning) &&\n            (stopRevision===null || stopRequestRevision===stopRevision) &&\n            (generation===null || controllerGeneration===generation) &&\n            (ownedGeneration===null || ownedGeneration===controllerGeneration) &&\n            state.runEpoch===epoch && state.phase===phase &&\n            state.tabId===tab && state.targetUrl===url &&\n            state.queue===queue && JSON.stringify(state.queue)===queueValue &&\n            state.sourceSequence===source &&\n                JSON.stringify(state.sourceSequence)===sourceValue &&\n            state.repeatSequence===repeat &&\n                JSON.stringify(state.repeatSequence)===repeatValue &&\n            state.currentMessage===current && state.sendAttempt===attempt &&\n                JSON.stringify(state.sendAttempt)===attemptValue &&\n            state.submissionClickLatchedAt===click &&\n            state.lastAttemptOutcome===outcome &&\n                JSON.stringify(state.lastAttemptOutcome)===outcomeValue &&\n            state.unresolvedSubmissions===unresolved &&\n                JSON.stringify(state.unresolvedSubmissions)===unresolvedValue &&\n            state.conversationRollover===rollover &&\n                JSON.stringify(state.conversationRollover)===rolloverValue &&\n            state.safetyHold===hold &&\n                JSON.stringify(state.safetyHold)===holdValue);\n    };\n";
const newBlock="    const captureQueueRecoveryOwner = () => {\n        // Queue phase recovery never has independent physical Send\n        // authority. JSON serializers can suppress evidence of changed\n        // queue or archived possible Sends, so use the canonical owner\n        // fence and retain stop revision and generation admission.\n        const exactOwner = recoveryOwnerFence(state);\n        const stopRevision=typeof stopRequestRevision==='number'\n            ? stopRequestRevision:null;\n        const generation=typeof controllerGeneration==='number'\n            ? controllerGeneration:null;\n        return (requireRunning=true)=>Boolean(\n            exactOwner() &&\n            (!requireRunning || isRunning) &&\n            (stopRevision===null || stopRequestRevision===stopRevision) &&\n            (generation===null || controllerGeneration===generation) &&\n            (ownedGeneration===null || ownedGeneration===controllerGeneration));\n    };\n";
const marker='    const captureQueueRecoveryOwner = () => {';
const functionStart=fresh.indexOf('async function processQueue(');
const a=fresh.indexOf(marker,functionStart);
const b=fresh.indexOf("    while (state.status === 'RUNNING'",a);
assert(a>=0&&b>a);
assert.equal(fresh.slice(a,b),newBlock,'EXACT_SOURCE_BLOCK_MISMATCH');
const previous=fresh.slice(0,a)+oldBlock+fresh.slice(b);
// Pin the historical unsafe processQueue recovery BLOCK, not an obsolete
// entire source SHA following independent later security fixes.
assert.equal(sha(oldBlock),
 '90D5CE0E6FCAF2213FB852858FE1AE48D1EB596DE7FA4A23A87EBAE25C80DB13',
 'EXACT_UNSAFE_RECOVERY_BLOCK_SHA');
assert.equal(previous.slice(0,a),fresh.slice(0,a));
assert.equal(previous.slice(a+oldBlock.length),fresh.slice(b));
assert.equal(sha(fresh),'A6FE8859E262B3924140DF96FCDF23D5AFA1248FB6A3F42E9C511908C914C994');
assert.equal(sha(previous.slice(a,a+oldBlock.length)),
 '90D5CE0E6FCAF2213FB852858FE1AE48D1EB596DE7FA4A23A87EBAE25C80DB13');
function wrap(src) {
 const a=src.indexOf('function sameCanonicalPromptArray('),b=src.indexOf('async function commitPreparedSubmissionIntent(',a);
 const f=src.indexOf('    const captureQueueRecoveryOwner = () => {',src.indexOf('async function processQueue('));
 const e=src.indexOf("    while (state.status === 'RUNNING'",f);
 assert(a>=0&&b>a&&f>=0&&e>f);
 const c=vm.createContext({isRunning:true,controllerGeneration:7,stopRequestRevision:0});
 vm.runInContext(src.slice(a,b),c);
 vm.runInContext('function createRecoveryOwner(state,ownedGeneration){'+src.slice(f,e)+'return captureQueueRecoveryOwner();}',c);
 return c;
}
const newCtx=wrap(fresh),oldCtx=wrap(previous);
function state(){
 return {status:'RUNNING',runEpoch:'epoch-safe',phase:'READY',tabId:33,
 targetUrl:'https://chatgpt.com/c/one',
 queue:['unsent','next'],sourceSequence:['unsent','next'],
 repeatSequence:['unsent','next'],repeatContinuously:false,cyclesCompleted:0,
 currentMessage:null,sendAttempt:0,submissionClickLatchedAt:null,
 lastAttemptOutcome:{kind:'PRE_SEND'},unresolvedSubmissions:[{message:'possibly sent',replayAllowed:false}],
 conversationRollover:{kind:'ROLL_PENDING'},safetyHold:{kind:'HOLD'},
 acknowledgementReviewHold:false,requiresReview:false};
}
const results=[];
function check(label,fn){fn();results.push(label);}
check('ordinary plain recovery ownership retains authority',()=>{
 const s=state(),f=newCtx.createRecoveryOwner(s,7);assert.equal(f(),true);
 assert.equal(f(false),true);
});
for (const field of ['queue','sourceSequence','repeatSequence','lastAttemptOutcome','unresolvedSubmissions','conversationRollover','safetyHold'])
 check('serializer spoof blocks '+field,()=>{
  const s=state();
  s[field].toJSON=()=>({kind:'FORGED_UNCHANGED'});
  const old=oldCtx.createRecoveryOwner(s,7);
  const fixed=newCtx.createRecoveryOwner(s,7);
  assert.equal(old(),true,'reproduce prior false authority');
  if(['queue','sourceSequence','repeatSequence'].includes(field))
   assert.equal(fixed(),true,'unchanged own queue data remains a valid owner');
  else assert.equal(fixed(),false,'object safety evidence with custom serializer rejected');
  if(Array.isArray(s[field]))s[field][0]='MUTATED';
  else s[field].kind='MUTATED';
  assert.equal(old(),true,'prior owner still admits mutation');
  assert.equal(fixed(),false,'new owner fails closed');
 });
check('plain queue tail mutation revokes owner',()=>{
 const s=state(),f=newCtx.createRecoveryOwner(s,7);s.queue[1]='forged';assert.equal(f(),false);
});
check('plain archived possible-send mutation revokes owner',()=>{
 const s=state(),f=newCtx.createRecoveryOwner(s,7);s.unresolvedSubmissions[0].message='CHANGED';assert.equal(f(),false);
});
check('plain current message changed revokes owner',()=>{
 const s=state(),f=newCtx.createRecoveryOwner(s,7);s.currentMessage='INJECTED';assert.equal(f(),false);
});
check('source sequence changes revoke owner',()=>{
 const s=state(),f=newCtx.createRecoveryOwner(s,7);s.sourceSequence[1]='different';assert.equal(f(),false);
});
check('nested safety hold mutation revokes owner',()=>{
 const s=state(),f=newCtx.createRecoveryOwner(s,7);s.safetyHold.kind='changed';assert.equal(f(),false);
});
check('changed controller generation revokes owner',()=>{
 const s=state(),f=newCtx.createRecoveryOwner(s,7);
 newCtx.controllerGeneration=8;assert.equal(f(),false);newCtx.controllerGeneration=7;
});
check('stop revision revokes owner',()=>{
 const s=state(),f=newCtx.createRecoveryOwner(s,7);
 newCtx.stopRequestRevision=1;assert.equal(f(),false);newCtx.stopRequestRevision=0;
});
check('stopped status revokes owner even relaxed predicate',()=>{
 const s=state(),f=newCtx.createRecoveryOwner(s,7);s.status='STOPPED';assert.equal(f(false),false);
});
check('running stop revokes owner even relaxed predicate',()=>{
 const s=state(),f=newCtx.createRecoveryOwner(s,7);
 newCtx.isRunning=false;assert.equal(f(false),false);newCtx.isRunning=true;
});
check('changed owned generation rejects bound worker',()=>{
 const s=state(),f=newCtx.createRecoveryOwner(s,8);assert.equal(f(),false);
});
check('changed recovery phase revokes owner',()=>{
 const s=state(),f=newCtx.createRecoveryOwner(s,7);s.phase='SUBMITTING';assert.equal(f(),false);
});
check('changed tab identity revokes owner',()=>{
 const s=state(),f=newCtx.createRecoveryOwner(s,7);s.tabId=99;assert.equal(f(),false);
});
check('changed target URL revokes owner',()=>{
 const s=state(),f=newCtx.createRecoveryOwner(s,7);s.targetUrl='https://chatgpt.com/c/other';assert.equal(f(),false);
});
check('newer queue identity revokes owner',()=>{
 const s=state(),f=newCtx.createRecoveryOwner(s,7);s.queue=['unsent','next'];assert.equal(f(),false);
});
check('archived getter fails closed without invoking getter',()=>{
 const s=state();let calls=0;
 Object.defineProperty(s.safetyHold,'kind',{get(){calls++;return 'HOLD'},configurable:true,enumerable:true});
 const f=newCtx.createRecoveryOwner(s,7);
 assert.equal(f(),false);assert.equal(calls,0);
});
check('sparse queue tail cannot admit recovery',()=>{
 const s=state();delete s.queue[1];assert.equal(newCtx.createRecoveryOwner(s,7)(),false);
});
check('unresolved possible Send custom serializer always denies recovery',()=>{
 const s=state();s.unresolvedSubmissions[0].toJSON=()=>({});
 assert.equal(newCtx.createRecoveryOwner(s,7)(),false);
});
check('untouched duplicate queued occurrence retains owner',()=>{
 const s=state();s.queue=['same','same'];
 const f=newCtx.createRecoveryOwner(s,7);assert.equal(f(),true);
});
assert.equal(results.length,26);
console.log(JSON.stringify({lane,passed:results.length,oldSpoofedOwnerKinds:7,
 newSourceSHA256:sha(fresh),oldSourceSHA256:sha(previous),
 physicalSends:0,installedWrites:0,releaseAuthority:false}));
