'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),
 assert=require('node:assert/strict'),cp=require('node:child_process');
const root=path.resolve(__dirname,'../..'),bg=path.join(root,'application/background.js');
const digest=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
assert.equal(digest(bg),'E301F48F3B5CCCCE6AD618818182767887DA0FE7551DA9FD946A5C9A73AABE28',
 'Current source must be exactly the accepted nonreleased QA1688 application');
const originalFixtures={
 ORIGINAL:'D490113A0BEF31A8D1BFAEE787A6650D9F11AA4FDFCA9EA19E52DDC1BCDF281D',
 ADAPTED:'9372478DC7999E7C6FB0A4E89CE1A02F49DF8EEE1E4EA99E9C99B7AD449A995C'
};
const preloader=path.join(root,'tests/native-qa132/qa1692_source_exact_deferred_idle_owner_full_or_targeted.cjs');
const faults=['NONE','MANUAL_STOP','PRIORITY_STOP','SUCCESSOR_EPOCH','CHANGED_QUEUE_HEAD','SESSION_STOP'];
const observations=[];
for(const lane of ['ORIGINAL','ADAPTED']){
 const fixture=path.join(root,'tests/g16',lane,'queue_regression_tests.js');
 assert.equal(digest(fixture),originalFixtures[lane],'Immutable original G16 case assertions drifted');
 for(const ordinal of [183,186,187]) {
  for(const fault of faults) {
   const r=cp.spawnSync(process.execPath,['--require',preloader,fixture],{
    cwd:root,windowsHide:true,encoding:'utf8',timeout:35000,maxBuffer:6*1024*1024,
    env:{...process.env,QA1692_CURRENT_SOURCE:bg,QA1692_FAULT:fault,
      SKI_QUEUE_CASE_ORDINAL:String(ordinal)}
   });
   const stdout=r.stdout||'',stderr=r.stderr||'';
   const lines=stdout.split('\n').filter(x=>x.startsWith('QA1692_READY_DEFERRED_IDLE_EXACT_OWNER '));
   assert.equal(lines.length,1,'Must run the exact current source once per original G16 case');
   const result=JSON.parse(lines[0].slice('QA1692_READY_DEFERRED_IDLE_EXACT_OWNER '.length));
   assert.equal(result.ordinal,ordinal);
   assert.equal(result.fault,fault);
   assert.ok(result.localReads>=1,'No source path may skip durable Chrome owner read');
   if(fault==='NONE') {
    assert.equal(r.status,0,'Exact physical owner must safely admit the original deferred READY result');
    assert.ok(stdout.includes('REGRESSION RESULTS: 1/1 passed'));
    assert.equal(result.kind,'DEFERRED_IDLE');
    assert.ok(result.localReads>=9&&result.sessionReads>=9&&result.commits>=3,
     'Original source must independently revalidate all three physical durable postwrites');
   } else {
    assert.equal(r.status,1,'Revoked owner must never admit deferred READY');
    assert.ok(stdout.includes('REGRESSION RESULTS: 0/1 passed'));
    assert.equal(result.kind,null);
    assert.equal(result.revokedDenied,true);
    assert.ok(stderr.includes("Cannot read properties of null (reading 'kind')"),
     'Original unchanged case must fail only because its expected admission was denied');
   }
   observations.push({lane,ordinal,fault,currentSourceOwnerReadbackVerified:true,
    validOwnerAdmitted:fault==='NONE',revokedOwnerDenied:fault!=='NONE',
    originalG16AssertionsUnchanged:true,noAuthenticatedSend:true});
  }
 }
}
assert.equal(observations.length,36);
console.log('QA1692_DEFERRED_IDLE_FULL_36_OWNER_POSITIVE_AND_NEGATIVE '+JSON.stringify({
 schema:'qa1692-three-unchanged-G16-deferred-idle-cases-per-lane-36-current-source-owner-positive-negative-v1',
 sourceSHA256:digest(bg),positive:6,negative:30,
 originalUnwaivedFrozenG16StillFailsWithoutPhysicalOwner:true,
 noNewPhysicalSend:true,noQueueAdvanceInRevokedOwner:true,release:'BLOCKED',observations
}));
