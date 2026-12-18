'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),
 crypto=require('node:crypto'),cp=require('node:child_process');
const root=path.resolve(__dirname,'../..');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const source=path.join(root,'application/background.js');
const SHA_SOURCE='AFDC645B9D0212788B03EB84A78A9D8BEDEADC0306B3284ECCE6B7513864AEB8';
const SHA_FIXTURE='3DEA6667231D50CC1DA8CCD675DC8DF45BED1758A25B1E43FCE2DFC552B86E5C';
const SHA_PROTOTYPE='B01FC9B3F3AA4D27E2F17F28B25FDC3FAE6380CC2800FC6664E2B64E76B60601';
const SHA_ORIGINAL='82A6D485D618CD8718127E5A0981929B4AD380DA7A34E2F85958DC3BBD270108';
assert.equal(sha(source),SHA_SOURCE);
let passed=0;
for(const lane of ['PRIMARY','IDENTICAL']){
 const test=path.join(__dirname,lane,'qa1490_integrated_native_cas_legacy_ambiguity.cjs');
 const prototype=path.join(root,'tests/qa132',lane,'qa1059_occurrence_owner.cjs');
 const underlying=path.join(__dirname,lane,'qa1438_physical_report_test.cjs');
 assert.equal(sha(test),SHA_FIXTURE);
 assert.equal(sha(prototype),SHA_PROTOTYPE);
 assert.equal(sha(underlying),SHA_ORIGINAL);
 const out=path.join(__dirname,'QA1490-INTEGRATED-'+lane+'.temp.json');
 try{
  const r=cp.spawnSync(process.execPath,[test,source,out,prototype,underlying],
   {cwd:root,windowsHide:true,encoding:'utf8',timeout:95000,maxBuffer:4*1024*1024});
  assert.equal(r.status,0,lane+' '+(r.stdout||'').slice(-400)+' '+(r.stderr||'').slice(-550));
  const j=JSON.parse(fs.readFileSync(out,'utf8'));
  assert.equal(j.sourceSHA256,SHA_SOURCE);
  assert.equal(j.originalNativeFixtureSHA256,SHA_ORIGINAL);
  assert.equal(j.passing,8);
  assert.equal(j.failing,0);
  assert.equal(j.physicalSendCount,0);
  assert.equal(j.terminalSuccessCredits,0);
  assert(j.cases.every(x=>x.pass));
  passed+=j.passing;
 }finally{fs.rmSync(out,{force:true});}
}
assert.equal(passed,16);
console.log('QA1490_INTEGRATED_REAL_NATIVE_CAS '+JSON.stringify({
 sourceSHA256:SHA_SOURCE,passing:passed,failing:0,
 realPhysicalSends:0,terminalSuccessCredits:0,release:'BLOCKED'}));
