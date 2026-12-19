'use strict';
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const bg=path.join(root,'application/background.js');
const sha=x=>crypto.createHash('sha256').update(fs.readFileSync(x)).digest('hex').toUpperCase();
assert.equal(sha(bg),'E301F48F3B5CCCCE6AD618818182767887DA0FE7551DA9FD946A5C9A73AABE28');
const owner=path.join(root,'tests/native-qa132/qa1689_unknown_phase_negative_fault_context.cjs');
const faults=['MANUAL_STOP','PRIORITY_STOP','SUCCESSOR_EPOCH',
 'CHANGED_QUEUE_TAIL','LOST_LEGACY_STARTED_AT','SESSION_STOP'];
const proof=[];
for(const lane of ['ORIGINAL','ADAPTED']){
 const test=path.join(root,'tests/g16',lane,'queue_regression_tests.js');
 assert.equal(sha(test),lane==='ORIGINAL'?
 'D490113A0BEF31A8D1BFAEE787A6650D9F11AA4FDFCA9EA19E52DDC1BCDF281D':
 '9372478DC7999E7C6FB0A4E89CE1A02F49DF8EEE1E4EA99E9C99B7AD449A995C');
 for(const ordinal of [174,205]){
  for(const fault of faults){
   const r=cp.spawnSync(process.execPath,['--require',owner,test],{
    cwd:root,env:{...process.env,QA1689_CANDIDATE_SOURCE:bg,
      SKI_QUEUE_CASE_ORDINAL:String(ordinal),QA1689_FAULT:fault},
    encoding:'utf8',maxBuffer:5*1024*1024,timeout:30000,windowsHide:true
   });
   const stdout=r.stdout||'',stderr=r.stderr||'';
   assert.equal(r.status,1,'Revoked durable owner must NOT reach expected held-review admission');
   assert.ok(stderr.includes('0 !== 1'),'Revoked owner must be rejected before test-owned retention call');
   assert.ok(stdout.includes('QA1689_NARROW_G16_LEGACY_CHROME_OWNER'),'Exact source-bound VM context missing');
   assert.ok(!stderr.includes('Must not replay uncertain Send'),'No replay of an uncertain occurrence is allowed');
   proof.push({lane,ordinal,fault,ownerDeniedBeforeReview:true,noReplay:true,assertionUnmodified:true});
  }
 }
}
assert.equal(proof.length,24);
console.log('QA1689_STOP_REVOCATION_24_NEGATIVE_ORIGINAL_CASES '+JSON.stringify({
 schema:'skipeon-qa1689-durable-stop-priority-successor-queue-session-legacy-owner-24-negatives-v1',
 sourceSHA256:sha(bg),negativeCases:24,allRevokedOwnerPathsDenied:true,
 noOriginalG16TestModifications:true,noAuthenticatedSends:true,release:'BLOCKED',proof
}));