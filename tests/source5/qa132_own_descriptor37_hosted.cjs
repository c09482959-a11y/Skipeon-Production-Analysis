'use strict';
const {stripTypedSendChangesFromHistoricalMutation}=require('./qa_v4_reconstitute_previous_immutable_source.cjs');
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const [lane]=process.argv.slice(2);
const freshPath=require('node:path').resolve('application','background.js');
assert(['PRIMARY','IDENTICAL'].includes(lane));
const sha=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
const {restoreQA132Suffix}=require('./qa_suffix_predecessor_reconstruct.cjs');
const {restoreUpdateFence}=require('./qa_update_fence_predecessor_reconstruct.cjs');
const {restoreSubmissionBaseline}=require('./qa_submission_baseline_predecessor_reconstruct.cjs');
const {restoreCycleOwnData}=require('./qa_cycle_own_data_predecessor_reconstruct.cjs');
const {restoreRenderedOwnData}=require('./qa_rendered_own_data_predecessor_reconstruct.cjs');
const {restoreSubmissionSnapshot}=require('./qa_submission_snapshot_predecessor_reconstruct.cjs');
const candidate=fs.readFileSync(freshPath,'utf8');
assert.equal(sha(candidate),'DC90C9D40DAF782C53F93C2862461893F47D28B5CE479A16F2F933ED1AF1C0D0',
 'CURRENT_CANDIDATE_SHA');
let fresh=restoreQA132Suffix(restoreUpdateFence(restoreSubmissionBaseline(restoreSubmissionSnapshot(restoreRenderedOwnData(restoreCycleOwnData(candidate))))));
fresh=stripTypedSendChangesFromHistoricalMutation(fresh);
const historicalUnsafeBlock="function denseStrings(xs){\n return Array.isArray(xs)&&xs.length>0&&Array.from(xs).every(\n  (v,i)=>Object.hasOwn(xs,i)&&typeof v==='string'&&v.length>0);\n}\n/** @param {unknown} a @param {unknown} b */\nfunction safeEqual(a,b){\n return Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&\n Array.from(a).every((v,i)=>Object.hasOwn(a,i)&&Object.hasOwn(b,i)&&v===b[i]);\n}\n";
const currentExactBlock="function denseStrings(xs){\n  // QA132 owner admission must inspect only OWN queue data. A custom\n  // iterator can yield a valid-looking prompt for a different/null slot,\n  // and an accessor can execute attacker-controlled code at admission.\n  if(!Array.isArray(xs)||xs.length===0)return false;\n  try{\n    for(let i=0;i<xs.length;i++){\n      const slot=Object.getOwnPropertyDescriptor(xs,i);\n      if(!slot||!Object.hasOwn(slot,'value')||\n         typeof slot.value!=='string'||slot.value.length===0)return false;\n    }\n  }catch{return false;}\n  return true;\n }\n/** @param {unknown} a @param {unknown} b */\nfunction safeEqual(a,b){\n  if(!Array.isArray(a)||!Array.isArray(b)||a.length!==b.length)return false;\n  try{\n    for(let i=0;i<a.length;i++){\n      const left=Object.getOwnPropertyDescriptor(a,i);\n      const right=Object.getOwnPropertyDescriptor(b,i);\n      if(!left||!right||\n         !Object.hasOwn(left,'value')||!Object.hasOwn(right,'value')||\n         left.value!==right.value)return false;\n    }\n  }catch{return false;}\n  return true;\n }\n";
const start=fresh.indexOf('function denseStrings(xs){');
const end=fresh.indexOf('/**',fresh.indexOf('function safeEqual(a,b){',start));
assert(start>0&&end>start);
assert.equal(fresh.slice(start,end),currentExactBlock,'QA132_HELPER_FUNCTION_EXACTNESS');
const old=fresh.slice(0,start)+historicalUnsafeBlock+fresh.slice(end);
assert.equal(sha(extract(old)),"A3CFFF435A82CFD31F6B59786489A2BFA784B6FC1F5AD677EF0BBE0909D5D755",'EXACT_UNSAFE_PREDECESSOR_HELPERS');
assert.equal(old.slice(0,start),fresh.slice(0,start));
assert.equal(old.slice(start+historicalUnsafeBlock.length),fresh.slice(end));
assert.equal(sha(fresh),'983656E549EBA732D1A7B2C20A9CCC1A170C7C5E62A58CEC5F64194B2A2FDD35');
assert.equal(sha(extract(old)),'A3CFFF435A82CFD31F6B59786489A2BFA784B6FC1F5AD677EF0BBE0909D5D755');
function extract(src) {
 const a=src.indexOf('function denseStrings(xs){');
 const b=src.indexOf('/**',src.indexOf('function safeEqual(a,b){',a)+1);
 assert(a>0&&b>a);
 return src.slice(a,b);
}
const current=vm.createContext({}),historical=vm.createContext({});
vm.runInContext(extract(fresh),current);vm.runInContext(extract(old),historical);
const results=[];function check(name,fn){fn();results.push(name);}
check('dense accepts ordinary own strings',()=>assert.equal(current.denseStrings(['a','b']),true));
check('dense accepts duplicate own strings',()=>assert.equal(current.denseStrings(['same','same']),true));
check('dense accepts nonenumerable own string',()=>{
 const a=['a','b'];Object.defineProperty(a,1,{enumerable:false,value:'b'});
 assert.equal(current.denseStrings(a),true);
});
check('dense preserves empty-array rejection',()=>assert.equal(current.denseStrings([]),false));
check('dense rejects null',()=>assert.equal(current.denseStrings(null),false));
check('dense rejects nonarray',()=>assert.equal(current.denseStrings('a'),false));
check('dense rejects numeric prompt',()=>assert.equal(current.denseStrings(['a',4]),false));
check('dense rejects null prompt',()=>assert.equal(current.denseStrings(['a',null]),false));
check('dense rejects empty prompt',()=>assert.equal(current.denseStrings(['']),false));
check('dense preserves whitespace nonempty semantics',()=>assert.equal(current.denseStrings([' ']),true));
check('dense allows Unicode source',()=>assert.equal(current.denseStrings(['É','漢字🙂']),true));
check('dense rejects sparse ordinal',()=>assert.equal(current.denseStrings(['a',,'c']),false));
check('dense rejects prototype-supplied missing ordinal',()=>{
 const a=['a'];a.length=2;Object.setPrototypeOf(a,Object.create(Array.prototype,{1:{value:'b'}}));
 assert.equal(current.denseStrings(a),false);
});
check('dense defeats forged iterator for null prompt',()=>{
 const a=[null];a[Symbol.iterator]=function*(){yield 'FORGED'};
 assert.equal(historical.denseStrings(a),true,'historical must be vulnerable');
 assert.equal(current.denseStrings(a),false);
});
check('dense ignores throwing custom iterator on legitimate own prompts',()=>{
 const a=['real'];let calls=0;a[Symbol.iterator]=()=>{calls++;throw Error('unsafe iterator')};
 assert.equal(current.denseStrings(a),true);assert.equal(calls,0);
});
check('dense denies own getter without execution',()=>{
 const a=['safe'];let calls=0;Object.defineProperty(a,0,{get(){calls++;return 'safe'},configurable:true});
 assert.equal(historical.denseStrings(a),true);assert.ok(calls>0);
 calls=0;assert.equal(current.denseStrings(a),false);assert.equal(calls,0);
});
check('dense denies throwing accessor without executing it',()=>{
 const a=['safe'];let calls=0;Object.defineProperty(a,0,{get(){calls++;throw Error('unsafe')},configurable:true});
 assert.equal(current.denseStrings(a),false);assert.equal(calls,0);
});
check('dense fails closed if proxy own-descriptor trap throws',()=>{
 const a=new Proxy(['safe'],{getOwnPropertyDescriptor(){throw Error('unsafe descriptor')}});
 assert.equal(current.denseStrings(a),false);
});
check('equal accepts identical arrays',()=>assert.equal(current.safeEqual(['a','b'],['a','b']),true));
check('equal accepts empty pair as legacy',()=>assert.equal(current.safeEqual([],[]),true));
check('equal accepts duplicate own occurrences',()=>assert.equal(current.safeEqual(['x','x'],['x','x']),true));
check('equal rejects different data',()=>assert.equal(current.safeEqual(['one'],['two']),false));
check('equal rejects length mismatch',()=>assert.equal(current.safeEqual(['a'],['a','b']),false));
check('equal rejects nonarrays',()=>assert.equal(current.safeEqual('a',['a']),false));
check('equal rejects hole in left queue',()=>assert.equal(current.safeEqual(['a',,'c'],['a','b','c']),false));
check('equal rejects hole in right queue',()=>assert.equal(current.safeEqual(['a','b'],['a',,]),false));
check('equal rejects inherited right ordinal',()=>{
 const b=['a'];b.length=2;Object.setPrototypeOf(b,Object.create(Array.prototype,{1:{value:'b'}}));
 assert.equal(current.safeEqual(['a','b'],b),false);
});
check('equal defeats forged custom iterator across differing arrays',()=>{
 const a=['BAD'];a[Symbol.iterator]=function*(){yield 'GOOD'};
 assert.equal(historical.safeEqual(a,['GOOD']),true,'historical iterator must spoof equality');
 assert.equal(current.safeEqual(a,['GOOD']),false);
});
check('equal ignores throwing iterator for honest arrays',()=>{
 const a=['a'];let calls=0;a[Symbol.iterator]=()=>{calls++;throw Error('unsafe iterator')};
 assert.equal(current.safeEqual(a,['a']),true);assert.equal(calls,0);
});
check('equal refuses own getter without invocation',()=>{
 const a=['a'];let calls=0;Object.defineProperty(a,0,{get(){calls++;return 'a'},configurable:true});
 assert.equal(historical.safeEqual(a,['a']),true);assert.ok(calls>0);
 calls=0;assert.equal(current.safeEqual(a,['a']),false);assert.equal(calls,0);
});
check('equal refuses right-hand getter without invocation',()=>{
 const b=['a'];let calls=0;Object.defineProperty(b,0,{get(){calls++;return 'a'},configurable:true});
 assert.equal(current.safeEqual(['a'],b),false);assert.equal(calls,0);
});
check('equal refuses throwing descriptor proxy',()=>{
 const a=new Proxy(['a'],{getOwnPropertyDescriptor(){throw Error('unsafe')}});
 assert.equal(current.safeEqual(a,['a']),false);
});
check('equal preserves strict inequality for NaN',()=>assert.equal(current.safeEqual([NaN],[NaN]),false));
check('equal preserves strict equality for signed zeros',()=>assert.equal(current.safeEqual([0],[-0]),true));
check('equal accepts nonenumerable own equal values',()=>{
 const a=['a'];Object.defineProperty(a,0,{enumerable:false,value:'a'});
 assert.equal(current.safeEqual(a,['a']),true);
});
check('equal checks value on opposite right, not left duplicate',()=>assert.equal(current.safeEqual(['a','a'],['a','b']),false));
check('equal denies original sparse source with prototype supplied',()=>{
 const a=['a'];a.length=2;Object.setPrototypeOf(a,Object.create(Array.prototype,{1:{value:'b'}}));
 assert.equal(current.safeEqual(a,['a','b']),false);
});
assert.equal(results.length,37);
console.log(JSON.stringify({lane,passed:results.length,mutants:["custom iterator false string","custom iterator queue equality","own getter queue admission","own getter equality"],
 candidateSHA256:sha(fresh),authenticatedSends:0,installedWrites:0,releaseAuthority:false}));
