
'use strict';
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const source=fs.readFileSync(path.join(__dirname,'..','..','application','background.js'),'utf8').replace(/\r\n/g,'\n');
assert.equal(createHash('sha256').update(source).digest('hex'),'dc90c9d40daf782c53f93c2862461893f47d28b5ce479a16f2f933ed1af1c0d0','exact source SHA must match');
const start=source.indexOf('function sameCanonicalPromptArray(');
assert.ok(start>0);const end=source.indexOf('\n}\n',start);assert.ok(end>start);
const canonical=source.slice(start,end+3);
const ctx=vm.createContext({Object,Array,Number,Boolean,Set,WeakSet,Symbol});
vm.runInContext(canonical,ctx);
assert.equal(typeof ctx.sameCanonicalPromptArray,'function');
const cases=[];
const run=(name,build,expected,assertion)=>{
  let args;
  try{args=build();}catch(e){throw Error(name+' fixture build '+e);}
  const actual=ctx.sameCanonicalPromptArray(...args);
  assert.equal(actual,expected,name);
  if(assertion)assertion(...args);
  cases.push({name,accepted:actual,expected});
};
run('identical dense queue',()=>[['a','b'],['a','b']],true);
run('same values distinct arrays',()=>[['x','x','z'],['x','x','z']],true);
run('empty arrays compare',()=>[[],[]],true);
run('null pair',()=>[null,null],true);
run('undefined pair',()=>[undefined,undefined],true);
run('string array with changed tail',()=>[['a','b','c'],['a','b','d']],false);
run('changed first prompt',()=>[['a','b'],['c','b']],false);
run('length mismatch',()=>[['a'],['a','b']],false);
run('empty to nonempty',()=>[[],['a']],false);
run('non-array string first',()=>['a',['a']],false);
run('non-array object first',()=>[{0:'a',length:1},['a']],false);
run('null mismatch',()=>[null,[]],false);
run('undefined mismatch',()=>[undefined,[]],false);
run('different null and undefined',()=>[null,undefined],true);
run('number mismatch',()=>[[1],['1']],false);
run('nested array reference mismatch',()=>[[['a']],[['a']]],false);
run('symbol item mismatch',()=>[[Symbol('a')],[Symbol('a')]],false);
run('very long queue rejected',()=>[new Array(10001).fill('a'),new Array(10001).fill('a')],false);
run('hole at first slot',()=>[new Array(1),['a']],false);
run('hole at later slot',()=>[['a',,'c'],['a','b','c']],false);
run('hole both sides',()=>[new Array(2),new Array(2)],false);
run('accessor first slot rejected',()=>{const a=['a'];Object.defineProperty(a,'0',{get(){throw Error('getter must not fire')}});return[a,['a']]},false);
run('accessor in second slot rejected',()=>{const a=['a','b'];Object.defineProperty(a,'1',{get(){throw Error('getter must not fire')}});return[a,['a','b']]},false);
run('poisoned array iterator unused',()=>{
 const a=['a','b'],b=['a','b'];let touched=0;
 Object.defineProperty(a,Symbol.iterator,{value:()=>{touched++;throw Error('iterator ran')}});
 return[a,b,()=>assert.equal(touched,0)];
},true,(a,b,assertion)=>assertion());
run('poisoned species unused',()=>{
 let touched=0;class Hostile extends Array{};
 Object.defineProperty(Hostile,Symbol.species,{get(){touched++;throw Error('species')}})
 const a=new Hostile();a.push('a','b');return[a,['a','b'],()=>assert.equal(touched,0)];
},true,(a,b,assertion)=>assertion());
run('proxy descriptor throws closed',()=>{
 let called=0;const a=new Proxy(['a'],{getOwnPropertyDescriptor(){called++;throw Error('untrusted descriptor')}});
 return[a,['a'],()=>assert.ok(called>0)];
},false,(a,b,assertion)=>assertion());
run('proxy get trap not used',()=>{
 let reads=0;const a=new Proxy(['a','b'],{get(){reads++;throw Error('untrusted get')}});
 return[a,['a','b'],()=>assert.equal(reads,0)];
},true,(a,b,assertion)=>assertion());
run('proxy key substitution rejected',()=>{
 const a=new Proxy(['a','b'],{getOwnPropertyDescriptor(target,key){
 const desc=Reflect.getOwnPropertyDescriptor(target,key);
 if(key==='1')return {...desc,value:'foreign'};
 return desc;
 }});
 return[a,['a','b']];
},false);
run('array with nonenumerable index still compared',()=>{
 const a=['a','b'];Object.defineProperty(a,1,{value:'b',enumerable:false,writable:true,configurable:true});
 return[a,['a','b']];
},true);
run('constructor overridden still compares',()=>{
 const a=['a'],b=['a'];a.constructor=()=>{throw Error('constructor used')};
 return[a,b];
},true);
run('trailing extra enumerable key ignored without executing getter',()=>{
 const a=['a'];Object.defineProperty(a,'extra',{get(){throw Error('extra getter touched')},enumerable:true});
 return[a,['a']];
},true);
run('empty queue with custom iterator safe',()=>{
 const a=[];a[Symbol.iterator]=()=>{throw Error('iteration')};return[a,[]]
},true);
run('same slot object references compared by identity',()=>{
 const obj={message:'a'};return[[obj],[obj]];
},true);
run('different object identity rejected',()=>[[{message:'a'}],[{message:'a'}]],false);
run('nonstring equivalent boolean vs number rejected',()=>[[false],[0]],false);
run('null versus undefined slot rejected',()=>[[null],[undefined]],false);
run('changed duplicate ordinal rejected',()=>[['a','b','a'],['a','a','b']],false);
run('queue same id but extra tail rejected',()=>[['a','b'],['a','b','c']],false);
run('inherited first element absent rejected',()=>{
 const a=Array(1);Object.setPrototypeOf(a,Object.assign(Object.create(Array.prototype),{'0':'a'}));
 return[a,['a']];
},false);
run('getter on prototype never used',()=>{
 const proto=Object.create(Array.prototype);Object.defineProperty(proto,'0',{get(){throw Error('prototype getter')}})
 const a=Array(1);Object.setPrototypeOf(a,proto);
 return[a,['a']];
},false);
console.log(JSON.stringify({schema:'skipeon-source-exact-canonical-prompt-owner-adversarial-v1',
 sourceFunctionSHA256:createHash('sha256').update(canonical).digest('hex'),
 total:cases.length,allPassed:true,physicalSends:0,releaseAuthority:false,cases}));
