
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const cp=require('node:child_process');
const original=fs.readFileSync(path.join(__dirname,'transport_original.cjs'));
const candidate=fs.readFileSync(path.join(__dirname,'transport_trial.cjs'),'utf8');
const harness=fs.readFileSync(path.join(__dirname,'TRANSPORT_ORIGINAL_CANDIDATE_PARITY.cjs'));
const mutants=[
 ['ignore_envelope_schema',"envelope.schema!=='skipeon-update-envelope-v1'",'false'],
 ['ignore_envelope_kind','envelope.kind!==kind','false'],
 ['bypass_crypto_hmac_verify',"return await cryptoApi.subtle.verify('HMAC',key,bytes(envelope.mac),encoded(kind,envelope.body))?envelope.body:null;",'return envelope.body;'],
 ['allow_invalid_sign_kind',"if(!Object.hasOwn(FILES,kind))throw Error('INVALID_ENVELOPE_KIND');","if(false)throw Error('INVALID_ENVELOPE_KIND');"],
 ['ignore_receipt_binding','receipt.binding!==authorization.binding','false'],
 ['ignore_permission_for_publication',"await e.dir.queryPermission({mode:'readwrite'})!=='granted'",'false'],
 ['ignore_oversize_envelope','f.size>MAX','false']
];
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'skipeon-transport-critical-mutants-'));
try {
 const results=[];
 for(const [name,find,replace] of mutants) {
  assert.equal(candidate.split(find).length,2,'NONUNIQUE_MUTATION_TARGET_'+name);
  const folder=path.join(temp,name);
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder,'transport_original.cjs'),original);
  fs.writeFileSync(path.join(folder,'transport_trial.cjs'),candidate.replace(find,replace));
  fs.writeFileSync(path.join(folder,'TRANSPORT_ORIGINAL_CANDIDATE_PARITY.cjs'),harness);
  const out=cp.spawnSync(process.execPath,[path.join(folder,'TRANSPORT_ORIGINAL_CANDIDATE_PARITY.cjs')],{
   cwd:folder,encoding:'utf8',timeout:25000,maxBuffer:1024*1024});
  const detected=out.status!==0 && (out.stderr||'').includes('AssertionError');
  assert.ok(detected,'UNDETECTED_TRANSPORT_CRITICAL_MUTANT_'+name);
  results.push({name,detected});
 }
 console.log(JSON.stringify({allMutantsDetected:true,passed:results.length,total:7,mutants:results}));
} finally {
 fs.rmSync(temp,{recursive:true,force:true});
}
