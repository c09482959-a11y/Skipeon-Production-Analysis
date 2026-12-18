'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),
 crypto=require('node:crypto'),cp=require('node:child_process');
const root=path.resolve(__dirname,'../..');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const source=path.join(root,'application/background.js');
const SOURCE_SHA='0DF04B06A94223B98E4B6A97BB8F78614A1387F784BEC6C2CA1D32C33E57F470',TEST_SHA='89767EF8353B0323B66B10AC7898575CD658ECC0286299F791D4C4D3DD720B4D',PROTO_SHA='B01FC9B3F3AA4D27E2F17F28B25FDC3FAE6380CC2800FC6664E2B64E76B60601';
assert.equal(sha(source),SOURCE_SHA);
let passing=0;
for(const lane of ['PRIMARY','IDENTICAL']){
 const fixture=path.join(__dirname,lane,'qa1491_final_session_stop_native_report.cjs');
 const proto=path.join(root,'tests/qa132',lane,'qa1059_occurrence_owner.cjs');
 assert.equal(sha(fixture),TEST_SHA);
 assert.equal(sha(proto),PROTO_SHA);
 const output=path.join(__dirname,'qa1491-'+lane+'.temporary.json');
 try {
  const result=cp.spawnSync(process.execPath,[fixture,source,output,proto],
  {cwd:root,windowsHide:true,encoding:'utf8',timeout:85000,maxBuffer:4*1024*1024});
  assert.equal(result.status,0,lane+' '+(result.stderr||'').slice(-450));
  const test=JSON.parse(fs.readFileSync(output,'utf8'));
  assert.equal(test.sourceSHA256,SOURCE_SHA);
  assert.equal(test.passing,5);assert.equal(test.failing,0);
  assert.equal(test.physicalSends,0);assert.equal(test.terminalCredits,0);
  assert(test.cases.every(x=>x.pass));
  passing+=test.passing;
 }finally{fs.rmSync(output,{force:true});}
}
assert.equal(passing,10);
console.log('QA1491_EXACT_NATIVE_FINAL_EMERGENCY_STOP '+JSON.stringify({
 sourceSHA256:SOURCE_SHA,passing,failed:0,physicalSends:0,release:'BLOCKED'}));
