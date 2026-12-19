'use strict';
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex').toUpperCase();
const source=fs.readFileSync(path.join(root,'tests/g16/background.js'));
assert.equal(hash(source),'3718F69280F5A51C3C8C9DF20E0F3804133AE36931D4E26DA48B0004FEBDF65A','Host must execute frozen G16 on exact QA1682 background');
const cases=[
 {ordinal:11,name:'Durable pre-click write occurs before any injected send attempt',
  error:'ReferenceError: requireManualReview is not defined',root:'EXTRACTED_VM_DEPENDENCY_NOT_LOADED'},
 {ordinal:157,name:'Durable positive Send acknowledgment commits WAITING before modifying active worker',
  error:'ReferenceError: exactReadyPostwriteOwner is not defined',root:'EXTRACTED_VM_DEPENDENCY_NOT_LOADED'},
 {ordinal:301,name:'Unchanged busy READY generation stages only untouched head after durable stall',
  error:'TypeError: ctx.stageUnchangedBusyReadyRollover is not a function',root:'RETIRED_STAGING_API'},
 {ordinal:317,name:'Unstable assistant cannot roll over changed user or committed Send',
  error:'TypeError: ctx.stageUnstableReadyAssistantRollover is not a function',root:'RETIRED_STAGING_API'}
];
const logs=[];
for(const lane of ['ORIGINAL','ADAPTED']){
 const f=path.join(root,'tests/g16',lane,'queue_regression_tests.js');
 assert.equal(hash(fs.readFileSync(f)),lane==='ORIGINAL'?
 'D490113A0BEF31A8D1BFAEE787A6650D9F11AA4FDFCA9EA19E52DDC1BCDF281D':
 '9372478DC7999E7C6FB0A4E89CE1A02F49DF8EEE1E4EA99E9C99B7AD449A995C');
 for(const c of cases){
  const r=cp.spawnSync(process.execPath,[f],{
    cwd:root,env:{...process.env,SKI_QUEUE_CASE_ORDINAL:String(c.ordinal)},
    encoding:'utf8',maxBuffer:8*1024*1024,timeout:30000,windowsHide:true
  });
  assert.equal(r.status,1,'A mandatory frozen G16 defect was unexpectedly hidden or healed without independent review');
  const out=(r.stdout||'')+'\n'+(r.stderr||'');
  assert.ok(out.includes('FAIL '+c.name),'Exact original G16 case was not executed: '+c.name);
  assert.ok(out.includes(c.error),'Source-bound failure fingerprint changed for '+c.name);
  assert.ok(!out.includes('PASS '+c.name),'Mandatory frozen G16 case must not be relabeled PASS');
  logs.push({lane,ordinal:c.ordinal,name:c.name,error:c.error,root:c.root,
    frozenOriginalStillFails:true});
 }
}
assert.equal(logs.length,8);
console.log('QA1683_EIGHT_FROZEN_G16_RED_REPRODUCTIONS '+JSON.stringify({
 schema:'skipeon-qa1683-eight-frozen-root-failures-explicitly-not-waived-v1',
 backgroundSHA256:hash(source),frozenFailures:8,pairedCaseIdentities:4,
 noOriginalAssertionChanges:true,waivers:0,authenticatedSends:0,
 mandatoryOriginalG16Result:'STILL_FAILED',release:'BLOCKED',logs
}));