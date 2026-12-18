'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..'),source=path.join(root,'application','background.js');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const sourcePin='9B0C00D257321D8A49D40168E7E42127D04A80804186C981F79283B2DF6A452C',fixturePin='2FD5B7F0607826621FB88396D319F99A4DE4919A0D080316FF28E69F6492EA89';
assert.equal(sha(source),sourcePin,'QA1504 exact staged source mismatch');
let passed=0;
for(const lane of ['PRIMARY','IDENTICAL']){
 const f=path.join(__dirname,lane,'qa1504_real_pre_send_click_stop_owner_24.cjs');
 assert.equal(sha(f),fixturePin,'QA1504 paired fixture SHA mismatch');
 const out=path.join(__dirname,'qa1504-'+lane+'.temp.json');
 try{
  const p=cp.spawnSync(process.execPath,[f,source,out],{cwd:root,windowsHide:true,encoding:'utf8',timeout:85000,maxBuffer:7*1024*1024});
  assert.equal(p.status,0,'QA1504 '+lane+' '+(p.stderr||'').slice(-700));
  const j=JSON.parse(fs.readFileSync(out,'utf8'));
  assert.equal(j.sourceSHA256,sourcePin);
  assert.equal(j.passed,24);assert.equal(j.failed,0);assert.equal(j.authenticatedPhysicalSends,0);
  assert(j.cases.every(x=>x.passed));passed+=24;
 }finally{fs.rmSync(out,{force:true});}
}
assert.equal(passed,48);
console.log('QA1504_PRESEND_CLICK_OWNER '+JSON.stringify({sourceSHA256:sourcePin,passed,failed:0,originalG16Unwaived:182,release:'BLOCKED'}));
