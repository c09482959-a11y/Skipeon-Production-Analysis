'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const baseline=fs.readFileSync(path.join(root,'tests/qa1661-parent-ts.log'),'utf8');
const candidate=fs.readFileSync(path.join(root,'tests/qa1661-candidate-ts.log'),'utf8');
function errors(s){
 const counts=new Map();
 for(const m of s.matchAll(/: error (TS\d+): ([^\r\n]+)/g)){
  const name=m[1]+' '+m[2].trim();
  counts.set(name,(counts.get(name)||0)+1);
 }
 return counts;
}
const a=errors(baseline),b=errors(candidate);
const total=c=>[...c.values()].reduce((s,n)=>s+n,0);
let newCount=0,missingCount=0;
const added=[];
for(const [k,n] of b)if(n>(a.get(k)||0)){
 const extra=n-(a.get(k)||0);newCount+=extra;added.push([extra,k]);
}
for(const [k,n] of a)if(n>(b.get(k)||0))missingCount+=n-(b.get(k)||0);
const report={
 schema:'QA1661_TS7_ZERO_NEW_G16_OWNER_HARDENING_v1',
 previousExactSource:'C1C4DDB9883220F4EA525809A05DE7AE3E3950E1C6973E3191D8405531725BE9',
 candidateExactSource:'30E98410DA57A487612FDA8CD34D24F0835C55FC3703595585F70FAE2597F6DD',
 previousDiagnostics:total(a),candidateDiagnostics:total(b),
 newDiagnosticMessages:newCount,removedDiagnosticMessages:missingCount,
 newExamples:added.slice(0,8),waivers:0,
 strictGatePass:total(b)===0,release:'BLOCKED'
};
console.log('QA1661_IMMUTABLE_TYPE_NONREGRESSION '+JSON.stringify(report));
assert.equal(total(a),2129,'Changed QA1660B baseline diagnostics');
assert.equal(total(b),2129,'QA1661 new diagnostics changed baseline');
assert.equal(newCount,0,'New strict typing diagnostic introduced');
assert.equal(missingCount,0,'Unexpected strict typing diagnostic disappearance');
