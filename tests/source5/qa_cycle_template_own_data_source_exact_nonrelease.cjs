'use strict';
const fs=require('node:fs');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const crypto=require('node:crypto');
const oldSource="function validContinuousCycle(state) {\n    return Boolean(\n        state && state.repeatContinuously === true &&\n        Array.isArray(state.repeatSequence) &&\n        state.repeatSequence.length > 0 &&\n        // Array.every skips sparse holes. Check every position in the\n        // admitted cycle, including a missing (unassigned) command.\n        Array.from(state.repeatSequence).every((message) =>\n            typeof message === 'string' && message.trim().length > 0\n        )\n    );\n}";
const newSource=fs.readFileSync(require('node:path').resolve('application','background.js'),'utf8');
const oldSHA='58A3AD35D2A2F410BFB4F38437C4872CE8070B0FE03ACD2093D03B9200C0CA3A',newSHA='330505C3F915305E057BA8EA1EB744564358048129C2E2E07C4263C04AC90CB7';
const sha=s=>crypto.createHash('sha256').update(s).digest('hex').toUpperCase();
assert.equal(sha(newSource),newSHA);
const start=newSource.indexOf('function validContinuousCycle(state) {');
const end=newSource.indexOf('\n}\n\n// Legacy active queues',start)+2;
assert(start>=0&&end>start);
const current=newSource.slice(start,end);
const compile=s=>vm.runInNewContext(s+'\nvalidContinuousCycle;',{
  Array,Object,Number,String,Boolean,RegExp
});
const original=compile(oldSource);
const fixed=compile(current);
const cases=[];
const test=(name,value,expected,before)=> {
 let prior,actual;
 try {prior=original(value);}catch {prior='THREW';}
 try {actual=fixed(value);}catch {actual='THREW';}
 cases.push({name,prior,actual,expected});
 assert.equal(actual,expected,name);
 if(before!==undefined)assert.equal(prior,before,name+' old proof');
};
const state=seq=>({repeatContinuously:true,repeatSequence:seq});
test('dense 36 legitimate prompts',state(Array.from({length:36},(_,i)=>'Prompt '+i)),true,true);
test('non-repeating state', {repeatContinuously:false,repeatSequence:['A']},false,false);
test('empty repeat template',state([]),false,false);
test('blank value',state(['A','   ']),false,false);
const sparse=new Array(2);sparse[Symbol.iterator]=function*(){yield 'A';yield 'B';};
test('sparse iterable fabricates commands',state(sparse),false,true);
const accessor=['A','B'];Object.defineProperty(accessor,'1',{get(){return 'B'},enumerable:true});
test('accessor-backed prompt',state(accessor),false,true);
const sparseInherited=new Array(1);Object.setPrototypeOf(sparseInherited,Object.assign(Object.create(Array.prototype),{'0':'A'}));
test('inherited prompt index',state(sparseInherited),false,true);
let iteratorCalls=0;
const overridden=['A'];overridden[Symbol.iterator]=function*(){iteratorCalls++;yield 'A';};
test('custom iterator does not run during new validation',state(overridden),true,true);
assert.equal(iteratorCalls,1,'Only old validator may invoke custom iterator');
const hostile=new Array(8193);
test('hostile huge sparse length fails closed',state(hostile),false,false);
const bad=state(['A']);Object.defineProperty(bad,'repeatSequence',{get(){return ['A']}});
test('accessor-backed template field fails closed',bad,false,true);
const badProxy=new Proxy(['A'],{ownKeys(){throw Error('hostile descriptor')}});
test('throwing descriptor Proxy fails closed',state(badProxy),false,true);
// Early length-cap checks must not enumerate millions of descriptor keys.
for (const n of [8193,2000000]) {
  let ownKeysCalls=0;
  const tooLarge=new Proxy(new Array(n),{
    ownKeys(){ownKeysCalls++;throw Error('unbounded descriptor enumeration');}
  });
  const got=fixed({repeatContinuously:true,repeatSequence:tooLarge});
  assert.equal(got,false,'Oversized array must fail closed');
  assert.equal(ownKeysCalls,0,'Oversized array must be rejected BEFORE ownKeys');
  cases.push({name:'early bounded descriptor size '+n,prior:'NOT_RUN_INTENTIONALLY_UNBOUNDED',actual:got,expected:false});
}
console.log(JSON.stringify({testCount:cases.length,passes:cases.length,
  originalAcceptedUnsafe:cases.filter(x=>x.prior===true&&x.actual===false).map(x=>x.name),
  sourceSHA256:newSHA,originalSourceSHA256:oldSHA,cases}));
