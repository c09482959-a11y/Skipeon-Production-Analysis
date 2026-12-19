'use strict';
const fs=require('node:fs'),crypto=require('node:crypto'),vm=require('node:vm'),assert=require('node:assert/strict');
const original=fs.readFileSync(process.argv[2]);
const expectedSHA='E672B93511DB25800807A8C7233DCA7259235125F167B003B7550DF8C4817910';
const sha=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
assert.equal(sha(original),expectedSHA);
const text=original.toString('utf8').replace(/\r\n/g,'\n');
const i=text.indexOf('function durableStateFingerprint('),j=text.indexOf('// Normalize developer-visible failures',i);
assert(i>=0&&j>i);
const selected=text.slice(i,j);
function load(section=selected){
 const c=vm.createContext({});
 vm.runInContext(section,c,{timeout:5000});
 return {fingerprint:(x,r)=>c.durableStateFingerprint(x,r),equal:(x,y)=>c.sameDurableSerializedOwners(x,y)};
}
const real=load();
function deep(a,b){
 if(a===b)return true;
 if(a===null||b===null||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
 if(Array.isArray(a))return a.length===b.length&&a.every((x,i)=>deep(x,b[i]));
 const akeys=Object.keys(a),bkeys=Object.keys(b);
 return akeys.length===bkeys.length&&akeys.every(k=>Object.hasOwn(b,k)&&deep(a[k],b[k]));
}
const stripped=s=>{const out={...s};delete out.updatedAt;return out;};
let rng=0x1831004D;
const random=()=>((rng=(Math.imul(rng,1664525)+1013904223)>>>0)/4294967296);
const integer=n=>Math.floor(random()*n);
const choice=a=>a[integer(a.length)];
function primitive(){return choice([null,true,false,0,1,-5,0.5,'','RUNNING','STOPPED','epoch-4','p\u00a0q','\u4e2d\u6587']);}
function value(depth=0){
 if(depth>=3||random()<0.35)return primitive();
 if(random()<0.38){const z=[];for(let i=0;i<integer(5);i++)z.push(value(depth+1));return z;}
 const obj={};for(let i=0;i<integer(5);i++)obj['k'+i]=value(depth+1);return obj;
}
function shuffled(item){
 if(Array.isArray(item))return item.map(shuffled);
 if(!item||typeof item!=='object')return item;
 const pairs=Object.keys(item).map(key=>[key,shuffled(item[key])]);
 for(let i=pairs.length-1;i>0;i--){const j=integer(i+1);[pairs[i],pairs[j]]=[pairs[j],pairs[i]];}
 return Object.fromEntries(pairs);
}
function mutate(item){
 const z=structuredClone(item);
 const k=integer(7);
 if(k===0)return {...z,runEpoch:'OTHER_EPOCH'};
 if(k===1)return {...z,tabId:z.tabId+1};
 if(k===2)return {...z,manualStop:!z.manualStop};
 if(k===3)return {...z,queue:[...(z.queue||[]),'FOREIGN_TAIL']};
 if(k===4)return {...z,receipts:{...z.receipts,unknownFuture:'REWRITE'}};
 if(k===5)return {...z,queue:((z.queue||[]).length>1?[...z.queue].reverse():['FOREIGN'] )};
 return {...z,health:{stable:false}};
}
const cases=[];
function add(name,left,right,expected,ignoreClock=false){cases.push({name,left,right,expected,ignoreClock});}
const common={runEpoch:'owner-1',tabId:77,manualStop:false,queue:['first','second'],
receipts:{pending:{intentAt:27,clickedAt:31},unknownFuture:{type:'V2',payload:[1,{x:true}]}},
health:{stable:true},updatedAt:100};
add('SAME_LITERAL',common,common,true);
add('SAME_REORDER',common,shuffled(common),true);
add('REORDER_NESTED',common,{health:{stable:true},receipts:shuffled(common.receipts),queue:['first','second'],tabId:77,runEpoch:'owner-1',updatedAt:100,manualStop:false},true);
add('STOP_CHANGED',common,{...common,manualStop:true},false);
add('QUEUE_ORDER',common,{...common,queue:['second','first']},false);
add('TAB_CHANGED',common,{...common,tabId:89},false);
add('EPOCH_CHANGED',common,{...common,runEpoch:'owner-2'},false);
add('UNKNOWN_SCHEMA_CHANGED',common,{...common,receipts:{...common.receipts,unknownFuture:{type:'V2',payload:[1,{x:false}]}}},false);
add('SAME_AFTER_TIMESTAMP_DIFFERENCE',common,{...common,updatedAt:200},true,true);
add('ARRAY_EXTRA', {x:[1]}, {x:[1,2]},false);
add('OBJECT_EXTRA', {x:{k:1}}, {x:{k:1,more:2}},false);
add('OBJECT_VALUES_CHANGED',{x:{k:1}},{x:{k:2}},false);
add('ARRAY_VALUES_CHANGED',{x:[1]},{x:[2]},false);
add('ARRAY_OBJECT_SHAPE',{x:[1]},{x:{"0":1,length:1}},false);
add('EMPTY_DIFFERENT',{x:{}},{x:[]},false);
add('SAME_NULL',{x:null},{x:null},true);
add('STRING_NUMBER_MISMATCH',{x:"1"},{x:1},false);
add('SCHEMA_MISSING_NULL',{x:{legacy:null}},{x:{}},false);
for(let i=0;i<14500;i++){
 const original={runEpoch:'owner-'+integer(10),tabId:integer(40),manualStop:random()<.25,
 queue:Array.from({length:integer(5)},()=>String(integer(100))),
 receipts:{current:value(),unknownFuture:value()},
 extra:value(),updatedAt:integer(1500000)};
 const mode=integer(4);
 if(mode===0)add('RANDOM_EQUAL_'+i,original,structuredClone(original),true);
 else if(mode===1)add('RANDOM_REORDER_'+i,original,shuffled(original),true);
 else if(mode===2)add('RANDOM_MUTATED_'+i,original,mutate(original),false);
 else add('RANDOM_TIMESTAMP_'+i,original,{...structuredClone(original),updatedAt:original.updatedAt+1},true,true);
}
const witnesses=[],disagreements=[];
for(const entry of cases){
 const a=real.fingerprint(entry.left,true),b=real.fingerprint(entry.right,true);
 const actual=real.equal(a,b);
 const expected=deep(stripped(entry.left),stripped(entry.right));
 if(actual!==expected)disagreements.push({name:entry.name,actual,expected});
 witnesses.push({a,b,expected,name:entry.name});
}
const direct=[{name:'NON_STRING_NUMERIC',a:1,b:'1',expected:false},
{name:'NON_STRING_NULL',a:null,b:'null',expected:false},
{name:'BROKEN_JSON',a:'{bad',b:'{}',expected:false},
{name:'SAME_STRING',a:'{"k":1}',b:'{"k":1}',expected:true},
{name:'ARRAY_VS_OBJECT',a:'[1]',b:'{"0":1,"length":1}',expected:false},
{name:'SAME_SCALAR_DIFFERENT_JSON',a:'[true,{"a":1,"b":2}]',b:'[true,{"b":2,"a":1}]',expected:true},
{name:'ARRAY_SHORT_VS_LONG',a:'[1]',b:'[1,2]',expected:false},
{name:'OBJECT_SHORT_VS_LONG',a:'{"a":1}',b:'{"a":1,"b":2}',expected:false},
{name:'OBJECT_VALUE_DIFF',a:'{"a":1}',b:'{"a":2}',expected:false},
{name:'ARRAY_VALUE_DIFF',a:'[1]',b:'[2]',expected:false},
{name:'MISSING_KEY_SAME_COUNT',a:'{"a":1}',b:'{"b":1}',expected:false}];
for(const d of direct){const actual=real.equal(d.a,d.b);if(actual!==d.expected)disagreements.push({name:d.name,actual,expected:d.expected});}
assert.deepEqual(disagreements,[],'DURABLE_OWNER_PROPERTY_FAILURE');
const substitutions=[
['BYPASS_STRING_ADMISSION',"if (typeof left !== 'string' || typeof right !== 'string') return false;","if (false) return false;"],
['BYPASS_ARRAY_LENGTH',"if (leftItems.length!==rightItems.length) return false;","if (false) return false;"],
['BYPASS_ARRAY_ELEMENTS',"if (!equal(leftItems[i],rightItems[i])) return false;","if (false) return false;"],
['BYPASS_OBJECT_KEYS',"if (keys.length!==Object.keys(rightObject).length) return false;","if (false) return false;"],
['BYPASS_OBJECT_VALUES',"!equal(leftObject[key],rightObject[key])","false"],
['BYPASS_CONTAINER_KIND',"Array.isArray(x)!==Array.isArray(y)","false"],
['BYPASS_PRIMITIVE_COMPARISON',"if (x===y) return true;","if (false) return true;"],
['BYPASS_EXACT_FASTPATH',"if (left === right) return true;","if (left === right) return false;"],
['BYPASS_JSON_ERROR',"catch {\n        return false;\n    }","catch {\n        return true;\n    }"]
];
const detected=[],survived=[],invalid=[];
for(const [name,from,to] of substitutions){
 const n=selected.split(from).length-1;
 if(n!==1){invalid.push({name,anchorCount:n});continue;}
 const source=selected.replace(from,to);
 let api;
 try{api=load(source);}catch(e){invalid.push({name,reason:'mutation did not parse: '+String(e)});continue;}
 let sample=null;
 for(const d of direct){
  let got;try{got=api.equal(d.a,d.b);}catch(e){sample={name:d.name,crash:String(e)};break;}
  if(got!==d.expected){sample={name:d.name,expected:d.expected,actual:got};break;}
 }
 if(!sample)for(const w of witnesses){
  let got;try{got=api.equal(w.a,w.b);}catch(e){sample={name:w.name,crash:String(e)};break;}
  if(got!==w.expected){sample={name:w.name,expected:w.expected,actual:got};break;}
 }
 const item={name,sha256:sha(source),witness:sample};
 (sample?detected:survived).push(item);
}
const report={schema:'qa1828-source-exact-durable-owner-fingerprint-property-mutation-v1',
sourceSHA256:sha(original),fragmentSHA256:sha(selected),seed:'0x1831004D',
propertyCases:cases.length,directCases:direct.length,totalCases:cases.length+direct.length,
casesPassed:cases.length+direct.length,disagreements:[],
selectedMutants:substitutions.length,detectedMutants:detected.length,
selectedMutationsDetected:detected,survivors:survived,invalidMutants:invalid,
systematicMutationQualification:false,coverageGuidedFuzzing:false,
sourceUnchanged:true,liveChromeTouched:false,noSendCapability:true,release:'BLOCKED_NONRELEASE'};
fs.writeFileSync(process.argv[3],JSON.stringify(report,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({cases:report.totalCases,passed:report.casesPassed,mutants:substitutions.length,detected:detected.length,survived,invalid}));
if(survived.length||invalid.length)process.exitCode=5;
