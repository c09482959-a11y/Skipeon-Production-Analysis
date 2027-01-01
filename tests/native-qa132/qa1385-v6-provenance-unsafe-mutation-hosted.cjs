'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const crypto=require('node:crypto'),cp=require('node:child_process');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const SRC='80E5E29DC12346544DC41837CB478AC8886DFDE3471E4FBDD59F35F2A38FB586';
const FIX='A914A07FD14C1903C886880EAE8CC2EB158828EAEC2CF4098D7342465C15AA2F';
const PROTO='B01FC9B3F3AA4D27E2F17F28B25FDC3FAE6380CC2800FC6664E2B64E76B60601';
const source=path.join(root,'application/background.js');
assert.equal(sha(source),SRC);
const before="  new Set(sourceKeys).size!==sourceKeys.length||\n  JSON.stringify(sourceKeys)!==g.sourceUserKeys)return null;";
const after="  false||\n  false)return null;";
const raw=fs.readFileSync(source,'utf8');
assert.equal(raw.split(before).length,2);
const unsafe=raw.replace(before,after);
assert.equal(unsafe.replace(after,before),raw);
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'skipeon-v6-webcrypto-neg-'));
try {
 const bad=path.join(dir,'unsafe-source-user-key-validation.js');
 fs.writeFileSync(bad,unsafe);
 let detected=0;
 for(const lane of ['PRIMARY','IDENTICAL']){
  const fixture=path.join(__dirname,lane,'qa1384_v6_provenance62.cjs');
  const proto=path.join(root,'tests/qa132',lane,'qa1059_occurrence_owner.cjs');
  assert.equal(sha(fixture),FIX);assert.equal(sha(proto),PROTO);
  const receipt=path.join(dir,lane+'.json');
  const z=cp.spawnSync(process.execPath,[fixture,bad,proto,receipt],
    {cwd:root,windowsHide:true,encoding:'utf8',timeout:90000,maxBuffer:2*1024*1024});
  assert.equal(z.error,undefined,String(z.error||''));
  assert.equal(z.status,1,lane+' must fail two source safety assertions');
  const r=JSON.parse(fs.readFileSync(receipt,'utf8'));
  assert.equal(r.totalCases,62);assert.equal(r.passing,60);assert.equal(r.failing,2);
  const rejected=r.cases.filter(x=>!x.pass).map(x=>x.name).sort();
  assert.deepEqual(rejected,[
   'source-exact browser rejects duplicated archived user key',
   'source-exact browser rejects noncanonical serialized user keys'
  ]);
  detected+=rejected.length;
 }
 assert.equal(detected,4);
 assert.equal(sha(source),SRC);
 console.log('QA1385_V6_WEBCRYPTO_UNSAFE_PROVENANCE_DETECTED_NONRELEASE '+
   JSON.stringify({sourceSHA256:SRC,unsafeMutationsDetected:detected,
     originalAssertionsUnchanged:true,physicalSends:0,release:'BLOCKED'}));
} finally {fs.rmSync(dir,{recursive:true,force:true});}
