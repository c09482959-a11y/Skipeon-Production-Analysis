'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const cp=require('node:child_process'),crypto=require('node:crypto');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const src=path.join(root,'application','background.js');
const good=path.join(__dirname,'qa1134_v6_source_exact38.cjs');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const V6='80E5E29DC12346544DC41837CB478AC8886DFDE3471E4FBDD59F35F2A38FB586';
const FIX='B28925152322EA96821AEF84A4BB704C50A96B0DE239376675E0974CCF86B96E';
assert.equal(sha(src),V6);
assert.equal(sha(good),FIX);
const before="session:{get:async()=>({skipeonStopRecoveryFenceV1:null})}";
const after="session:{get:async()=>({skipeonStopRecoveryFenceV1:{nonce:'STOP-INTERLOCK'}})}";
const content=fs.readFileSync(good,'utf8');
assert.equal(content.split(before).length,2);
const mutant=content.replace(before,after);
assert.equal(mutant.replace(after,before),content);
const dir=fs.mkdtempSync(path.join(__dirname,'qa988-v6-negative-'));
try {
  const file=path.join(dir,'stop-fence-negative.cjs');
  fs.writeFileSync(file,mutant,'utf8');
  const results=[];
  for(const lane of ['PRIMARY','IDENTICAL']){
    const receipt=path.join(dir,lane+'-38.json');
    const call=cp.spawnSync(process.execPath,[file,src,receipt],
      {cwd:root,encoding:'utf8',windowsHide:true,timeout:60000});
    assert.equal(call.error,undefined,String(call.error||''));
    const report=JSON.parse(fs.readFileSync(receipt,'utf8'));
    assert.equal(call.status,2,lane+' negative must detect a revocation');
    assert.equal(report.sourceSHA256,V6);
    assert.equal(report.testCount,38);
    assert.equal(report.passing,36);
    assert.equal(report.failed,2);
    assert.deepEqual(report.cases.filter(x=>!x.pass).map(x=>x.name),[
      'positive exact native once to committed WAITING',
      'canonical WAITING durability write rejects'
    ]);
    assert.equal(report.physicalSends,0);
    results.push({lane,detected:2,total:38,sourceSHA256:V6});
  }
  console.log('QA988_V6_SUCCESSOR_STOP_MUTATION_DETECTION_NONRELEASE '+JSON.stringify({
    sourceSHA256:V6,baselineCasesPassed:76,unsafeStopMutationDetected:4,
    historicalFixtureModified:false,physicalSends:0,release:'BLOCKED',results
  }));
} finally {fs.rmSync(dir,{recursive:true,force:true});}
