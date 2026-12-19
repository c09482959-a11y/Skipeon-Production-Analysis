'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../..');
const old=fs.readFileSync(path.join(root,'tests/qa1663-parent-ts.log'),'utf8');
const newer=fs.readFileSync(path.join(root,'tests/qa1663-candidate-ts.log'),'utf8');
function count(text){
 const m=new Map();
 for(const x of text.matchAll(/: error (TS\d+): ([^\r\n]+)/g)){
  const k=x[1]+' '+x[2].trim();
  m.set(k,(m.get(k)||0)+1);
 }
 return m;
}
const a=count(old),b=count(newer);
const total=c=>[...c.values()].reduce((n,v)=>n+v,0);
let added=0,removed=0;
for(const [k,n] of b)added+=Math.max(0,n-(a.get(k)||0));
for(const [k,n] of a)removed+=Math.max(0,n-(b.get(k)||0));
const report={schema:'QA1663_ZERO_NEW_TS7_EXACT_SOURCE_V1',
 previousSHA256:'C984E627C9242D6AC2E1C3FAD7225A27175AD5F9B81C3F0EE18C6A8FAA7B9151',
 currentSHA256:'349D109F9CFD4C79D40E2F80E3ED13F33CEE1078642F900A5D79C678FB504CC3',
 before:total(a),after:total(b),newIdentities:added,removedIdentities:removed,
 waivers:0,fullStrictTypeGatePass:total(b)===0,release:'BLOCKED'};
console.log('QA1663_TS7_EXACT_SOURCE_NO_REGRESSION '+JSON.stringify(report));
assert.equal(report.before,2129);
assert.equal(report.after,2129);
assert.equal(report.newIdentities,0);
assert.equal(report.removedIdentities,0);
