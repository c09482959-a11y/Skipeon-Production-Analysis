 'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),
 crypto=require('node:crypto'),cp=require('node:child_process');
const root=path.resolve(__dirname,'../..');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const src=path.join(root,'application/background.js');
const expected='6A2902CD53D7D5DFFB213CABBD61067179BB4CAC50AFA8394FF5EBF7A582BBA8',fixtureExpected='296E978E63A9C7B8A9F37816F8A7CDD568CCF46C73CF2A9D43C768BABC07022B';
assert.equal(sha(src),expected);
let total=0;
for(const lane of ['PRIMARY','IDENTICAL']){
 const fixture=path.join(__dirname,lane,'qa1479_priority_session_held_review.cjs');
 assert.equal(sha(fixture),fixtureExpected);
 const receipt=path.join(__dirname,'qa1479-'+lane+'.tmp.json');
 try{
  const z=cp.spawnSync(process.execPath,[fixture,src,receipt],{
   cwd:root,windowsHide:true,encoding:'utf8',timeout:95000,maxBuffer:5*1024*1024});
  assert.equal(z.status,0,lane+' '+(z.stderr||'').slice(-1000));
  const data=JSON.parse(fs.readFileSync(receipt,'utf8'));
  assert.equal(data.sourceSHA256,expected);
  assert.equal(data.passing,33);assert.equal(data.failing,0);
  assert.equal(data.authenticatedSends,0);assert(data.cases.every(x=>x.passed));
  total+=data.passing;
 }finally{fs.rmSync(receipt,{force:true});}
}
assert.equal(total,66);
console.log('QA1479_PRIORITY_SESSION_HELD_REVIEW '+JSON.stringify({
 sourceSHA256:expected,passing:total,failing:0,authenticatedSends:0,release:'BLOCKED'}));