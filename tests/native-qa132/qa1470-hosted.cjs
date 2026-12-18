 'use strict';
const fs=require('node:fs'),crypto=require('node:crypto'),cp=require('node:child_process'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const digest=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const source=path.join(root,'application/background.js');
const srcSHA='2D0A2D0DAA8A0B8265A693482D109182B817A1A30105F7E3CDD69D15D995A7A2',fixtureSHA='4420B66C00E526332864A43AD592E67B983CA005A40338ADBE7D89EA072B1F40';
assert.equal(digest(source),srcSHA,'QA1470 source hash mismatch');
const prototype=path.join(root,'tests/qa132/PRIMARY/qa1059_occurrence_owner.cjs');
let total=0;
for(const lane of ['PRIMARY','IDENTICAL']){
 const fixture=path.join(__dirname,lane,'qa1470_late_document_owner_fault_injection.cjs');
 assert.equal(digest(fixture),fixtureSHA,'QA1470 fixture was modified');
 const receipt=path.join(__dirname,'qa1470-'+lane+'.tmp.json');
 try{
  const proc=cp.spawnSync(process.execPath,[fixture,source,receipt,prototype],
    {cwd:root,windowsHide:true,encoding:'utf8',timeout:120000,maxBuffer:8*1024*1024});
  assert.equal(proc.status,0,lane+' '+(proc.stderr||'').slice(-1600));
  const r=JSON.parse(fs.readFileSync(receipt,'utf8'));
  assert.equal(r.sourceSHA256,srcSHA);
  assert.equal(r.tests,80);
  assert.equal(r.passing,80);
  assert.equal(r.failing,0);
  assert.equal(r.physicalSends,0);
  assert.equal(r.dispatchAuthorized,false);
  assert(r.cases.every(x=>x.pass));
  total+=80;
 }finally{fs.rmSync(receipt,{force:true});}
}
assert.equal(total,160);
console.log('QA1470_FINAL_DOCUMENT_RACE_NO_REPLAY '+JSON.stringify({sourceSHA256:srcSHA,passing:total,failing:0,physicalSends:0,release:'BLOCKED'}));