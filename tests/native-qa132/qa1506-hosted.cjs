'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..'),source=path.join(root,'application','background.js');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const sourcePin='F2AE77AB829588F2989D18F7E2FBE83E72D8CD8CC76740B493D23DEB80B6E549',fixturePin='10762214895B3EFF31B95800EB98AC3223AD6BE5476A1669ED0F9424DA66F995';
assert.equal(sha(source),sourcePin,'QA1506 source digest mismatch');
let count=0;
for(const lane of ['PRIMARY','IDENTICAL']){
 const fixture=path.join(__dirname,lane,'qa1506_terminal_baseline_stop_owner_24.cjs');
 assert.equal(sha(fixture),fixturePin,'QA1506 paired fixture digest mismatch');
 const out=path.join(__dirname,'qa1506-'+lane+'.temp.json');
 try{
  const run=cp.spawnSync(process.execPath,[fixture,source,out],
  {cwd:root,windowsHide:true,encoding:'utf8',timeout:85000,maxBuffer:7*1024*1024});
  assert.equal(run.status,0,'QA1506 '+lane+' '+(run.stderr||'').slice(-650));
  const result=JSON.parse(fs.readFileSync(out,'utf8'));
  assert.equal(result.sourceSHA256,sourcePin);
  assert.equal(result.passing,24);assert.equal(result.failed,0);
  assert.equal(result.physicalSends,0);assert.equal(result.realTabCreates,0);
  assert(result.cases.every(x=>x.passed));
  count+=24;
 }finally{fs.rmSync(out,{force:true});}
}
assert.equal(count,48);
console.log('QA1506_TERMINAL_BASELINE_OWNER '+JSON.stringify({sourceSHA256:sourcePin,passed:count,failed:0,G16Unwaived:182,release:'BLOCKED'}));
