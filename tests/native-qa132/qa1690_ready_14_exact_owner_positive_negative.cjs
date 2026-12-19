'use strict';
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),
 crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const source=path.join(root,'application/background.js');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
assert.equal(sha(source),'E301F48F3B5CCCCE6AD618818182767887DA0FE7551DA9FD946A5C9A73AABE28');
const fragment=path.join(root,'tests/native-qa132/qa1690_frozen_ready_idle_postwrite_stop_faults.cjs');
const faults=['NONE','MANUAL_STOP','PRIORITY_STOP','SUCCESSOR_EPOCH',
 'CHANGED_QUEUE_HEAD','SESSION_STOP','IS_RUNNING_REVOKED'];
const results=[];
for(const lane of ['ORIGINAL','ADAPTED']){
 const fixture=path.join(root,'tests/g16',lane,'queue_regression_tests.js');
 assert.equal(sha(fixture),lane==='ORIGINAL'?
  'D490113A0BEF31A8D1BFAEE787A6650D9F11AA4FDFCA9EA19E52DDC1BCDF281D':
  '9372478DC7999E7C6FB0A4E89CE1A02F49DF8EEE1E4EA99E9C99B7AD449A995C');
 for(const fault of faults){
  const env={...process.env,QA1690_SOURCE:source,
   QA1690_FAULT:fault,SKI_QUEUE_CASE_ORDINAL:'8'};
  const p=cp.spawnSync(process.execPath,['--require',fragment,fixture],{
   cwd:root,env,encoding:'utf8',timeout:35000,windowsHide:true,maxBuffer:6*1024*1024
  });
  const stdout=p.stdout||'',stderr=p.stderr||'';
  const marker=stdout.split('\n').find(line=>line.startsWith('QA1690_ORIGINAL_READY_EXACT_CHROME_OWNER '));
  assert.ok(marker,'Current-source postwrite READY owner not independently exercised');
  const m=JSON.parse(marker.slice('QA1690_ORIGINAL_READY_EXACT_CHROME_OWNER '.length));
  assert.equal(m.fault,fault);
  assert.ok(m.localReads>=1);
  if(fault==='NONE'){
   assert.equal(p.status,0,'Valid physical owner should permit exact original assistant READY case');
   assert.ok(stdout.includes('REGRESSION RESULTS: 1/1 passed'));
   assert.equal(m.kind,'ASSISTANT');
   assert.ok(m.localReads>=9&&m.sessionReads>=9,'Three complete durable postwrite reads expected');
  } else {
   assert.equal(p.status,1,'Revoked Stop/priority/epoch/queue/session owner must deny original READY case');
   assert.ok(stdout.includes('REGRESSION RESULTS: 0/1 passed'));
   assert.ok(stderr.includes("Cannot read properties of null (reading 'kind')"),
    'Original source assertion must fail from exactly denied READY, not unrelated errors');
   assert.equal(m.admissionDenied,true);
   assert.equal(m.kind,null);
  }
  results.push({lane,fault,status:fault==='NONE'?'QUALIFIED_OWNER_READY':'REVOKED_OWNER_DENIED',
   actualSourcePostwriteReadback:true,originalFrozenAssertionUnmodified:true,
   noAuthenticatedSend:true});
 }
}
assert.equal(results.length,14);
console.log('QA1690_CURRENT_SOURCE_READY_2_POSITIVE_12_STOP_OWNER_NEGATIVES '+JSON.stringify({
 schema:'skipeon-qa1690-current-source-original-test8-exact-READY-postwrite-stop-owner-14-case-matrix-v1',
 sourceSHA256:sha(source),cases:14,validOwnerCases:2,negativeStopOwnerCases:12,
 originalG16FixtureIdentitiesImmutable:true,notAReleaseG16Waiver:true,
 noPhysicalSend:true,release:'BLOCKED',results
}));
