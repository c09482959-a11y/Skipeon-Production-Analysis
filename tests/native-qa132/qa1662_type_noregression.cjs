'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const prior=fs.readFileSync(path.join(root,'tests/qa1662-parent-ts.log'),'utf8');
const now=fs.readFileSync(path.join(root,'tests/qa1662-candidate-ts.log'),'utf8');
const read=s=>{
 const c=new Map();
 for(const m of s.matchAll(/: error (TS\d+): ([^\r\n]+)/g)){
  const k=m[1]+' '+m[2].trim();
  c.set(k,(c.get(k)||0)+1);
 }
 return c;
};
const a=read(prior),b=read(now),total=m=>[...m.values()].reduce((v,n)=>v+n,0);
const added=[...b].filter(([k,n])=>n>(a.get(k)||0));
const removed=[...a].filter(([k,n])=>n>(b.get(k)||0));
const newCount=added.reduce((v,[k,n])=>v+n-(a.get(k)||0),0);
const oldCount=removed.reduce((v,[k,n])=>v+n-(b.get(k)||0),0);
const output={
 schema:'QA1662_TS7_UNCHANGED_DIAGNOSTIC_POPULATION',
 parentSHA256:'30E98410DA57A487612FDA8CD34D24F0835C55FC3703595585F70FAE2597F6DD',
 candidateSHA256:'C984E627C9242D6AC2E1C3FAD7225A27175AD5F9B81C3F0EE18C6A8FAA7B9151',
 parentCount:total(a),candidateCount:total(b),added:newCount,removed:oldCount,
 mandatoryTypeGatePass:total(b)===0,waivers:0,release:'BLOCKED'};
console.log('QA1662_STRICT_TYPE_NO_REGRESSION '+JSON.stringify(output));
assert.equal(output.parentCount,2129,'Unexpected immutable QA1661 diagnostic population');
assert.equal(output.candidateCount,2129,'QA1662 static count regressed');
assert.equal(newCount,0,'New type error message introduced');
assert.equal(oldCount,0,'Unexpected missing reference diagnostic');
