'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const before=fs.readFileSync(path.join(root,'tests/qa1660b-parent-ts.log'),'utf8');
const after=fs.readFileSync(path.join(root,'tests/qa1660b-candidate-ts.log'),'utf8');
const rx=/: error (TS\d+): ([^\r\n]+)/g;
function count(s){
 const out=new Map();
 for(const m of s.matchAll(rx)){
  const sig=m[1]+' '+m[2].trim();
  out.set(sig,(out.get(sig)||0)+1);
 }
 return out;
}
const base=count(before),candidate=count(after);
const size=x=>[...x.values()].reduce((a,b)=>a+b,0);
let novel=0,removed=0;
for(const [k,n] of candidate)novel+=Math.max(0,n-(base.get(k)||0));
for(const [k,n] of base)removed+=Math.max(0,n-(candidate.get(k)||0));
assert.equal(size(base),2151,'Unexpected QA1659 strict diagnostic population');
assert.equal(size(candidate),2129,'QA1660B strict diagnostic population changed');
assert.equal(novel,0,'New or returned diagnostic identity');
assert.equal(removed,22,'Expected exactly 22 closed strict diagnostics');
console.log('QA1660B_HOSTED_IMMUTABLE_TYPING_DELTA '+JSON.stringify({
 baseline:2151,candidate:2129,closed:22,new:0,
 exclusions:0,waivers:0,
 status:'TYPING_PROGRESS_ONLY',
 mandatoryStrictGate:'FAIL_UNTIL_ZERO',release:'BLOCKED'
}));
