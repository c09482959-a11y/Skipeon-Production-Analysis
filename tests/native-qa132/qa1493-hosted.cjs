'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),
 crypto=require('node:crypto'),cp=require('node:child_process');
const root=path.resolve(__dirname,'../..');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const source=path.join(root,'application/background.js');
const SOURCE_SHA='20D29485DE6ABD8248D7A962FF4704583FB8FC8FF3CDB45F6EE302536FB2CD18',FIXTURE_SHA='CCD4EE481246569B2C5172CC3DAEE5646A7C378AE5E6F1B5F6A12C20A87A56F6';
assert.equal(sha(source),SOURCE_SHA,'QA1493 exact application source hash');
let passed=0;
for(const lane of ['PRIMARY','IDENTICAL']){
 const fixture=path.join(__dirname,lane,'qa1493_ready_new_chat_postwrite_owner.cjs');
 assert.equal(sha(fixture),FIXTURE_SHA,'exact paired test identity');
 const report=path.join(__dirname,'qa1493-'+lane+'.temporary.json');
 try {
  const r=cp.spawnSync(process.execPath,[fixture,source,report],
   {cwd:root,windowsHide:true,encoding:'utf8',timeout:90000,maxBuffer:4*1024*1024});
  assert.equal(r.status,0,lane+' '+(r.stderr||'').slice(-450));
  const j=JSON.parse(fs.readFileSync(report,'utf8'));
  assert.equal(j.sourceSHA256,SOURCE_SHA);
  assert.equal(j.passing,12);assert.equal(j.failing,0);
  assert.equal(j.newAuthenticatedSends,0);assert.equal(j.terminalCredit,0);
  assert(j.cases.every(x=>x.pass));
  passed+=j.passing;
 }finally{fs.rmSync(report,{force:true});}
}
assert.equal(passed,24);
console.log('QA1493_READY_NEW_CHAT_POSTWRITE_OWNER '+JSON.stringify({
 sourceSHA256:SOURCE_SHA,passed,failed:0,newAuthenticatedSends:0,release:'BLOCKED'}));
