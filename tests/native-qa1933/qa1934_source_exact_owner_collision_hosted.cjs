'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),vm=require('node:vm'),crypto=require('node:crypto'),perf=require('node:perf_hooks').performance;
const [oldPath,newPath,receiptPath]=process.argv.slice(2);
const text=fs.readFileSync(oldPath,'utf8'),updated=fs.readFileSync(newPath,'utf8');
const head='    const sameDurableBindingOwner = (stored, current, ignored) => {',tail='    const reconcileReservedTabWhileLocked = async () => {';
function extract(src){
 assert.equal(src.split(head).length,2);
 const start=src.indexOf(head),end=src.indexOf(tail,start);
 assert.ok(end>start);
 return src.slice(start,end);
}
const original=extract(text),patch=extract(updated);
assert.ok(original.startsWith('    const sameDurableBindingOwner ='));
function create(c){return vm.runInNewContext(c+'\nsameDurableBindingOwner;',{}, {timeout:5000});}
const old=create(original),now=create(patch);
const sha=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
assert.equal(sha(original),'CAB42EFB11F582BD3063625BD01C52132D43583A1CB671968C9452FBE4B44E40','Frozen baseline comparator drift');
assert.equal(sha(fs.readFileSync(newPath)),'0826380CC38FAF2BC7FBCCC3DF9AEEECB34E00C8D5259373E6D8ED8A2D35B391','QA1933 candidate source drift');
const I=new Set(),ignoreTab=new Set(['tabId']);
const samples=[
 {name:'undefined_vs_null',a:{runEpoch:'e',lastAttemptOutcome:undefined},b:{runEpoch:'e',lastAttemptOutcome:null},expected:false},
 {name:'NaN_vs_null',a:{runEpoch:'e',recoveryAttempt:NaN},b:{runEpoch:'e',recoveryAttempt:null},expected:false},
 {name:'Infinity_vs_null',a:{runEpoch:'e',recoveryAttempt:Infinity},b:{runEpoch:'e',recoveryAttempt:null},expected:false},
 {name:'negative_zero_vs_zero',a:{runEpoch:'e',sendAttempt:-0},b:{runEpoch:'e',sendAttempt:0},expected:false},
 {name:'same_nan_invalid',a:{runEpoch:'e',sendAttempt:NaN},b:{runEpoch:'e',sendAttempt:NaN},expected:false},
 {name:'same_undefined_invalid',a:{runEpoch:'e',sendAttempt:undefined},b:{runEpoch:'e',sendAttempt:undefined},expected:false},
 {name:'missing_vs_extra_equal_key_count',a:{runEpoch:'e',obsoleteOwner:1},b:{runEpoch:'e',currentOwner:1},expected:false},
 {name:'array_vs_indexed_object',a:{owner:['a']},b:{owner:{0:'a'}},expected:false},
 {name:'sparse_vs_explicit_undefined',a:{queue:new Array(1)},b:{queue:[undefined]},expected:false},
 {name:'different_sparse_array_lengths',a:{items:[1]},b:{items:[1,,]},expected:false},
 {name:'object_key_order_independent',a:{queue:['a'],runEpoch:'e',phase:'READY'},b:{phase:'READY',runEpoch:'e',queue:['a']},expected:true},
 {name:'ignore_only_tab_identity',a:{tabId:10,queue:['a']},b:{tabId:99,queue:['a']},ignored:ignoreTab,expected:true},
 {name:'do_not_ignore_other_field',a:{tabId:10,queue:['a'],runEpoch:'e'},b:{tabId:99,queue:['b'],runEpoch:'e'},ignored:ignoreTab,expected:false},
 {name:'reordered_nested_object',a:{obj:{x:1,active:true},queue:['a']},b:{queue:['a'],obj:{active:true,x:1}},expected:true},
 {name:'nested_undefined_vs_null',a:{obj:{x:undefined}},b:{obj:{x:null}},expected:false},
 {name:'nested_array_order',a:{items:[1,2,3]},b:{items:[3,2,1]},expected:false},
 {name:'unknown_field_changed',a:{runEpoch:'e',newSecurityProof:'A'},b:{runEpoch:'e',newSecurityProof:'B'},expected:false}
];
let originalIncorrect=0;
const sampled=samples.map(x=>{
 const first=old(x.a,x.b,x.ignored||I);
 const second=now(x.a,x.b,x.ignored||I);
 if(first!==x.expected)originalIncorrect++;
 assert.equal(second,x.expected,'NEW_OWNER_COMPARATOR_FAILED: '+x.name);
 return {case:x.name,independentExpected:x.expected,oldActual:first,newActual:second,oldIncorrect:first!==x.expected};
});
function random(seed){
 let s=seed>>>0;return ()=>{s^=s<<13;s^=s>>>17;s^=s<<5;return (s>>>0)/4294967296;};
}
const rng=random(0x1a2f9c72),pick=n=>Math.floor(rng()*n);
const alphabet=['a','b','c','d','e','f'];
function modelValue(depth=0){
 const choose=pick(depth>2?4:6);
 if(choose===0)return null;
 if(choose===1)return rng()<.5;
 if(choose===2)return pick(100000);
 if(choose===3)return alphabet[pick(alphabet.length)]+'-'+pick(5000);
 if(choose===4)return Array.from({length:pick(5)},()=>modelValue(depth+1));
 const n=pick(5),out={};for(let i=0;i<n;i++)out['k'+i]=modelValue(depth+1);return out;
}
function oracle(a,b){
 if(a===null||b===null)return a===b;
 if(typeof a!==typeof b)return false;
 if(typeof a==='number')return Number.isFinite(a)&&Number.isFinite(b)&&Object.is(a,b);
 if(typeof a==='boolean'||typeof a==='string')return a===b;
 if(typeof a!=='object'||typeof b!=='object')return false;
 if(Array.isArray(a)!==Array.isArray(b))return false;
 if(Array.isArray(a)&&a.length!==b.length)return false;
 const x=Reflect.ownKeys(a),y=Reflect.ownKeys(b);
 if(x.length!==y.length)return false;
 for(const k of x)if(typeof k==='symbol'||!Object.prototype.hasOwnProperty.call(b,k)||!oracle(a[k],b[k]))return false;
 return true;
}
const cases=12000,neg=0;
for(let i=0;i<cases;i++){
 const left={runEpoch:'qa1933-e',queue:['one','two'],status:'RUNNING',security:modelValue()};
 let right=structuredClone(left);
 if(i%3===1){right.security=modelValue();}
 if(i%3===2){right.tabId=pick(10000);left.tabId=pick(10000);}
 const ignored=i%3===2?ignoreTab:I;
 const keys=Object.keys(left).filter(k=>!ignored.has(k));
 const keysB=Object.keys(right).filter(k=>!ignored.has(k));
 const expected=keys.length===keysB.length&&keys.every(k=>Object.hasOwn(right,k)&&oracle(left[k],right[k]));
 assert.equal(now(left,right,ignored),expected,'GENERATED_ORACLE_DIFFERENTIAL_'+i);
}
const mutationCases=[
 {label:'negative_zero_must_differ',change:['Object.is(a, b)','a === b'],i:'negative_zero_vs_zero'},
 {label:'nonfinite_must_fail',change:['Number.isFinite(a) && Number.isFinite(b) &&','true &&'],i:'same_nan_invalid'},
 {label:'array_length_must_match',change:['a.length !== b.length','false'],i:'different_sparse_array_lengths'},
 {label:'array_type_mismatch',change:['array !== Array.isArray(b)','false'],i:'array_vs_indexed_object'},
 {label:'ignored_binding_left_filter',change:['Object.keys(stored).filter(key => !ignored.has(key))','Object.keys(stored)'],i:'ignore_only_tab_identity'},
 {label:'ignored_binding_right_filter',change:['Object.keys(current).filter(key => !ignored.has(key))','Object.keys(current)'],i:'ignore_only_tab_identity'}
];
let kills=0;
for(const m of mutationCases){
 assert.equal(patch.split(m.change[0]).length,2,'Mutant point not unique '+m.label);
 const altered=patch.replace(...m.change);
 const mutant=create(altered),sample=samples.find(x=>x.name===m.i);
 const observed=mutant(sample.a,sample.b,sample.ignored||I);
 if(observed!==sample.expected)kills++;
 else throw Error('UNDETECTED_SELECTED_MUTANT '+m.label);
}
const long='TEST-PROMPT-'.repeat(300);
const leftOwner={status:'RUNNING',runEpoch:'e',phase:'READY',queue:Array.from({length:36},(_,i)=>long+i),unresolvedSubmissions:[],receipts:Array.from({length:20},(_,i)=>({id:'r'+i,proof:'accepted'}))};
const rightOwner={receipts:leftOwner.receipts.map(x=>({...x})),queue:[...leftOwner.queue],phase:'READY',runEpoch:'e',status:'RUNNING',unresolvedSubmissions:[]};
function benchmark(fn,n){const start=perf.now();for(let i=0;i<n;i++)assert.equal(fn(leftOwner,rightOwner,I),true);return perf.now()-start;}
benchmark(old,8);benchmark(now,8);
const iterations=120,msOld=benchmark(old,iterations),msNew=benchmark(now,iterations);
const ratio=msNew/Math.max(.01,msOld);
const report={
 schema:'skipeon-qa1934-source-exact-structural-owner-identity-independent-properties-and-mutation-v1',
 utc:new Date().toISOString(),sourceQA1887SHA256:'BF2C1A1719BFA15DA86A2ED9DC14996789147563FBCDABFBF63A76E007BB5727',sourceCandidateSHA256:sha(fs.readFileSync(newPath)),
 comparatorQA1887SHA256:sha(original),comparatorCandidateSHA256:sha(patch),
 verifiedSourceChangeOnlyComparator:false,hostedExactSourceHashesPinned:true,regressionCaseCount:samples.length,QA1887IncorrectCount:originalIncorrect,
 candidateRegressionCasesPassed:samples.length,randomizedIndependentOracleCases:cases,seed:'0x1a2f9c72',
 selectedMutantsKilled:kills,selectedMutants:mutationCases.length,
 benchIterations:iterations,benchOldMs:msOld,benchNewMs:msNew,benchRatioNewVsOld:ratio,
 benchmarkScenario:'36 prompts x ~3600 chars plus 20 receipts, no network or Chrome',
 oldFailures:sampled.filter(x=>x.oldIncorrect).map(x=>x.case),
 candidateClosedOriginalCollisions:sampled.filter(x=>x.oldIncorrect).every(x=>x.newActual===x.independentExpected),
 runtimeSafety: 'Comparator only; no privileged operation or Send execution invoked.',
 productionModified:false,release:'BLOCKED_NONRELEASE'};
fs.writeFileSync(receiptPath,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({regressions:samples.length,baselineWrong:originalIncorrect,candidatePassed:samples.length,generatedCases:cases,mutants:kills,benchRatio:ratio,report:receiptPath}));