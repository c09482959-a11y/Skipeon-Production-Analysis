 'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),
 crypto=require('node:crypto'),cp=require('node:child_process');
const root=path.resolve(__dirname,'../..');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const src=path.join(root,'application/background.js');
const expected='0DF04B06A94223B98E4B6A97BB8F78614A1387F784BEC6C2CA1D32C33E57F470',fixtureExpected='F75E4A76742F9F1839FF85C7B263FC99B4F151FF539BED36D6480F336C044C80';
assert.equal(sha(src),expected);
let total=0;
for(const lane of ['PRIMARY','IDENTICAL']){
 const fixture=path.join(__dirname,lane,'qa1478_postread_stop_owner_race.cjs');
 assert.equal(sha(fixture),fixtureExpected);
 const receipt=path.join(__dirname,'qa1478-'+lane+'.tmp.json');
 try{
  const z=cp.spawnSync(process.execPath,[fixture,src,receipt],{
   cwd:root,windowsHide:true,encoding:'utf8',timeout:95000,maxBuffer:5*1024*1024});
  assert.equal(z.status,0,lane+' '+(z.stderr||'').slice(-1000));
  const data=JSON.parse(fs.readFileSync(receipt,'utf8'));
  assert.equal(data.sourceSHA256,expected);
  assert.equal(data.passing,21);assert.equal(data.failing,0);
  assert.equal(data.authenticatedSends,0);assert(data.cases.every(x=>x.passed));
  total+=data.passing;
 }finally{fs.rmSync(receipt,{force:true});}
}
assert.equal(total,42);
console.log('QA1478_POSTREAD_HELD_REVIEW_OWNER '+JSON.stringify({
 sourceSHA256:expected,passing:total,failing:0,authenticatedSends:0,release:'BLOCKED'}));