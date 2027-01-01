
'use strict';
// Nonrelease one-process-per-mutant sensitivity test. All mutations in OS temp.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const cp=require('node:child_process');
const root=__dirname;
const harness=fs.readFileSync(path.join(root,'HANDSHAKE_FROZEN_CANDIDATE_PARITY.cjs'));
const candidate=fs.readFileSync(path.join(root,'CANDIDATE/update_handshake.js'),'utf8');
const files=['update_handshake.js','update_coordinator.js','update_marker_reader.js'];
const mutations=[
 ['primary_pass_authorization','a.primaryPassed===true','true'],
 ['identical_pass_authorization','a.identicalPassed===true','true'],
 ['binding_authenticity','a.binding===U.binding(m)','true'],
 ['qualification_digest_validity','HASH.test(a.qualificationSHA256)','true'],
 ['drain_cannot_be_skipped','!await a.requestDrain(m.generation,h)','false'],
 ['verified_identity_required','id.workerVersion!==m.toVersion','false'],
 ['payload_integrity_required','!await U.verifyPayload(m,readFile,hash)','false']
];
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'skipeon-handshake-mutation-'));
try {
 const results=[];
 for(const [name,needle,replacement] of mutations){
  assert.equal(candidate.split(needle).length,2,'NONUNIQUE_MUTATION_TARGET_'+name);
  const dir=path.join(temp,name);
  for(const sub of ['FROZEN','CANDIDATE']) {
   fs.mkdirSync(path.join(dir,sub),{recursive:true});
   for(const f of files) fs.copyFileSync(path.join(root,sub,f),path.join(dir,sub,f));
  }
  fs.writeFileSync(path.join(dir,'CANDIDATE','update_handshake.js'),candidate.replace(needle,replacement));
  fs.writeFileSync(path.join(dir,'HANDSHAKE_FROZEN_CANDIDATE_PARITY.cjs'),harness);
  fs.writeFileSync(path.join(dir,'package.json'),'{"type":"commonjs"}\n');
  const run=cp.spawnSync(process.execPath,[path.join(dir,'HANDSHAKE_FROZEN_CANDIDATE_PARITY.cjs')],{
   cwd:dir,encoding:'utf8',timeout:20000,maxBuffer:1024*1024
  });
  const detected=run.status!==0 && (run.stderr||'').includes('AssertionError');
  assert.ok(detected,'UNDETECTED_CRITICAL_HANDSHAKE_MUTANT_'+name);
  results.push({name,detected});
 }
 console.log(JSON.stringify({passed:results.length,total:7,allMutantsDetected:true,results}));
} finally {
 fs.rmSync(temp,{recursive:true,force:true});
}
