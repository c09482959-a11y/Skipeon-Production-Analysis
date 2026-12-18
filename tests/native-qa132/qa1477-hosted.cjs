 'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),
 crypto=require('node:crypto'),cp=require('node:child_process');
const root=path.resolve(__dirname,'../..');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const src=path.join(root,'application/background.js');
const expected='9B0C00D257321D8A49D40168E7E42127D04A80804186C981F79283B2DF6A452C',fixtureExpected='38775E29038338981633FF1645112C4CDDF04873773ECD76653C916D9F1C0857';
assert.equal(sha(src),expected);
let total=0;
for(const lane of ['PRIMARY','IDENTICAL']){
 const fixture=path.join(__dirname,lane,'qa1477_implicit_review_owner.cjs');
 assert.equal(sha(fixture),fixtureExpected);
 const receipt=path.join(__dirname,'qa1477-'+lane+'.tmp.json');
 try{
  const z=cp.spawnSync(process.execPath,[fixture,src,receipt],{
   cwd:root,windowsHide:true,encoding:'utf8',timeout:90000,maxBuffer:5*1024*1024});
  assert.equal(z.status,0,lane+' '+(z.stderr||'').slice(-1000));
  const data=JSON.parse(fs.readFileSync(receipt,'utf8'));
  assert.equal(data.sourceSHA256,expected);
  assert.equal(data.passing,14);assert.equal(data.failing,0);
  assert.equal(data.authenticatedSends,0);assert(data.cases.every(x=>x.passed));
  total+=data.passing;
 }finally{fs.rmSync(receipt,{force:true});}
}
assert.equal(total,28);
console.log('QA1477_IMPLICIT_UNCONFIRMED_OWNER '+JSON.stringify({
 sourceSHA256:expected,passing:total,failing:0,authenticatedSends:0,release:'BLOCKED'}));