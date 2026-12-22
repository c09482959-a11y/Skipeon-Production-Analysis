'use strict';
// Exact native WebCrypto service-worker source parity, nonrelease; never Send.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),
 cp=require('node:child_process'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const SRC='A6FE8859E262B3924140DF96FCDF23D5AFA1248FB6A3F42E9C511908C914C994',PROTO='B01FC9B3F3AA4D27E2F17F28B25FDC3FAE6380CC2800FC6664E2B64E76B60601',FIXTURE='78E2384BD18709871BE5FAA54EE08EFA25ABE605A5E5CA0E063D0467DD8DE444';
const src=path.join(root,'application/background.js');
const proto=path.join(root,'tests/qa132/PRIMARY/qa1059_occurrence_owner.cjs');
assert.equal(sha(src),SRC);assert.equal(sha(proto),PROTO);
let total=0;
for(const lane of ['PRIMARY','IDENTICAL']){
 const script=path.join(__dirname,lane,'qa1384_native_webcrypto_parity.cjs');
 const out=path.join(__dirname,'qa1385-'+lane+'.json');
 assert.equal(sha(script),FIXTURE);
 try{
 const p=cp.spawnSync(process.execPath,[script,src,proto,out],
  {cwd:root,encoding:'utf8',timeout:120000,maxBuffer:2*1024*1024});
 assert.equal(p.status,0,(p.stderr||'').slice(-1000));
 const j=JSON.parse(fs.readFileSync(out,'utf8'));
 assert.equal(j.totalCases,57);assert.equal(j.passing,57);assert.equal(j.failing,0);
 assert.equal(j.sourceSHA256,SRC);assert.equal(j.nativeBrowserWebCryptoUsed,true);
 assert.equal(j.sourceWorkerWiredReadOnly,true);assert.equal(j.productionSendAuthorized,false);
 assert(j.cases.every(x=>x.pass));total+=57;
 }finally{fs.rmSync(out,{force:true});}
}
assert.equal(total,114);
console.log('QA1385_NATIVE_WEBCRYPTO_SOURCE_PROOF '+JSON.stringify({
 schema:'QA1385-WebCrypto-source-bound-114-v1',sourceSHA256:SRC,
 prototypeSHA256:PROTO,fixtureSHA256:FIXTURE,pairedCopies:2,
 passing:114,physicalSendAuthorized:false,release:'BLOCKED'}));
