'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const cp=require('node:child_process'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const SRC='80E5E29DC12346544DC41837CB478AC8886DFDE3471E4FBDD59F35F2A38FB586';
const PROTO='B01FC9B3F3AA4D27E2F17F28B25FDC3FAE6380CC2800FC6664E2B64E76B60601';
const FIX='A914A07FD14C1903C886880EAE8CC2EB158828EAEC2CF4098D7342465C15AA2F';
const source=path.join(root,'application/background.js');
assert.equal(sha(source),SRC);
let passed=0;
for(const lane of ['PRIMARY','IDENTICAL']){
  const fixture=path.join(__dirname,lane,'qa1384_v6_provenance62.cjs');
  const prototype=path.join(root,'tests/qa132',lane,'qa1059_occurrence_owner.cjs');
  assert.equal(sha(fixture),FIX);assert.equal(sha(prototype),PROTO);
  const receipt=path.join(__dirname,'qa1385-v6-'+lane+'.json');
  try{
    const r=cp.spawnSync(process.execPath,[fixture,source,prototype,receipt],
      {cwd:root,windowsHide:true,encoding:'utf8',timeout:110000,maxBuffer:2*1024*1024});
    assert.equal(r.error,undefined,String(r.error||''));
    assert.equal(r.status,0,lane+' '+r.stdout+' '+r.stderr);
    const j=JSON.parse(fs.readFileSync(receipt,'utf8'));
    assert.equal(j.totalCases,62);assert.equal(j.passing,62);assert.equal(j.failing,0);
    assert.equal(j.sourceSHA256,SRC);
    assert.equal(j.nativeBrowserWebCryptoUsed,true);
    assert.equal(j.productionSendAuthorized,false);
    const neg=j.cases.filter(x=>x.name.startsWith('source-exact browser rejects '));
    assert.equal(neg.length,5);
    assert(neg.every(x=>x.pass));
    assert(j.cases.every(x=>x.pass));passed+=j.passing;
  }finally{fs.rmSync(receipt,{force:true});}
}
assert.equal(passed,124);
console.log('QA1385_V6_PROVENANCE_SOURCE_EXACT_NONRELEASE '+JSON.stringify({
 schema:'QA1385-v6-real-WebCrypto-124-cases-v1',sourceSHA256:SRC,
 prototypeSHA256:PROTO,fixtureSHA256:FIX,
 passed,negativeCases:10,physicalSends:0,release:'BLOCKED'}));
