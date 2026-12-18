'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..'),source=path.join(root,'application','background.js');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const sourcePin='F2AE77AB829588F2989D18F7E2FBE83E72D8CD8CC76740B493D23DEB80B6E549';
const fixturePin='075A3ADC62CCEC6A72ACD8C38BF28A4DC1E62823C15AC42E2BECBC77DAF40DC4';
assert.equal(sha(source),sourcePin,'source SHA mismatch');
let successes=0;
for(const lane of ['PRIMARY','IDENTICAL']){
 const f=path.join(__dirname,lane,'qa1498_source_exact_unstable_assistant_35.cjs');
 assert.equal(sha(f),fixturePin,'exact independent test fixture SHA mismatch');
 const out=path.join(__dirname,'qa1498-'+lane+'.temporary.json');
 try{
   const proc=cp.spawnSync(process.execPath,[f,source,out],
     {cwd:root,windowsHide:true,encoding:'utf8',timeout:85000,maxBuffer:7*1024*1024});
   assert.equal(proc.status,0,'QA1498 '+lane+' '+(proc.stderr||'').slice(-650));
   const j=JSON.parse(fs.readFileSync(out,'utf8'));
   assert.equal(j.sourceSHA256,sourcePin);
   assert.equal(j.passing,35);assert.equal(j.failing,0);
   assert.equal(j.physicalSends,0);assert.equal(j.tabCreates,0);
   assert(j.cases.every(x=>x.passed));
   successes+=35;
 }finally{fs.rmSync(out,{force:true});}
}
assert.equal(successes,70);
console.log('QA1498_UNSTABLE_READY_ASSISTANT_OWNER '+JSON.stringify({
sourceSHA256:sourcePin,passing:successes,failing:0,G16Unwaived:182,release:'BLOCKED'}));
