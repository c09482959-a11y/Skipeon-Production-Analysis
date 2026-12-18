 'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),
 crypto=require('node:crypto'),cp=require('node:child_process');
const root=path.resolve(__dirname,'../..');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const src=path.join(root,'application/background.js');
const expected='AD7F8B3E8E575479DB446E79AEB38E215A9FF98DFAA0368214075A0F2D579460',fixtureExpected='BD1F6E60238F2EA4A6CF91B6F3827572258854F9C91366DEA1E9BA9CCAB0C544';
assert.equal(sha(src),expected);
let total=0;
for(const lane of ['PRIMARY','IDENTICAL']){
 const f=path.join(__dirname,lane,'qa1474_session_stop_priority_tab_owner.cjs');
 assert.equal(sha(f),fixtureExpected);
 const receipt=path.join(__dirname,'qa1474-'+lane+'.tmp.json');
 try{
  const result=cp.spawnSync(process.execPath,[f,src,receipt],{
   cwd:root,windowsHide:true,encoding:'utf8',timeout:75000,maxBuffer:5*1024*1024});
  assert.equal(result.status,0,lane+' '+(result.stderr||'').slice(-800));
  const obj=JSON.parse(fs.readFileSync(receipt,'utf8'));
  assert.equal(obj.sourceSHA256,expected);
  assert.equal(obj.passing,11);assert.equal(obj.failing,0);
  assert.equal(obj.physicalSends,0);
  assert(obj.cases.every(x=>x.pass));
  total+=obj.passing;
 }finally{fs.rmSync(receipt,{force:true});}
}
assert.equal(total,22);
console.log('QA1474_TAB_REBIND_SESSION_STOP '+JSON.stringify({
 sourceSHA256:expected,passing:total,failing:0,physicalSends:0,release:'BLOCKED'}));