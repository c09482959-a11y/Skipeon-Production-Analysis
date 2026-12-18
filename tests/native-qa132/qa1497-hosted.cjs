'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto'),path=require('node:path'),cp=require('node:child_process');
const root=path.resolve(__dirname,'../..');
const source=path.join(root,'application','background.js');
const sourcePin='6A2902CD53D7D5DFFB213CABBD61067179BB4CAC50AFA8394FF5EBF7A582BBA8';
const fixturePin='344087A2190D97DAE2931C0AC0CA0E7C9FDBA4556633E29EA86A3F788D2CFCD3';
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
assert.equal(sha(source),sourcePin,'QA1497 application exact source identity');
let passing=0;
for(const lane of ['PRIMARY','IDENTICAL']){
 const f=path.join(__dirname,lane,'qa1497_actual_busy_ready_rollover_producer_16.cjs');
 assert.equal(sha(f),fixturePin,'independent paired identical fixture identity');
 const out=path.join(__dirname,'qa1497-'+lane+'.temp.json');
 try{
  const r=cp.spawnSync(process.execPath,[f,source,out],
   {cwd:root,windowsHide:true,encoding:'utf8',timeout:90000,maxBuffer:6*1024*1024});
  assert.equal(r.status,0,'QA1497 '+lane+' '+(r.stderr||'').slice(-600));
  const j=JSON.parse(fs.readFileSync(out,'utf8'));
  assert.equal(j.sourceSHA256,sourcePin);
  assert.equal(j.passing,16);assert.equal(j.failing,0);
  assert.equal(j.authenticatedSends,0);assert.equal(j.tabCreates,0);
  assert(j.cases.every(x=>x.passed));
  passing+=16;
 }finally{fs.rmSync(out,{force:true});}
}
assert.equal(passing,32);
console.log('QA1497_BUSY_READY_SOURCE_G16_INTERFACE '+JSON.stringify({
sourceSHA256:sourcePin,passing,failing:0,originalG16Unwaived:182,release:'BLOCKED'}));
