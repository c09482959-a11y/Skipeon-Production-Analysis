'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const crypto=require('node:crypto');
const child=require('node:child_process');
const src=path.resolve(__dirname,'../../application/background.js');
const test=path.join(__dirname,'qa1649_history_postawait_source_bound.cjs');
const original=fs.readFileSync(src,'utf8');
const SHA='05A366014F40B5F60AFB2849CACE5A9A7BD1F118F17D9E4B31D15A1377357159';
const sha=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
assert.equal(sha(original),SHA);
const mutants=[
 ['history-json-recheck',` try{
  if(JSON.stringify(s.unresolvedSubmissions)!==before.unresolvedProof||
     JSON.stringify(s.recentOccurrenceReceipts)!==before.recentProof||
     JSON.stringify(p)!==before.nativeProof)
    return null;
 }catch{return null;}`,` try{
  if(JSON.stringify(p)!==before.nativeProof)
    return null;
 }catch{return null;}`],
 ['repeat-sequence-content',` for(let index=0;index<before.repeatMessages.length;index++){
  if(!Object.hasOwn(s.repeatSequence,index)||
     s.repeatSequence[index]!==before.repeatMessages[index])return null;
 }`,` // mutant: repeat-sequence content no longer rechecked`],
 ['postawait-review-hold',`  (s.requiresReview!=null&&s.requiresReview!==false)||`,`  false||`]
];
const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'skipeon-qa1647-mut-'));
const results=[];
try{
 for(const [index,[name,needle,replace]] of mutants.entries()){
  assert.equal(original.split(needle).length-1,1,'Mutation site drift '+name);
  const mutated=original.replace(needle,replace);
  const candidate=path.join(temporary,index+'-background.js');
  fs.writeFileSync(candidate,mutated);
  const r=child.spawnSync(process.execPath,[test,candidate,'green'],{
   encoding:'utf8',windowsHide:true,timeout:20000});
  assert.equal(r.error,undefined,'Unexpected runner error '+name);
  assert.notEqual(r.status,0,'Unsafe mutation survived '+name);
  assert.match(r.stderr,/Stale evidence admitted|All history mutation cases must reject/,
   'Behavioral failure required, not a provenance failure '+name);
  results.push({name,killed:true,mutantSourceSHA256:sha(mutated)});
 }
}finally{fs.rmSync(temporary,{recursive:true,force:true});}
assert.equal(sha(fs.readFileSync(src)),SHA);
console.log('QA1647_EVIDENCE_MUTATIONS_KILLED '+JSON.stringify({
 sourceSHA256:SHA,mutantsKilled:results.length,total:mutants.length,
 originalRegressionUnchanged:true,temporaryOnly:true,physicalSends:0,
 release:'BLOCKED',results
}));
