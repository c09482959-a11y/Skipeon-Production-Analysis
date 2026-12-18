'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..'),source=path.join(root,'application','background.js');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const sourcePin='AD7F8B3E8E575479DB446E79AEB38E215A9FF98DFAA0368214075A0F2D579460',fixturePin='67702AD3BFB714959835921A3DCDDC1C1A26C1BE55FB3485D4746095410BD573';
assert.equal(sha(source),sourcePin,'QA1503 source digest mismatch');
let count=0;
for(const lane of ['PRIMARY','IDENTICAL']){
 const f=path.join(__dirname,lane,'qa1503_real_send_intent_ack_stop_owner_36.cjs');
 assert.equal(sha(f),fixturePin,'QA1503 paired test source identity mismatch');
 const out=path.join(__dirname,'qa1503-'+lane+'.temp.json');
 try{
  const p=cp.spawnSync(process.execPath,[f,source,out],
  {cwd:root,windowsHide:true,encoding:'utf8',timeout:85000,maxBuffer:7*1024*1024});
  assert.equal(p.status,0,'QA1503 '+lane+' '+(p.stderr||'').slice(-800));
  const j=JSON.parse(fs.readFileSync(out,'utf8'));
  assert.equal(j.sourceSHA256,sourcePin);
  assert.equal(j.passed,36);assert.equal(j.failed,0);
  assert.equal(j.authenticatedPhysicalSends,0);assert.equal(j.realPhysicalTabCreates,0);
  assert(j.cases.every(x=>x.passed));count+=36;
 }finally{fs.rmSync(out,{force:true});}
}
assert.equal(count,72);
console.log('QA1503_SEND_INTENT_ACK_OWNER '+JSON.stringify({
 sourceSHA256:sourcePin,passed:count,failed:0,originalG16Unwaived:182,release:'BLOCKED'}));
