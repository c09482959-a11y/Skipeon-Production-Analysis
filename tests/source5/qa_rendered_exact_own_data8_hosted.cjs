
'use strict';
const {stripTypedSendChangesFromHistoricalMutation}=require('./qa_v4_reconstitute_previous_immutable_source.cjs');
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const path=require('node:path');
const currentPath=path.resolve('application','background.js');
const {restoreCycleOwnData}=require('./qa_cycle_own_data_predecessor_reconstruct.cjs');
let beforeText=require('./qa_rendered_own_data_predecessor_reconstruct.cjs').restoreRenderedOwnData(restoreCycleOwnData(fs.readFileSync(currentPath,'utf8')));
const lane=process.argv[2];
assert(['PRIMARY','IDENTICAL'].includes(lane));
const crypto=require('node:crypto');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
beforeText=stripTypedSendChangesFromHistoricalMutation(beforeText);
assert.equal(sha(beforeText),'D0C914BF7536278BE8FC5A5876A5AC02CD7E17C55C638D8E0E5DA07B63711B53');
assert.equal(sha(fs.readFileSync(currentPath,'utf8')),'DC90C9D40DAF782C53F93C2862461893F47D28B5CE479A16F2F933ED1AF1C0D0');
const get=(s)=>{
 const a=s.indexOf('function exactRenderedUserTextMatches(');
 const b=s.indexOf('// Only a negative classification',a);
 assert(a>=0&&b>a);
 const c=vm.createContext({});
 vm.runInContext(s.slice(a,b),c);
 return c.exactRenderedUserTextMatches;
};
const before=get(beforeText),after=get(fs.readFileSync(currentPath,'utf8')),checks=[];
function test(name,fn){fn();checks.push(name);}
const snapshot=()=>({href:'https://chatgpt.com/c/a',userExactTextVariants:[['Q']],userTexts:['Q'],userTurnStableKeys:['turn-1'],latestUserTurnKey:'turn-1',userStrictRenderText:['Q']});
test('real original exact text remains a positive',()=>{
 const x=snapshot();x.userExactTextVariants=[['P']];
 assert.equal(before(x,0,'P'),true);assert.equal(after(x,0,'P'),true);
});
test('real mismatch remains negative',()=>{
 const x=snapshot();assert.equal(before(x,0,'P'),false);assert.equal(after(x,0,'P'),false);
});
test('custom .some must not invent a user acknowledgement',()=>{
 const x=snapshot();x.userExactTextVariants[0].some=()=>true;
 assert.equal(before(x,0,'P'),true);assert.equal(after(x,0,'P'),false);
});
test('array-index accessor must not invent a user acknowledgement',()=>{
 const x=snapshot();
 Object.defineProperty(x.userExactTextVariants[0],0,{configurable:true,enumerable:true,get(){return 'P';}});
 assert.equal(before(x,0,'P'),true);assert.equal(after(x,0,'P'),false);
});
test('sparse raw candidates must not supply a positive',()=>{
 const x=snapshot();const arr=new Array(1);arr.some=()=>true;x.userExactTextVariants=[arr];
 assert.equal(before(x,0,'P'),true);assert.equal(after(x,0,'P'),false);
});
test('legitimate trailing-LF receipt preserves rendered loss',()=>{
 const x=snapshot();x.userExactTextVariants=[['P']];x.userStrictRenderText=['P'];
 const rec={renderTransform:'TRAILING_LF_OMITTED_V1',target:'https://chatgpt.com/c/a',key:'turn-1'};
 assert.equal(before(x,0,'P\n',rec),true);assert.equal(after(x,0,'P\n',rec),true);
});
test('custom .includes must not fabricate trailing-LF proof',()=>{
 const x=snapshot();x.userExactTextVariants=[['wrong']];
 x.userExactTextVariants[0].includes=()=>true;x.userStrictRenderText=['P'];
 const rec={renderTransform:'TRAILING_LF_OMITTED_V1',target:'https://chatgpt.com/c/a',key:'turn-1'};
 assert.equal(before(x,0,'P\n',rec),true);assert.equal(after(x,0,'P\n',rec),false);
});
test('legacy observer without raw variants remains compatible',()=>{
 const x={userTexts:['P']};
 assert.equal(before(x,0,'P'),true);assert.equal(after(x,0,'P'),true);
});
console.log(JSON.stringify({lane,cases:checks.length,names:checks,sourceExact:true,physicalSends:0,releaseAuthority:false}));
