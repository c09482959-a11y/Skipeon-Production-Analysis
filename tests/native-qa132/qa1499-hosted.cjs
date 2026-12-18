'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..'),source=path.join(root,'application','background.js');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const sourcePin='ECCF8EC982DF0F62C780C8AEEECB46D01EB58B47041DCC2578F02465D59AA777',fixturePin='1138251C542AB395898B7A2047825887AFC755FDAEB6172879F85470D866744F';
assert.equal(sha(source),sourcePin,'QA1499 staged source SHA must match');
let passing=0;
for(const lane of ['PRIMARY','IDENTICAL']){
 const f=path.join(__dirname,lane,'qa1499_staged_rollover_exact_stop_13.cjs');
 assert.equal(sha(f),fixturePin,'QA1499 paired exact fixture identity');
 const out=path.join(__dirname,'qa1499-'+lane+'.temporary.json');
 try{
  const p=cp.spawnSync(process.execPath,[f,source,out],
   {cwd:root,windowsHide:true,encoding:'utf8',timeout:85000,maxBuffer:7*1024*1024});
  assert.equal(p.status,0,'QA1499 '+lane+' '+(p.stderr||'').slice(-650));
  const j=JSON.parse(fs.readFileSync(out,'utf8'));
  assert.equal(j.sourceSHA256,sourcePin);
  assert.equal(j.passing,13);assert.equal(j.failing,0);
  assert.equal(j.strictCallPresent,true);
  assert.equal(j.physicalSends,0);assert.equal(j.physicalTabCreates,0);
  assert(j.scenarios.every(x=>x.passed));
  passing+=13;
 }finally{fs.rmSync(out,{force:true});}
}
assert.equal(passing,26);
console.log('QA1499_ROLLOVER_STAGE_OWNER '+JSON.stringify({sourceSHA256:sourcePin,
 passing,failing:0,originalG16Unwaived:182,release:'BLOCKED'}));
