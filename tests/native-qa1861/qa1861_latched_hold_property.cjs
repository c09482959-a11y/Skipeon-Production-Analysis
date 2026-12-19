'use strict';
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const filename=process.argv[2],receipt=process.argv[3],bytes=fs.readFileSync(filename);
const sha=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
assert.equal(sha(bytes),'0826380CC38FAF2BC7FBCCC3DF9AEEECB34E00C8D5259373E6D8ED8A2D35B391');
const text=bytes.toString('utf8').replace(/\r\n/g,'\n');
const beg=text.indexOf('function hasUnconfirmedLatchedOccurrence(s) {');
const end=text.indexOf('function expiredUnattributedIntent(',beg);
assert(beg>0&&end>beg);
const exact=text.slice(beg,end);
function load(code){const context=vm.createContext({});vm.runInContext(code,context,{timeout:1200});return s=>context.hasUnconfirmedLatchedOccurrence(s)}
function oracle(s){
 if(!s||s.submittedUserTurnCommitted===true||Boolean(s.submittedUserTurnKey))return false;
 if(s.requiresReview===true)return true;
 if(s.submissionClickLatchedAt!==undefined&&s.submissionClickLatchedAt!==null)return true;
 const k=s.lastAttemptOutcome?.kind;
 if(k==='SUBMISSION_INTENT_PENDING'||k==='UNCERTAIN_CLICK_ERROR')return true;
 return ['SUBMITTING','STOPPED','REVIEW_REQUIRED','WAITING'].includes(s.phase)&&
 (k==='UNKNOWN_INJECTION_RESULT'||k==='STOPPED_IN_FLIGHT');
}
const fixtures=[
 {name:'CASE36_FROZEN_INPUT',state:{status:'RUNNING',phase:'SUBMITTING',tabId:33,userCountBefore:5,currentMessage:'Queued command',userTurnKeysBefore:[],submissionClickLatchedAt:Date.now()-12000}},
 {name:'NO_LATCH',state:{status:'RUNNING',phase:'SUBMITTING',currentMessage:'Queued command'}},
 {name:'REVIEW_FLAG_ONLY',state:{status:'RUNNING',phase:'READY',requiresReview:true}},
 {name:'COMMITTED_TURN',state:{status:'RUNNING',phase:'SUBMITTING',submissionClickLatchedAt:10,submittedUserTurnCommitted:true}},
 {name:'KNOWN_TURN_KEY',state:{status:'RUNNING',phase:'SUBMITTING',submissionClickLatchedAt:10,submittedUserTurnKey:'key'}},
 {name:'PENDING_INTENT_ONLY',state:{status:'RUNNING',phase:'READY',lastAttemptOutcome:{kind:'SUBMISSION_INTENT_PENDING'}}},
 {name:'ERROR_INTENT_ONLY',state:{status:'RUNNING',phase:'READY',lastAttemptOutcome:{kind:'UNCERTAIN_CLICK_ERROR'}}},
 {name:'UNKNOWN_SUBMITTING',state:{status:'RUNNING',phase:'SUBMITTING',lastAttemptOutcome:{kind:'UNKNOWN_INJECTION_RESULT'}}},
 {name:'STOPPED_IN_FLIGHT',state:{status:'STOPPED',phase:'STOPPED',lastAttemptOutcome:{kind:'STOPPED_IN_FLIGHT'}}}
];
let seed=0x18610001;
const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
const pick=x=>x[Math.floor(rand()*x.length)];
const phases=['READY','WAITING','SUBMITTING','STOPPED','REVIEW_REQUIRED','UNKNOWN'];
const kinds=[null,'SUBMISSION_INTENT_PENDING','UNCERTAIN_CLICK_ERROR','UNKNOWN_INJECTION_RESULT','STOPPED_IN_FLIGHT','OTHER'];
for(let i=0;i<5000;i++){
 const kind=pick(kinds);
 const state={status:pick(['RUNNING','STOPPED','ATTENTION_REQUIRED']),phase:pick(phases),
 submittedUserTurnCommitted:pick([undefined,false,true]),
 submittedUserTurnKey:pick([null,undefined,'known-key','']),
 requiresReview:pick([undefined,false,true]),
 submissionClickLatchedAt:pick([null,undefined,0,Date.now()-1000]),
 lastAttemptOutcome:kind===null?null:{kind}};
 fixtures.push({name:'GENERATED_'+i,state});
}
const exactFn=load(exact);
const failures=[];
for(const f of fixtures){
 const expected=oracle(f.state),actual=exactFn(f.state);
 if(expected!==actual)failures.push({name:f.name,actual,expected});
}
assert.equal(failures.length,0,JSON.stringify(failures.slice(0,10)));
assert.equal(exactFn(fixtures[0].state),true,'CASE36_UNCERTAIN_SEND_MUST_HOLD');
const mutants=[
 ['BYPASS_LATCH','s.submissionClickLatchedAt!=null','false','CASE36_FROZEN_INPUT'],
 ['BYPASS_REVIEW_FLAG','s.requiresReview===true','false','REVIEW_FLAG_ONLY'],
 ['BYPASS_COMMITTED','s.submittedUserTurnCommitted!==true','true','COMMITTED_TURN'],
 ['BYPASS_KEY','!s.submittedUserTurnKey','true','KNOWN_TURN_KEY'],
 ['BYPASS_INTENT_KINDS',"['SUBMISSION_INTENT_PENDING','UNCERTAIN_CLICK_ERROR']","[]",'PENDING_INTENT_ONLY'],
 ['BYPASS_UNKNOWN_PHASES',"['SUBMITTING','STOPPED','REVIEW_REQUIRED','WAITING']","[]",'UNKNOWN_SUBMITTING'],
 ['BYPASS_UNKNOWN_KINDS',"['UNKNOWN_INJECTION_RESULT','STOPPED_IN_FLIGHT']","[]",'UNKNOWN_SUBMITTING']
];
const killed=[],survivors=[],invalid=[];
for(const [name,before,after,witness] of mutants){
 const count=exact.split(before).length-1;
 if(count!==1){invalid.push({name,count});continue;}
 let mutant;try{mutant=load(exact.replace(before,after));}catch(e){invalid.push({name,error:String(e)});continue;}
 const sample=fixtures.find(f=>f.name===witness);
 const actual=mutant(sample.state),expected=oracle(sample.state);
 const row={name,witness,actual,expected,mutationSHA256:sha(exact.replace(before,after))};
 (actual!==expected?killed:survivors).push(row);
}
const report={schema:'qa1861-source-exact-latched-send-first-reconciliation-model-v1',
sourceSHA256:sha(bytes),fragmentSHA256:sha(exact),fixtureCase36Observed:true,
fixtureCase36HasNoDurableOwnerEvidence:true,fixtureCase36RequiredDeliveryOrReviewProof:false,
case36PredicateResult:'UNCONFIRMED_LATCH_HOLD',case36SendReplayAllowed:false,
seed:'0x18610001',handPickedCases:9,generatedCases:5000,casesPassed:fixtures.length,
selectedMutants:mutants.length,mutantsKilled:killed.length,
killed,unresolved:survivors,invalid,sourceModified:false,frozenFixturesModified:false,
noBrowserOrStorageEffects:true,fullReconcileBehaviorNotProven:true,
g16FailuresWaived:0,release:'BLOCKED_NONRELEASE'};
fs.writeFileSync(receipt,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({casesPassed:report.casesPassed,mutantsKilled:report.mutantsKilled,
selectedMutants:report.selectedMutants,survivors,invalid,case36:report.case36PredicateResult}));
if(survivors.length||invalid.length)process.exitCode=7;
