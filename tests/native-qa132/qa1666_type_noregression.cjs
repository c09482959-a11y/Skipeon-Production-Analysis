'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../..');
const prior=fs.readFileSync(path.join(root,'tests/qa1666-parent-ts.log'),'utf8');
const current=fs.readFileSync(path.join(root,'tests/qa1666-candidate-ts.log'),'utf8');
function parse(text){
 const items=new Map();
 for(const m of text.matchAll(/: error (TS\d+): ([^\r\n]+)/g)){
  const key=m[1]+' '+m[2].trim();
  items.set(key,(items.get(key)||0)+1);
 }
 return items;
}
const a=parse(prior),b=parse(current),total=m=>[...m.values()].reduce((v,n)=>v+n,0);
const novel=[...b].reduce((v,[key,n])=>v+Math.max(0,n-(a.get(key)||0)),0);
const lost=[...a].reduce((v,[key,n])=>v+Math.max(0,n-(b.get(key)||0)),0);
const report={
 schema:'QA1666_STRICT_TS7_EXACT_SOURCE_NO_REGRESSION_v1',
 parentSHA256:'20D387D2E7D3BC5B64A34F30E3C4FC5355BC7BF6B63F204FE5396BDF2205C5D1',
 candidateSHA256:'F29B2E0D28F5A462CD71F85FE5FFFC115B5223284E5E33986775DCA87649B5D4',
 baselineDiagnostics:total(a),candidateDiagnostics:total(b),
 newlyIntroducedDiagnosticMessages:novel,removedDiagnosticMessages:lost,
 strictGatePass:total(b)===0,waivers:0,release:'BLOCKED'
};
console.log('QA1666_INDEPENDENT_STRICT_TYPE_IDENTITY '+JSON.stringify(report));
assert.equal(report.baselineDiagnostics,2129);
assert.equal(report.candidateDiagnostics,2129);
assert.equal(novel,0,'Added static diagnostic');
assert.equal(lost,0,'Unexpected static diagnostic disappearance');
