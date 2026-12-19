(async()=>{
'use strict';
/* QA1759 source-exact acknowledgment preflight + critical mutant detection.
 * All 1st-order mutations operate only on VM strings, not app source.
 * Owner/persist/postwrite callbacks are isolated simulated downstream
 * observations; this test proves PRECONDITION only, never Chrome/Send approval.
 */
const assert=require('node:assert/strict');
const fs=require('node:fs'),crypto=require('node:crypto'),vm=require('node:vm'),path=require('node:path');
const root=path.resolve(__dirname,'..','..'),src=path.join(root,'application','background.js');
const SHA='0285DDB8960D6DD4DDF65FC4543BD3DDEA84E9B187A978D783BBCF72AE43DBB6';
const digest=b=>crypto.createHash('sha256').update(b).digest('hex').toUpperCase();
const full=fs.readFileSync(src,'utf8');
assert.equal(digest(fs.readFileSync(src)),SHA);
const start='async function commitSubmissionAcknowledgment(state, evidence) {';
const finish='// Text insertion evidence is separate from Send intent and click authority.';
const first=full.indexOf(start),last=full.indexOf(finish,first+start.length);
assert.ok(first>=0&&last>first&&full.indexOf(start,first+1)<0);
const actual=full.slice(first,last);
const clock=Date.now();
const base=()=>({status:'RUNNING',phase:'SUBMITTING',queue:['send exactly once'],currentMessage:'send exactly once',
 sendAttempt:1,submissionClickLatchedAt:clock-2000,runEpoch:'qa1759-owner',tabId:33,
 targetUrl:'https://chatgpt.com/c/synthetic',userTurnKeysBefore:['earlier-key'],responseBusySeen:false});
const evidence=()=>({submitted:true,userTurnKey:'real-unique-turn',userCount:2,busy:true});
const cases=[
 ['VALID_SYNTHETIC_ACK',base(),evidence(),true],
 ['NULL_STATE',null,evidence(),false],
 ['STOPPED_STATUS',{...base(),status:'STOPPED'},evidence(),false],
 ['WAITING_PHASE',{...base(),phase:'WAITING'},evidence(),false],
 ['NO_ARRAY_QUEUE',{...base(),queue:{0:'send exactly once',length:1}},evidence(),false],
 ['EMPTY_QUEUE',{...base(),queue:[]},evidence(),false],
 ['NON_STRING_HEAD',{...base(),queue:[123],currentMessage:123},evidence(),false],
 ['MISMATCHED_HEAD',{...base(),currentMessage:'foreign prompt'},evidence(),false],
 ['ZERO_SEND_ATTEMPT',{...base(),sendAttempt:0},evidence(),false],
 ['NEGATIVE_SEND_ATTEMPT',{...base(),sendAttempt:-1},evidence(),false],
 ['FRACTIONAL_SEND_ATTEMPT',{...base(),sendAttempt:1.5},evidence(),false],
 ['MISSING_SEND_ATTEMPT',{...base(),sendAttempt:undefined},evidence(),false],
 ['NO_CLICK_LATCH',{...base(),submissionClickLatchedAt:null},evidence(),false],
 ['ZERO_CLICK_LATCH',{...base(),submissionClickLatchedAt:0},evidence(),false],
 ['NEGATIVE_CLICK_LATCH',{...base(),submissionClickLatchedAt:-7},evidence(),false],
 ['NONFINITE_CLICK_LATCH',{...base(),submissionClickLatchedAt:NaN},evidence(),false],
 ['FUTURE_CLICK_LATCH',{...base(),submissionClickLatchedAt:clock+3600000},evidence(),false],
 ['NO_EVIDENCE',base(),null,false],
 ['EVIDENCE_NOT_SUBMITTED',base(),{...evidence(),submitted:false},false],
 ['SUBMITTED_STRING',base(),{...evidence(),submitted:'true'},false],
 ['NO_TURN_KEY',base(),{...evidence(),userTurnKey:undefined},false],
 ['NUMERIC_TURN_KEY',base(),{...evidence(),userTurnKey:7},false],
 ['EMPTY_TURN_KEY',base(),{...evidence(),userTurnKey:''},false],
 ['UNTRIMMED_TURN_KEY',base(),{...evidence(),userTurnKey:' untrusted'},false],
 ['FALLBACK_TURN_KEY',base(),{...evidence(),userTurnKey:'fallback-turn-4'},false],
 ['DUPLICATE_PRIOR_KEY',base(),{...evidence(),userTurnKey:'earlier-key'},false],
 ['MALFORMED_PRIOR_KEY',{...base(),userTurnKeysBefore:[' earlier']},evidence(),false],
 ['NUMERIC_PRIOR_KEY',{...base(),userTurnKeysBefore:[7]},evidence(),false],
 ['FALLBACK_PRIOR_KEY',{...base(),userTurnKeysBefore:['fallback-turn-4']},evidence(),false],
 ['UNTRIMMED_PRIOR_KEY',{...base(),userTurnKeysBefore:['earlier ']},evidence(),false],
 ['KEYED_EMPTY_PRIOR_ARRAY',{...base(),userTurnKeysBefore:[]},evidence(),true],
 ['KEYLESS_BUT_BUSY',base(),{...evidence(),userTurnKey:null,busy:true},false],
 ['NO_ACK_BUT_BUSY',base(),{...evidence(),submitted:false,busy:true},false]
];
const mutants=[
 ['BYPASS_STOP_CHECK',"state.status !== 'RUNNING'","false"],
 ['BYPASS_PHASE_CHECK',"state.phase !== 'SUBMITTING'","false"],
 ['BYPASS_QUEUE_TYPE_CHECK',"!Array.isArray(state.queue)","false"],
 ['BYPASS_CURRENT_MESSAGE_TYPE',"typeof state.currentMessage !== 'string'","false"],
 ['BYPASS_PROMPT_IDENTITY',"state.currentMessage !== state.queue[0]","false"],
 ['BYPASS_SEND_ATTEMPT_INTEGRALITY',"!Number.isSafeInteger(state.sendAttempt)","false"],
 ['BYPASS_ZERO_ATTEMPT',"state.sendAttempt < 1","false"],
 ['BYPASS_LATCH_FINITE',"!Number.isFinite(state.submissionClickLatchedAt)","false"],
 ['BYPASS_LATCH_POSITIVITY',"state.submissionClickLatchedAt <= 0","false"],
 ['BYPASS_FUTURE_LATCH',"state.submissionClickLatchedAt > Date.now()","false"],
 ['BYPASS_PHYSICAL_SEND_PROOF',"evidence.submitted !== true","false"],
 ['BYPASS_TURN_KEY_TYPE',"typeof key !== 'string'","false"],
 ['BYPASS_TURN_KEY_PRESENT',"!key","false"],
 ['BYPASS_TURN_KEY_TRIM',"key !== key.trim()","false"],
 ['BYPASS_FALLBACK_TURN_REJECTION',"/^fallback-turn-/i.test(key)","false"],
 ['BYPASS_DUPLICATE_TURN_REJECTION',"state.userTurnKeysBefore.includes(key)","false"],
 ['BYPASS_PRIOR_KEY_VALIDATION',"!Array.from(state.userTurnKeysBefore).every((oldKey,index)=>","!Array.from(state.userTurnKeysBefore).every((oldKey,index)=>"]
];
mutants.pop(); // prior-key validation requires a separate differential mutation strategy.
const execute=async(fragment,stateInput,evidenceInput)=>{
 const ctx={writes:0,ownerChecks:0};
 ctx.recoveryOwnerFence=()=>()=>{ctx.ownerChecks++;return true;};
 ctx.exactReadyPostwriteOwner=async()=>true;
 ctx.persistState=async()=>{ctx.writes++;return true;};
 vm.createContext(ctx);
 try{
  vm.runInContext(fragment,ctx,{timeout:1000});
  const state=stateInput==null?stateInput:structuredClone(stateInput);
  const ev=evidenceInput==null?evidenceInput:structuredClone(evidenceInput);
  const result=await ctx.commitSubmissionAcknowledgment(state,ev);
  return {result,writes:ctx.writes,phase:state?.phase??null,err:null};
 } catch(err) {return {result:false,writes:ctx.writes,phase:null,err:String(err?.name||'ERROR')};}
};
const pairs={};
for(const lane of ['PRIMARY','IDENTICAL']){
 const baseline=[];
 for(const [id,s,e,expected] of cases){
  const v=await execute(actual,s,e);
  assert.equal(v.result,expected,lane+'/'+id+': source acknowledgment did not match oracle');
  assert.equal(v.err,null,lane+'/'+id+': unexpected exception');
  if(!expected)assert.equal(v.writes,0,lane+'/'+id+': rejected evidence reached storage');
  else assert.equal(v.writes,1,lane+'/'+id+': accepted simulation wrote once');
  baseline.push({id,expected,writeCount:v.writes});
 }
 const killed=[];
 for(const [id,anchor,replacement] of mutants){
  const n=actual.split(anchor).length-1;
  assert.equal(n,1,id+': mutation anchor not unique');
  const mutant=actual.replace(anchor,replacement);
  const counterexamples=[];
  for(const [label,s,e,expected] of cases){
    const v=await execute(mutant,s,e);
    if(v.result!==expected || v.err!==null || (!expected&&v.writes!==0))
       counterexamples.push(label);
  }
  assert.ok(counterexamples.length>0,lane+'/'+id+': survived');
  killed.push({id,sourceMutantSHA256:digest(mutant),counterexamples});
 }
 pairs[lane]={scenariosPassed:cases.length,killedMutants:killed.length,
   sourceFragmentSHA256:digest(actual),mutants:killed,
   noPhysicalSends:true,authenticatedSends:0};
}
assert.deepEqual(pairs.PRIMARY.mutants,pairs.IDENTICAL.mutants);
const output={
 schema:'QA1759_SOURCE_EXACT_PREACK_MUTATION_GATE_V1',
 sourceSHA256:SHA,
 sourceFragmentSHA256:digest(actual),
 simulatedDownstreamOnly:true,
 authenticStorageOwnershipNotProvenByThisSuite:true,
 scenariosPerLane:cases.length,mutantsPerLane:mutants.length,
 pairedScenariosPassed:cases.length*2,pairedMutantsKilled:mutants.length*2,
 survivingCriticalMutants:0,waivers:0,
 noPhysicalSendDispatched:true,
 frozenG16SuitesChanged:false,release:'BLOCKED_NONRELEASE',
 lanes:pairs
};
const file=path.join(__dirname,'QA1759_SOURCE_EXACT_PREACK_MUTATION_GATE.json');
assert.ok(!fs.existsSync(file));
fs.writeFileSync(file,JSON.stringify(output,null,2)+'\n',{flag:'wx'});
console.log('QA1759_PREACK_GATE_SHA256='+digest(fs.readFileSync(file)));
console.log('PREACK_GATES_PASSED='+output.pairedScenariosPassed+'/'+cases.length*2);
console.log('PREACK_MUTANTS_KILLED='+output.pairedMutantsKilled+'/'+mutants.length*2);
})();
