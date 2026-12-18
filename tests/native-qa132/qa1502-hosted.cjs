'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..'),source=path.join(root,'application','background.js');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const sourcePin='A5D541E637B5E07818FAB6F30F186C09140162E1534481894EA8E9E4E5C7F547',fixturePin='3AC414164B17C8D1037DAA130463D608366AC4171C7B904040D495B5326811EE';
assert.equal(sha(source),sourcePin,'QA1502 actual source SHA mismatch');
let count=0;
for(const lane of ['PRIMARY','IDENTICAL']){
 const f=path.join(__dirname,lane,'qa1502_response_waiting_stop_owner_24.cjs');
 assert.equal(sha(f),fixturePin,'QA1502 source-exact fixture SHA mismatch');
 const out=path.join(__dirname,'qa1502-'+lane+'.temp.json');
 try{
  const p=cp.spawnSync(process.execPath,[f,source,out],
   {cwd:root,windowsHide:true,encoding:'utf8',timeout:85000,maxBuffer:7*1024*1024});
  assert.equal(p.status,0,'QA1502 '+lane+' '+(p.stderr||'').slice(-670));
  const j=JSON.parse(fs.readFileSync(out,'utf8'));
  assert.equal(j.sourceSHA256,sourcePin);
  assert.equal(j.passing,24);assert.equal(j.failing,0);
  assert.equal(j.authenticatedSends,0);assert.equal(j.physicalCreates,0);
  assert(j.cases.every(x=>x.passed));count+=24;
 }finally{fs.rmSync(out,{force:true});}
}
assert.equal(count,48);
console.log('QA1502_WAITING_RESPONSE_STOP_OWNER '+JSON.stringify({
 sourceSHA256:sourcePin,passing:count,failing:0,G16Unwaived:182,release:'BLOCKED'}));
