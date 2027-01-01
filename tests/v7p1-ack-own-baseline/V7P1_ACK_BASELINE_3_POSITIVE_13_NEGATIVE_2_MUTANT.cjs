'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const actualSource=fs.readFileSync(path.join(__dirname,'..','..','application','background.js'));
const expected='6F0A0EE8DB940A8011F8ADD8ED256B46F33BC4DAD4A79C35BED7DC0104F877F9';
assert.match(expected,/^[A-F0-9]{64}$/);
assert.equal(crypto.createHash('sha256').update(actualSource).digest('hex').toUpperCase(),expected);
const source=actualSource.toString('utf8').replace(/\r\n/g,'\n');
const start=source.indexOf('async function commitSubmissionAcknowledgment(');
const end=source.indexOf('\n}',start);
assert.ok(start>0&&end>start);
const native=source.slice(start,end+2);
assert.ok(native.includes("Object.getOwnPropertyDescriptor(baseline,index)"));
assert.ok(native.includes("oldKey===key"));
const oldKey='already-committed-user-turn',freshKey='new-unique-user-turn';
async function check(name, mutate=()=>{},ackKey=freshKey,nativeText=native){
  let writeAttempts=0,notifies=0,observed=[];
  const arr=[oldKey];
  const state={status:'RUNNING',phase:'SUBMITTING',runEpoch:'owner',
    tabId:7,targetUrl:'https://chatgpt.com/c/old',queue:['exact queued prompt'],
    currentMessage:'exact queued prompt',sendAttempt:1,
    submissionClickLatchedAt:Date.now()-1000,userTurnKeysBefore:arr,
    submittedUserTurnCommitted:false,submittedUserTurnKey:null};
  const ctx=vm.createContext({Date,Number,Array,Object,Set,Boolean,
     recoveryOwnerFence:()=>()=>true,
     exactReadyPostwriteOwner:async()=>true,
     persistState:async(candidate)=>{writeAttempts++;return true;},
     appendSendPipelineStages:()=>{},recordDevelopmentTurnEvent:()=>{}});
  mutate({state,arr});
  vm.runInContext(nativeText,ctx);
  const didCommit=await ctx.commitSubmissionAcknowledgment(state,{
    submitted:true,userTurnKey:ackKey,userCount:2,busy:false});
  return {name,didCommit,writeAttempts,phase:state.phase,
    acceptedKey:state.submittedUserTurnKey};
}
(async()=>{
  const positives=[
    ['new_key_plain_array',()=>{}],
    ['new_key_frozen_array',({state,arr})=>Object.freeze(arr)],
    ['new_key_null_prototype_baseline',({state,arr})=>Object.setPrototypeOf(arr,null)]
  ];
  for(const [name,fn] of positives){
    const r=await check(name,fn);
    assert.equal(r.didCommit,true,name);
    assert.equal(r.writeAttempts,1,name);
    assert.equal(r.acceptedKey,freshKey,name);
  }
  let getters=0,iterators=0,includesCalls=0;
  const negatives=[
    ['old_key_plain_array',()=>{},oldKey],
    ['old_key_with_lied_includes',({arr})=>{arr.includes=()=>{includesCalls++;return false;}},oldKey],
    ['old_key_with_lied_iterator',({arr})=>{arr[Symbol.iterator]=function*(){iterators++;yield 'a different old key';}},oldKey],
    ['old_key_with_both_lied_methods',({arr})=>{arr.includes=()=>{includesCalls++;return false;};arr[Symbol.iterator]=function*(){iterators++;yield 'a different old key';}},oldKey],
    ['duplicate_old_key_array',({arr})=>arr.push(oldKey),freshKey],
    ['sparse_old_key_array',({state})=>{state.userTurnKeysBefore=[oldKey,,freshKey]},freshKey],
    ['fallback_old_key_array',({state})=>{state.userTurnKeysBefore=['fallback-turn-1']},freshKey],
    ['invalid_primitive_baseline',({state})=>{state.userTurnKeysBefore='not an array'},freshKey],
    ['getter_backed_baseline_slot',({arr})=>Object.defineProperty(arr,0,{configurable:true,get(){getters++;return oldKey;}}),freshKey],
    ['getter_backed_state_baseline',({state,arr})=>Object.defineProperty(state,'userTurnKeysBefore',{configurable:true,get(){getters++;return arr;}}),freshKey],
    ['nontrimmed_old_key',({state})=>{state.userTurnKeysBefore=[' bad ']},freshKey],
    ['empty_old_key',({state})=>{state.userTurnKeysBefore=['']},freshKey],
    ['nonstring_old_key',({state})=>{state.userTurnKeysBefore=[null]},freshKey]
  ];
  for(const [name,fn,key] of negatives){
    const r=await check(name,fn,key);
    assert.equal(r.didCommit,false,'IMPROPER_ACK_'+name);
    assert.equal(r.writeAttempts,0,'IMPROPER_DURABLE_COMMIT_'+name);
    assert.equal(r.acceptedKey,null,'IMPROPER_KEY_PUBLICATION_'+name);
  }
  assert.equal(getters,0,'SOURCE_INVOKED_UNTRUSTED_GETTER');
  assert.equal(iterators,0,'SOURCE_INVOKED_UNTRUSTED_ITERATOR');
  assert.equal(includesCalls,0,'SOURCE_INVOKED_UNTRUSTED_INCLUDES');
  const mutations=[
   ['old_key_duplicate_check',"seen.has(oldKey) || oldKey===key","seen.has(oldKey) || false",({arr})=>{},oldKey],
   ['duplicate_old_key_guard',"seen.has(oldKey) || oldKey===key","false || oldKey===key",({arr})=>arr.push(oldKey),freshKey],
     ];
  let caught=0;
  // A critical mutation is *detected* when it turns a previously rejected
  // input into an incorrect durable acceptance. Never permit mutations in
  // Production or original fixture arrays.
  for(const [name,needle,patch,mutate,key] of mutations){
    assert.equal(native.split(needle).length,2,'MUTATION_SITE_NOT_UNIQUE_'+name);
    const forged=await check(name,mutate,key,native.replace(needle,patch));
    assert.equal(forged.didCommit,true,'CRITICAL_MUTATION_NOT_EXPOSED_'+name);
    assert.equal(forged.writeAttempts,1);
    caught++;
  }
  console.log(JSON.stringify({schema:'skipeon-v7p1-ack-baseline-exact-own-data-v1',sourceSHA256:expected,
    positiveNewKeyCases:positives.length,rejectedMaliciousBaselineCases:negatives.length,
    criticalMutantsExposed:caught,sourceExecutedGetters:0,sourceExecutedCustomIterators:0,
    sourceExecutedCustomIncludes:0,originalG16AssertionsWaived:0,
    installedWrites:0,physicalSends:0,releaseAuthority:false,allPassed:true}));
})().catch(e=>{console.error(e.stack||String(e));process.exitCode=1});
