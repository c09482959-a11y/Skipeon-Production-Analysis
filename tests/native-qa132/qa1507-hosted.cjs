'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..'),source=path.join(root,'application','background.js');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const sourcePin='ECCF8EC982DF0F62C780C8AEEECB46D01EB58B47041DCC2578F02465D59AA777',fixturePin='2D31D08EB2670FA5AA18CC94B6D074F680CCCB74180B75AAE01FADC1D571CA03';
assert.equal(sha(source),sourcePin,'QA1507 source pin mismatch');
let passed=0;
for(const lane of ['PRIMARY','IDENTICAL']){
 const f=path.join(__dirname,lane,'qa1507_preclick_conflict_rollover_stop_owner_24.cjs');
 assert.equal(sha(f),fixturePin,'QA1507 identical paired fixture must match');
 const output=path.join(__dirname,'qa1507-'+lane+'.temp.json');
 try{
  const call=cp.spawnSync(process.execPath,[f,source,output],
    {cwd:root,windowsHide:true,encoding:'utf8',timeout:75000,maxBuffer:7*1024*1024});
  assert.equal(call.status,0,'QA1507 '+lane+' '+(call.stderr||'').slice(-700));
  const result=JSON.parse(fs.readFileSync(output,'utf8'));
  assert.equal(result.sourceSHA256,sourcePin);
  assert.equal(result.passing,24);assert.equal(result.failed,0);assert.equal(result.authenticatedSends,0);
  assert(result.cases.every(x=>x.passed));passed+=24;
 }finally{fs.rmSync(output,{force:true});}
}
assert.equal(passed,48);
console.log('QA1507_PRECLICK_ROLLOVER_OWNER '+JSON.stringify({sourceSHA256:sourcePin,passed,failed:0,originalG16Unwaived:182,release:'BLOCKED'}));
