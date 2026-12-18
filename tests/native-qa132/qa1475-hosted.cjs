 'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),
 crypto=require('node:crypto'),cp=require('node:child_process');
const root=path.resolve(__dirname,'../..');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const src=path.join(root,'application/background.js');
const expected='20D29485DE6ABD8248D7A962FF4704583FB8FC8FF3CDB45F6EE302536FB2CD18',fixtureExpected='CF1E67C94FE2F1654E78F1E5C3658F45AA8A7D7EF146F6AB5CDE22B4C7626B58';
assert.equal(sha(src),expected);
let total=0;
for(const lane of ['PRIMARY','IDENTICAL']){
 const test=path.join(__dirname,lane,'qa1475_final_owner_admission.cjs');
 assert.equal(sha(test),fixtureExpected);
 const receipt=path.join(__dirname,'qa1475-'+lane+'.tmp.json');
 try{
  const z=cp.spawnSync(process.execPath,[test,src,receipt],{
   cwd:root,windowsHide:true,encoding:'utf8',timeout:80000,maxBuffer:5*1024*1024});
  assert.equal(z.status,0,lane+' '+(z.stderr||'').slice(-1050));
  const obj=JSON.parse(fs.readFileSync(receipt,'utf8'));
  assert.equal(obj.sourceSHA256,expected);
  assert.equal(obj.passing,15);assert.equal(obj.failing,0);
  assert.equal(obj.physicalSends,0);assert(obj.cases.every(x=>x.pass));
  total+=obj.passing;
 }finally{fs.rmSync(receipt,{force:true});}
}
assert.equal(total,30);
console.log('QA1475_LAST_OWNER_REBIND '+JSON.stringify({
 sourceSHA256:expected,passing:total,failing:0,physicalSends:0,release:'BLOCKED'}));