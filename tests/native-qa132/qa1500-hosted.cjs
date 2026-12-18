'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..'),source=path.join(root,'application','background.js');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const sourcePin='20D29485DE6ABD8248D7A962FF4704583FB8FC8FF3CDB45F6EE302536FB2CD18',fixturePin='2917E644B4C4F3E14BE6F3FEED9FDF5F5A412EBC25F287533BFABBDE4E695D25';
assert.equal(sha(source),sourcePin,'QA1500 exact source mismatch');
let count=0;
for(const lane of ['PRIMARY','IDENTICAL']){
 const f=path.join(__dirname,lane,'qa1500_physical_create_exact_owner_12.cjs');
 assert.equal(sha(f),fixturePin,'QA1500 paired fixture SHA mismatch');
 const out=path.join(__dirname,'qa1500-'+lane+'.temp.json');
 try{
  const p=cp.spawnSync(process.execPath,[f,source,out],
  {cwd:root,windowsHide:true,encoding:'utf8',timeout:85000,maxBuffer:7*1024*1024});
  assert.equal(p.status,0,'QA1500 '+lane+' '+(p.stderr||'').slice(-700));
  const j=JSON.parse(fs.readFileSync(out,'utf8'));
  assert.equal(j.sourceSHA256,sourcePin);assert.equal(j.passing,12);assert.equal(j.failing,0);
  assert.equal(j.strictSourceCall,true);assert(j.cases.every(x=>x.passed));
  count+=12;
 }finally{fs.rmSync(out,{force:true});}
}
assert.equal(count,24);
console.log('QA1500_PRECREATE_PHYSICAL_STOP '+JSON.stringify({sourceSHA256:sourcePin,passing:count,failing:0,G16unwaived:182,release:'BLOCKED'}));
