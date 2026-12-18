'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..'),source=path.join(root,'application','background.js');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const sourcePin='F2AE77AB829588F2989D18F7E2FBE83E72D8CD8CC76740B493D23DEB80B6E549',fixturePin='ED07E253686604213AEBB06304E313A2F38BB73359B22E0A45CE3730C31FEC6E';
assert.equal(sha(source),sourcePin,'QA1501 exact source mismatch');
let count=0;
for(const lane of ['PRIMARY','IDENTICAL']){
 const f=path.join(__dirname,lane,'qa1501_real_handoff_owner_three_paths_36.cjs');
 assert.equal(sha(f),fixturePin,'QA1501 paired fixture byte identity');
 const out=path.join(__dirname,'qa1501-'+lane+'.temp.json');
 try{
  const p=cp.spawnSync(process.execPath,[f,source,out],
    {cwd:root,windowsHide:true,encoding:'utf8',timeout:85000,maxBuffer:7*1024*1024});
  assert.equal(p.status,0,'QA1501 '+lane+' '+(p.stderr||'').slice(-700));
  const j=JSON.parse(fs.readFileSync(out,'utf8'));
  assert.equal(j.sourceSHA256,sourcePin);assert.equal(j.passing,36);assert.equal(j.failing,0);
  assert.equal(j.authenticatedSends,0);assert.equal(j.physicalCreates,0);
  assert(j.cases.every(x=>x.passed));count+=36;
 }finally{fs.rmSync(out,{force:true});}
}
assert.equal(count,72);
console.log('QA1501_THREE_ROLLOVER_HANDOFFS '+JSON.stringify({sourceSHA256:sourcePin,passing:count,failing:0,originalG16Unwaived:182,release:'BLOCKED'}));
