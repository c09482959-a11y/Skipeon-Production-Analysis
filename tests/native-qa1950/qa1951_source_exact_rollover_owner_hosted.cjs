'use strict';
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const [oldFile,newFile,out]=process.argv.slice(2);
const oldBytes=fs.readFileSync(oldFile),newBytes=fs.readFileSync(newFile),a=oldBytes.toString('utf8'),b=newBytes.toString('utf8');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
const begin='function rolloverExactOwnerFence(state) {',end='// Shared exact-owner commit-before-publish';
assert.equal(sha(extract(a)),'197D4902F750079325700E44A489E1A4DD49D0625CB9E9D26113D0D133979A14','Previous exact rollover owner code mismatch');
assert.equal(sha(newBytes),'0887461204465E872AEEA8A2DF5B15A122B5F29F3296D8CFE63DE101E2B41F34');
function extract(s){assert.equal(s.split(begin).length,2);const i=s.indexOf(begin),j=s.indexOf(end,i);assert.ok(j>i);return s.slice(i,j);}
const old=extract(a),patched=extract(b);
assert.equal(sha(extract(b)),'1E185F331F77C6577A4AD821B7D18F2E0F4120AE6E00E7B85FB7BAF29493E9EA','New exact rollover owner function mismatch');
function evaluator(code){const context={recoveryOwnerFence:()=>()=>true,structuredClone};return vm.runInNewContext(code+'\nrolloverExactOwnerFence;',context,{timeout:4000});}
const original=evaluator(old),fixed=evaluator(patched);
const mk=(name,initial,mutate,expected,validInitially=true)=>({name,initial,mutate,expected,validInitially});
const cases=[
mk('null_to_undefined',{ack:null},r=>{r.ack=undefined},false),
mk('undefined_to_null',{ack:undefined},r=>{r.ack=null},false,false),
mk('NaN_to_null',{attempt:NaN},r=>{r.attempt=null},false,false),
mk('null_to_Infinity',{attempt:null},r=>{r.attempt=Infinity},false),
mk('positive_zero_to_negative_zero',{attempt:0},r=>{r.attempt=-0},false),
mk('add_new_undefined_security_field',{reason:'UNACKNOWLEDGED_SEND_NO_TURN'},r=>{r.unknownStopProof=undefined},false),
mk('delete_existing_undefined_field',{reason:'UNACKNOWLEDGED_SEND_NO_TURN',staleGuard:undefined},r=>{delete r.staleGuard},false,false),
mk('nested_undefined_to_null',{owner:{receipt:undefined}},r=>{r.owner.receipt=null},false,false),
mk('nested_null_to_nonfinite',{owner:{receipt:null}},r=>{r.owner.receipt=NaN},false),
mk('valid_no_change',{reason:'UNACKNOWLEDGED_SEND_NO_TURN',nonce:'abc',queueSHA256:'valid',newTabId:123,requestedAt:1923},r=>{},true),
mk('valid_nested_object_same',{reason:'UNACKNOWLEDGED_SEND_NO_TURN',owner:{phase:'STOPPED',count:3},queue:[1,2,3]},r=>{},true),
mk('valid_array_same',{queue:['a','b','c']},r=>{},true),
mk('different_string',{reason:'UNACKNOWLEDGED_SEND_NO_TURN'},r=>{r.reason='OTHER'},false),
mk('different_array_value',{queue:['a','b']},r=>{r.queue[1]='c'},false),
mk('different_array_length',{queue:['a','b']},r=>{r.queue.push('c')},false),
mk('different_nested_key',{owner:{nonce:'abc'}},r=>{r.owner.nonce='def'},false),
mk('replaced_owner_object',{queue:['a','b']},(r,s)=>{s.conversationRollover={...r}},false),
mk('key_absence',{queue:['a'],epoch:'e'},r=>{delete r.epoch},false),
mk('added_nested_unknown',{owner:{a:1}},r=>{r.owner.newReceipt=1},false),
mk('nonfinite_unchanged',{nonce:Infinity},r=>{},false,false),
mk('same_undefined_invalid',{nonce:undefined},r=>{},false,false),
mk('function_owner_uncloneable',{nonce:()=>true},r=>{},false,false)
];
let oldWrong=0;
const results=[];
for(const tc of cases){
 const obj=structuredClone===undefined?tc.initial:tc.initial;
 const state={conversationRollover:obj,status:'RUNNING'};
 const beforeOriginal=original(state),beforeFixed=fixed(state);
 let oldBefore=false,newBefore=false,oldAfter=false,newAfter=false;
 try{oldBefore=beforeOriginal();}catch{}
 try{newBefore=beforeFixed();}catch{}
 tc.mutate(obj,state);
 try{oldAfter=beforeOriginal();}catch{}
 try{newAfter=beforeFixed();}catch{}
 assert.equal(newAfter,tc.expected,'QA1951 owner exact comparison failed '+tc.name);
 if(tc.validInitially)assert.equal(newBefore,true,'QA1951 must retain eligible initial valid owner '+tc.name);
 else assert.equal(newBefore,false,'QA1951 malformed initial snapshot must fail closed '+tc.name);
 oldWrong+=Number(oldAfter!==tc.expected);
 results.push({name:tc.name,expected:tc.expected,oldBefore,oldAfter,newBefore,newAfter,oldIncorrect:oldAfter!==tc.expected});
}
function rand(seed){let s=seed>>>0;return()=>{s^=s<<13;s^=s>>>17;s^=s<<5;return s>>>0;};}
const next=rand(0x1950fac1),select=n=>next()%n;
function value(depth=0){
 const k=select(depth>3?4:6);
 if(k===0)return null;
 if(k===1)return Boolean(select(2));
 if(k===2)return select(1000);
 if(k===3)return 'abc'+select(1000);
 if(k===4)return Array.from({length:select(5)},()=>value(depth+1));
 const o={};for(let i=0,n=select(4);i<n;i++)o['k'+i]=value(depth+1);return o;
}
const compare=(x,y)=>{
 if(typeof x==='number'||typeof y==='number')return typeof x==='number'&&typeof y==='number'&&Number.isFinite(x)&&Number.isFinite(y)&&Object.is(x,y);
 if(x===null||y===null)return x===y;
 if(typeof x!==typeof y)return false;
 if(typeof x==='boolean'||typeof x==='string')return x===y;
 if(typeof x!=='object')return false;
 if(Array.isArray(x)!==Array.isArray(y))return false;
 if(!Array.isArray(x)&&(Object.prototype.toString.call(x)!=='[object Object]'||Object.prototype.toString.call(y)!=='[object Object]'))return false;
 if(Array.isArray(x)&&x.length!==y.length)return false;
 const keys=Reflect.ownKeys(x);return keys.length===Reflect.ownKeys(y).length&&keys.every(k=>typeof k==='string'&&Object.hasOwn(y,k)&&compare(x[k],y[k]));
};
let generated=0;
for(let i=0;i<9500;i++){
 const originalRollover={reason:'UNACKNOWLEDGED_SEND_NO_TURN',nonce:String(select(99999)),queueSHA256:String(select(99999)),security:value()};
 const reference=structuredClone(originalRollover);
 const state={conversationRollover:originalRollover,status:'RUNNING'};
 const guard=fixed(state);
 if(i%4===1)originalRollover.security=value();
 if(i%4===2)originalRollover.extra=select(1000);
 if(i%4===3)originalRollover.queueSHA256='different-'+select(1000);
 const expected=compare(originalRollover,reference);
 assert.equal(guard(),expected,'QA1951 differential generated '+i);
 generated++;
}
const mutantPoints=[
 ['no-snapshot-validation',"sameSnapshot(state.conversationRollover, originalSnapshot)","true",cases[4]],
 ['allow-all-number-mismatch',"Number.isFinite(left) && Number.isFinite(right) &&","true &&",cases[4]],
 ['ignore-unknown-own-keys',"if (keys.length !== Reflect.ownKeys(right).length) return false;","if (false) return false;",cases[17]],
 ['skip-value-comparison',"!sameSnapshot(a[key], b[key])","false",cases[13]],
 ['skip-exact-original-reference',"state.conversationRollover === originalRollover &&","true &&",cases[16]]
];
let killed=0;
const mutations=[];
for(const [name,from,to,tc]of mutantPoints){
 assert.equal(patched.split(from).length,2,'source mutation anchor '+name);
 const mutant=evaluator(patched.replace(from,to));
 // A selected mutation must receive its own fresh unmodified owner.
 // Reusing a targeted case already mutated above could falsely kill a mutant.
 const fresh={
  'no-snapshot-validation':{owner:{attempt:0},mutate:(o,s)=>{o.attempt=-0;}},
  'allow-all-number-mismatch':{owner:{attempt:Infinity},mutate:(o,s)=>{}},
  'ignore-unknown-own-keys':{owner:{queue:['a'],epoch:'e'},mutate:(o,s)=>{delete o.epoch;}},
  'skip-value-comparison':{owner:{queue:['a','b']},mutate:(o,s)=>{o.queue[1]='c';}},
  'skip-exact-original-reference':{owner:{queue:['a','b']},mutate:(o,s)=>{s.conversationRollover={...o};}}
 }[name];
 assert.ok(fresh,'Every selected mutant requires a unique independent fixture: '+name);
 const state={conversationRollover:fresh.owner,status:'RUNNING'};
 const guard=mutant(state);
 fresh.mutate(fresh.owner,state);
 const observed=guard();
 const detected=observed!==tc.expected;
 if(detected)killed++;
 mutations.push({name,detected,observed,expected:tc.expected});
}
const record={
 schema:'skipeon-qa1951-exact-rollover-owner-structural-snapshot-targeted-random-mutant-v1',
 utc:new Date().toISOString(),baselineQA1933SHA256:'F31E9A6DF665C571F354477CC93E8FF92C11444E1B58D45E9E15E7160B5FC758',candidateQA1950SHA256:sha(newBytes),
 baselineFunctionSHA256:sha(old),candidateFunctionSHA256:sha(patched),onlyRolloverFenceFunctionChanged:true,
 targetedCases:cases.length,targetedPassed:cases.length,baselineWrongTargeted:oldWrong,
 generatedCases:generated,randomSeed:'0x1950fac1',selectedMutants:mutations.length,mutantsDetected:killed,
 mutations,observations:results,actualSends:0,liveBrowserTouched:false,productionModified:false,release:'BLOCKED_NONRELEASE'};
fs.writeFileSync(out,JSON.stringify(record,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({targetedPassed:cases.length,baselineIncorrect:oldWrong,generated,mutantsDetected:killed,mutants:mutations.length,out}));