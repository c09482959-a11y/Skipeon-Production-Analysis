'use strict';
/* Independent QA1759 source-exact anti-replay latch mutation qualification.
 * Mutants exist ONLY as isolated VM strings. Production and frozen G16 remain unchanged.
 */
const fs=require('node:fs');
const vm=require('node:vm');
const crypto=require('node:crypto');
const path=require('node:path');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..','..');
const sourcePath=path.join(root,'application','background.js');
const source=fs.readFileSync(sourcePath,'utf8');
const digest=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
const SOURCE_SHA='F31E9A6DF665C571F354477CC93E8FF92C11444E1B58D45E9E15E7160B5FC758';
assert.equal(digest(fs.readFileSync(sourcePath)),SOURCE_SHA);
const before='function hasUnconfirmedLatchedOccurrence(s) {';
const after='function expiredUnattributedIntent(s, now=Date.now()) {';
const i=source.indexOf(before), j=source.indexOf(after,i+before.length);
assert.ok(i>=0 && j>i && source.indexOf(before,i+1)<0);
const original=source.slice(i,j);
const candidates=[
 ['NULL_STATE',null,false],
 ['EMPTY_STATE',{},false],
 ['CLICK_LATCH',{submissionClickLatchedAt:1000},true],
 ['COMMITTED_CLICK',{submittedUserTurnCommitted:true,submissionClickLatchedAt:1000},false],
 ['KEYED_CLICK',{submittedUserTurnKey:'unique-user-turn',submissionClickLatchedAt:1000},false],
 ['REVIEW_HOLD',{requiresReview:true},true],
 ['REVIEW_OFF',{requiresReview:false},false],
 ['PENDING_INTENT',{lastAttemptOutcome:{kind:'SUBMISSION_INTENT_PENDING'}},true],
 ['UNCERTAIN_EXCEPTION',{lastAttemptOutcome:{kind:'UNCERTAIN_CLICK_ERROR'}},true],
 ['UNKNOWN_SUBMITTING',{phase:'SUBMITTING',lastAttemptOutcome:{kind:'UNKNOWN_INJECTION_RESULT'}},true],
 ['UNKNOWN_STOPPED',{phase:'STOPPED',lastAttemptOutcome:{kind:'UNKNOWN_INJECTION_RESULT'}},true],
 ['UNKNOWN_REVIEW',{phase:'REVIEW_REQUIRED',lastAttemptOutcome:{kind:'UNKNOWN_INJECTION_RESULT'}},true],
 ['UNKNOWN_WAITING',{phase:'WAITING',lastAttemptOutcome:{kind:'UNKNOWN_INJECTION_RESULT'}},true],
 ['UNKNOWN_READY',{phase:'READY',lastAttemptOutcome:{kind:'UNKNOWN_INJECTION_RESULT'}},false],
 ['STOPPED_SUBMITTING',{phase:'SUBMITTING',lastAttemptOutcome:{kind:'STOPPED_IN_FLIGHT'}},true],
 ['STOPPED_STOPPED',{phase:'STOPPED',lastAttemptOutcome:{kind:'STOPPED_IN_FLIGHT'}},true],
 ['STOPPED_REVIEW',{phase:'REVIEW_REQUIRED',lastAttemptOutcome:{kind:'STOPPED_IN_FLIGHT'}},true],
 ['STOPPED_WAITING',{phase:'WAITING',lastAttemptOutcome:{kind:'STOPPED_IN_FLIGHT'}},true],
 ['STOPPED_READY',{phase:'READY',lastAttemptOutcome:{kind:'STOPPED_IN_FLIGHT'}},false],
 ['CLEAN_COMPLETE',{phase:'WAITING',lastAttemptOutcome:{kind:'COMPLETED'}},false],
 ['ZERO_TIMESTAMP',{submissionClickLatchedAt:0},true],
 ['INVALID_TIMESTAMP',{submissionClickLatchedAt:'unknown'},true],
 ['NULL_TIMESTAMP',{submissionClickLatchedAt:null},false],
 ['KEYED_PENDING',{submittedUserTurnKey:'key',lastAttemptOutcome:{kind:'SUBMISSION_INTENT_PENDING'}},false],
 ['COMMITTED_PENDING',{submittedUserTurnCommitted:true,lastAttemptOutcome:{kind:'SUBMISSION_INTENT_PENDING'}},false],
 ['NO_KEY_BLANK',{submittedUserTurnKey:'',submissionClickLatchedAt:1000},true],
 ['UNKNOWN_NO_OUTCOME',{phase:'SUBMITTING'},false],
 ['UNCERTAIN_READY',{phase:'READY',lastAttemptOutcome:{kind:'UNCERTAIN_CLICK_ERROR'}},true]
];
const mutants=[
 ['FAIL_OPEN_NULL','s && s.submittedUserTurnCommitted!==true','true && s.submittedUserTurnCommitted!==true'],
 ['ACCEPT_COMMITTED','s.submittedUserTurnCommitted!==true','s.submittedUserTurnCommitted===true'],
 ['ACCEPT_KEYED','!s.submittedUserTurnKey','Boolean(s.submittedUserTurnKey)'],
 ['SKIP_REVIEW_HOLD','s.requiresReview===true','s.requiresReview===false'],
 ['INVERT_CLICK_LATCH','s.submissionClickLatchedAt!=null','s.submissionClickLatchedAt==null'],
 ['IGNORE_PENDING_INTENT',"'SUBMISSION_INTENT_PENDING','UNCERTAIN_CLICK_ERROR'","'NOT_PENDING','UNCERTAIN_CLICK_ERROR'"],
 ['IGNORE_UNCERTAIN_EXCEPTION',"'SUBMISSION_INTENT_PENDING','UNCERTAIN_CLICK_ERROR'","'SUBMISSION_INTENT_PENDING','NOT_UNCERTAIN'"],
 ['IGNORE_SUBMITTING',"'SUBMITTING','STOPPED','REVIEW_REQUIRED','WAITING'","'INVALID','STOPPED','REVIEW_REQUIRED','WAITING'"],
 ['IGNORE_STOPPED_PHASE',"'SUBMITTING','STOPPED','REVIEW_REQUIRED','WAITING'","'SUBMITTING','INVALID','REVIEW_REQUIRED','WAITING'"],
 ['IGNORE_WAITING_PHASE',"'SUBMITTING','STOPPED','REVIEW_REQUIRED','WAITING'","'SUBMITTING','STOPPED','REVIEW_REQUIRED','INVALID'"],
 ['IGNORE_UNKNOWN_INJECTION',"'UNKNOWN_INJECTION_RESULT','STOPPED_IN_FLIGHT'","'INVALID_UNKNOWN','STOPPED_IN_FLIGHT'"],
 ['IGNORE_STOPPED_IN_FLIGHT',"'UNKNOWN_INJECTION_RESULT','STOPPED_IN_FLIGHT'","'UNKNOWN_INJECTION_RESULT','INVALID_STOPPED'"],
 ['REQUIRE_PHASE_ALWAYS',"['SUBMISSION_INTENT_PENDING','UNCERTAIN_CLICK_ERROR']","['NOT_PENDING','NOT_UNCERTAIN']"],
 ['ACK_ALWAYS_REJECTS',"return Boolean(s &&","return Boolean(false && s &&"]
];
const run=(fragment,s)=> {
 const ctx=vm.createContext({});
 try {
   vm.runInContext(fragment,ctx,{timeout:1000});
   return Boolean(ctx.hasUnconfirmedLatchedOccurrence(s));
 } catch(error) {
   return 'THREW_'+(error && error.name || 'UNKNOWN');
 }
};
const lanes={};
for(const lane of ['PRIMARY','IDENTICAL']){
 const laneCases=candidates.map(([id,state,expected])=>{
   const result=run(original,state);
   assert.equal(result,expected,lane+'/'+id+': authentic source fails specified anti-replay oracle');
   return {id,expected,result};
 });
 const killed=[];
 for(const [id,oldText,newText] of mutants){
   assert.equal(original.split(oldText).length-1,1,id+': replacement must be unique');
   const mutant=original.replace(oldText,newText);
   assert.notEqual(digest(mutant),digest(original));
   const counterexamples=candidates.filter(([,state,expected])=>run(mutant,state)!==expected).map(x=>x[0]);
   assert.ok(counterexamples.length>0,lane+': surviving critical anti-replay mutation '+id);
   killed.push({id,mutantSHA256:digest(mutant),killed:true,counterexamples});
 }
 lanes[lane]={sourceSHA256:SOURCE_SHA,sourceGuardFragmentSHA256:digest(original),
    oraclePassed:laneCases.length,mutantsKilled:killed.length,
    firstOrderCriticalMutants:killed,caseNames:laneCases.map(x=>x.id),
    authorizedPhysicalSends:0,productionSourceModified:false};
}
assert.equal(lanes.PRIMARY.mutantsKilled,14);
assert.deepEqual(lanes.PRIMARY.firstOrderCriticalMutants,lanes.IDENTICAL.firstOrderCriticalMutants);
const report={
 schema:'QA1759_SOURCE_EXACT_ANTI_REPLAY_CRITICAL_MUTATION_QUALIFICATION_V1',
 sourceSHA256:SOURCE_SHA,sourceGuardFragmentSHA256:digest(original),
 fixedScenariosPerLane:candidates.length,criticalMutantsPerLane:mutants.length,
 pairedFixedOraclePasses:2*candidates.length,
 pairedCriticalMutantsKilled:2*mutants.length,undetectedCriticalMutants:0,
 mutantSource:'ISOLATED_VM_COPY_NOT_APPLICATION_FILES',
 frozenOriginalAndAdaptedG16Unchanged:true,
 noTestSuppressions:true,noReleaseCredit:true,authenticatedSends:0,
 lanes,release:'BLOCKED_NONRELEASE_G16_UNWAIVED'
};
const output=path.join(__dirname,'QA1759_SOURCE_EXACT_ANTI_REPLAY_MUTATION_QUALIFICATION.json');
assert.ok(!fs.existsSync(output),'MUTATION_REPORT_ALREADY_EXISTS');
fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
console.log('MUTATION_REPORT_SHA256='+digest(fs.readFileSync(output)));
console.log('SOURCE_BOUND_ANTI_REPLAY_MUTANTS_KILLED='+report.pairedCriticalMutantsKilled+'/'+2*mutants.length);
console.log('SOURCE_BOUND_ORACLES_PASSED='+report.pairedFixedOraclePasses+'/'+2*candidates.length);
