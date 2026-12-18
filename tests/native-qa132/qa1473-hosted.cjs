 'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),
 path=require('node:path'),crypto=require('node:crypto'),
 cp=require('node:child_process');
const root=path.resolve(__dirname,'../..');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const src=path.join(root,'application/background.js');
const expected='A7774C66A57F4BE04F2E42651CEF22E08EDCB681BCB6736B7CE61E518598F4EF',fixtureExpected='D67931144DFA1375CA4EA69B5D19687A3101219728E60803C1862F6971CA4A05';
assert.equal(sha(src),expected);
let total=0;
for(const lane of ['PRIMARY','IDENTICAL']){
 const f=path.join(__dirname,lane,'qa1473_stale_tab_storage_owner.cjs');
 assert.equal(sha(f),fixtureExpected);
 const receipt=path.join(__dirname,'qa1473-'+lane+'.tmp.json');
 try{
  const result=cp.spawnSync(process.execPath,[f,src,receipt],{
   cwd:root,windowsHide:true,encoding:'utf8',timeout:75000,maxBuffer:5*1024*1024});
  assert.equal(result.status,0,lane+' '+(result.stderr||'').slice(-700));
  const obj=JSON.parse(fs.readFileSync(receipt,'utf8'));
  assert.equal(obj.sourceSHA256,expected);
  assert.equal(obj.passing,5);
  assert.equal(obj.failing,0);
  assert.equal(obj.physicalSends,0);
  assert(obj.cases.every(x=>x.pass));
  total+=obj.passing;
 }finally{fs.rmSync(receipt,{force:true});}
}
assert.equal(total,10);
console.log('QA1473_DURABLE_TAB_OWNER '+JSON.stringify({
 sourceSHA256:expected,passing:total,failing:0,physicalSends:0,release:'BLOCKED'}));