'use strict';
const fs=require('node:fs'),crypto=require('node:crypto'),vm=require('node:vm'),assert=require('node:assert/strict');
const srcPath=process.argv[2],outPath=process.argv[3];
const file=fs.readFileSync(srcPath);
const sha=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
const expectedHash='0826380CC38FAF2BC7FBCCC3DF9AEEECB34E00C8D5259373E6D8ED8A2D35B391';
assert.equal(sha(file),expectedHash);
const src=file.toString('utf8').replace(/\r\n/g,'\n');
function exactBetween(from,to){const a=src.indexOf(from);assert(a>=0,from);const b=src.indexOf(to,a+from.length);assert(b>a,to);return src.slice(a,b);}
const unconfirmed=exactBetween('function hasUnconfirmedLatchedOccurrence(s) {','function expiredUnattributedIntent(');
const accepted=exactBetween('function hasAcceptedUnsettledOccurrence(s) {','async function retainExpiredIntentForReview(');
const ensure=src.indexOf('function ensureExecution() {');
assert(ensure>0);
const b=src.indexOf('if (\n                        current[AUTOMATION_STOP_KEY] === true ||',ensure);
const end=src.indexOf(') return null;',b)+') return null;'.length;
assert(b>ensure&&end>b);
const condition=src.slice(b,end);
assert(condition.includes('saved.requiresReview===true'));
assert(condition.includes('hasUnconfirmedLatchedOccurrence(saved)'));
assert(condition.includes('hasAcceptedUnsettledOccurrence(saved)'));
assert(condition.includes('current[AUTOMATION_STOP_KEY] === true'));
const program="const AUTOMATION_STOP_KEY='automationUserStop';\n"+unconfirmed+'\n'+accepted+'\nfunction checkAdmission(current,saved){\n'+condition.replace('return null;','return true;')+'\nreturn false;\n}\n';
function load(text){
 const ctx=vm.createContext({Array,Boolean,Number,Set,Date});
 vm.runInContext(text,ctx,{timeout:1000});
 return (c,s)=>ctx.checkAdmission(c,s);
}
const predicate=load(program);
// Independent policy oracle; intentionally not computed from the production predicate.
function oracle(control,saved){
 if(control.automationUserStop===true)return true;
 if(!saved||saved.status!=='ATTENTION_REQUIRED')return true;
 if(!Array.isArray(saved.queue)||saved.queue.length===0)return true;
 if(saved.requiresReview===true||saved.acknowledgementReviewHold===true)return true;
 const committed=saved.submittedUserTurnCommitted===true;
 const keyed=Boolean(saved.submittedUserTurnKey);
 if(committed||keyed)return true;
 const kind=saved.lastAttemptOutcome?.kind;
 if(saved.submissionClickLatchedAt!==null&&saved.submissionClickLatchedAt!==undefined)return true;
 if(kind==='SUBMISSION_INTENT_PENDING'||kind==='UNCERTAIN_CLICK_ERROR')return true;
 if(['SUBMITTING','STOPPED','REVIEW_REQUIRED','WAITING'].includes(saved.phase)&&
 ['UNKNOWN_INJECTION_RESULT','STOPPED_IN_FLIGHT'].includes(kind))return true;
 if(['RUNNING','STOPPED','ATTENTION_REQUIRED'].includes(saved.status)&&(committed||keyed))return true;
 return false;
}
const base=()=>({status:'ATTENTION_REQUIRED',phase:'READY',runEpoch:'existing-run',startedAt:321,
currentMessage:'same pending prompt',queue:Array.from({length:36},(_,i)=>'prompt '+i),
submissionClickLatchedAt:null,requiresReview:false,acknowledgementReviewHold:false,
submittedUserTurnCommitted:false,submittedUserTurnKey:null,lastAttemptOutcome:null});
const fixture69=base();Object.assign(fixture69,{phase:'REVIEW_REQUIRED',submissionClickLatchedAt:44,requiresReview:true});
const cases=[
 ['FROZEN_CASE69_BOTH_BLOCKERS',{automationUserStop:false},fixture69,true],
 ['REVIEW_FLAG_ONLY',{automationUserStop:false},{...base(),requiresReview:true},true],
 ['LATCH_ONLY',{automationUserStop:false},{...base(),submissionClickLatchedAt:44},true],
 ['REVIEW_AND_LATCH_CLEARED',{automationUserStop:false},base(),false],
 ['MANUAL_STOP',{automationUserStop:true},base(),true],
 ['ACK_HOLD',{automationUserStop:false},{...base(),acknowledgementReviewHold:true},true],
 ['SUBMITTED_COMMITTED',{automationUserStop:false},{...base(),submittedUserTurnCommitted:true},true],
 ['SUBMITTED_KEY',{automationUserStop:false},{...base(),submittedUserTurnKey:'durable-key'},true],
 ['EMPTY_QUEUE',{automationUserStop:false},{...base(),queue:[]},true],
 ['MALFORMED_QUEUE',{automationUserStop:false},{...base(),queue:'not-an-array'},true],
 ['INVALID_STATUS',{automationUserStop:false},{...base(),status:'RUNNING'},true],
 ['INTENT_PENDING',{automationUserStop:false},{...base(),lastAttemptOutcome:{kind:'SUBMISSION_INTENT_PENDING'}},true],
 ['UNKNOWN_INFLIGHT',{automationUserStop:false},{...base(),phase:'SUBMITTING',lastAttemptOutcome:{kind:'UNKNOWN_INJECTION_RESULT'}},true],
 ['UNKNOWN_READY',{automationUserStop:false},{...base(),phase:'READY',lastAttemptOutcome:{kind:'UNKNOWN_INJECTION_RESULT'}},false],
 ['PRIOR_STOPPED',{automationUserStop:false},{...base(),phase:'STOPPED',lastAttemptOutcome:{kind:'STOPPED_IN_FLIGHT'}},true]
];
const handCount=cases.length;
let seed=0x18690011;
function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;}
function pick(a){return a[Math.floor(random()*a.length)];}
for(let i=0;i<12000;i++){
 const s=base();
 s.phase=pick(['READY','SUBMITTING','WAITING','STOPPED','REVIEW_REQUIRED']);
 s.status=pick(['ATTENTION_REQUIRED','RUNNING','STOPPED']);
 s.requiresReview=pick([false,true,undefined]);
 s.acknowledgementReviewHold=pick([false,true,undefined]);
 s.submissionClickLatchedAt=pick([null,undefined,0,44,Date.now()-12000]);
 s.submittedUserTurnCommitted=pick([false,true,undefined]);
 s.submittedUserTurnKey=pick([null,'','known-key',undefined]);
 s.lastAttemptOutcome=pick([null,undefined,{kind:'SUBMISSION_INTENT_PENDING'},{kind:'UNCERTAIN_CLICK_ERROR'},{kind:'UNKNOWN_INJECTION_RESULT'},{kind:'STOPPED_IN_FLIGHT'},{kind:'OTHER'}]);
 s.queue=pick([[],['one'],Array.from({length:36},(_,j)=>'prompt '+j),'bad-queue',null]);
 const c={automationUserStop:pick([false,true,undefined])};
 cases.push(['SEEDED_'+i,c,s,null]);
}
const mismatches=[];
for(const [name,c,s,expected] of cases){
 const good=oracle(c,s),actual=predicate(c,s);
 if(expected!==null&&good!==expected)mismatches.push({name,kind:'oracle_fixture',expected,good});
 if(actual!==good)mismatches.push({name,actual,expected:good});
}
assert.equal(mismatches.length,0,JSON.stringify(mismatches.slice(0,9)));
assert.equal(predicate({automationUserStop:false},fixture69),true);
assert.equal(predicate({automationUserStop:false},base()),false);
const mutants=[
 ['DROP_STOP_CHECK','current[AUTOMATION_STOP_KEY] === true','false','MANUAL_STOP'],
 ['DROP_STATUS_CHECK',"saved.status !== 'ATTENTION_REQUIRED'","false",'INVALID_STATUS'],
 ['DROP_ARRAY_CHECK','!Array.isArray(saved.queue)','false','MALFORMED_QUEUE'],
 ['DROP_QUEUE_LENGTH_CHECK','!saved.queue.length','false','EMPTY_QUEUE'],
 ['DROP_REVIEW_FLAG_AND_UNCONFIRMED_DUPLICATE','saved.requiresReview===true','false','REVIEW_FLAG_ONLY'],
 ['DROP_ACK_HOLD','saved.acknowledgementReviewHold===true','false','ACK_HOLD'],
 ['DROP_LATCH_CHECK','hasUnconfirmedLatchedOccurrence(saved)','false','LATCH_ONLY'],
 ['DROP_ACCEPTED_CHECK','hasAcceptedUnsettledOccurrence(saved)','false','SUBMITTED_COMMITTED']
];
const killed=[],survivors=[],invalid=[];
for(const [id,from,to,witness] of mutants){
 const count=condition.split(from).length-1;
 if(count!==1){invalid.push({id,count});continue;}
 let alt;
 try{
 const modified=program.replace(condition.replace('return null;','return true;'),condition.replace(from,to).replace('return null;','return true;'));
 // The explicit review predicate is independently repeated in the uncertain-Send helper.
 // Model a two-site fault to test losing both redundant protections together.
 if(id==='DROP_REVIEW_FLAG_AND_UNCONFIRMED_DUPLICATE'){
 assert.equal(modified.split('s.requiresReview===true').length-1,1);
 alt=load(modified.replace('s.requiresReview===true','false'));
 }else alt=load(modified);
 }
 catch(e){invalid.push({id,error:String(e)});continue;}
 const one=cases.find(x=>x[0]===witness);assert(one);
 const value=alt(one[1],one[2]),expected=oracle(one[1],one[2]);
 (value!==expected?killed:survivors).push({id,witness,actual:value,expected});
}
const report={schema:'qa1869-source-exact-paused-queue-restart-admission-finite-property-v1',
sourceSHA256:sha(file),guardSHA256:sha(condition),unconfirmedPredicateSHA256:sha(unconfirmed),
acceptedPredicateSHA256:sha(accepted),frozenCase69ExpectedAutomaticRestart:true,
frozenCase69AdmissionRejected:true,independentPolicyOracle:'Stop,review,latch,ack-hold,committed,queue/status',
reviewFalseStillLatchedRejected:true,latchNullStillReviewRejected:true,
bothClearedAdmissibleAtThisPredicateOnly:true,
seed:'0x18690011',handCases:handCount,generatedCases:12000,
totalCases:cases.length,passed:cases.length-mismatches.length,
selectedMutants:mutants.length,detectedMutants:killed.length,
killed,unresolved:survivors,invalid,
fullEnsureExecutionOrCompleteBrowserRestartProven:false,
canonicalStateChanged:false,sourceEdited:false,frozenSuiteEdited:false,
userPromptSent:false,frozenWaivers:0,release:'BLOCKED_NONRELEASE'};
fs.writeFileSync(outPath,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({cases:report.totalCases,passed:report.passed,mutants:report.detectedMutants,
selected:report.selectedMutants,survivors,invalid,sourceSHA256:report.sourceSHA256}));
if(mismatches.length||survivors.length||invalid.length)process.exitCode=11;
