'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),
 cp=require('node:child_process'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const bg=path.join(root,'application/background.js');
assert.equal(sha(bg),'50787CC395296D5591E3E638A0207FFD20E433C293EB50DEADE7002B5E1C602E');
const source=fs.readFileSync(bg,'utf8');
const retired=[
 {name:'Unchanged busy READY generation stages only untouched head after durable stall',api:'stageUnchangedBusyReadyRollover'},
 {name:'Busy READY recovery rejects recent, changing, drafted and possibly sent work',api:'stageUnchangedBusyReadyRollover'},
 {name:'Continuously changing assistant output stages a safe untouched rollover',api:'stageUnchangedBusyReadyRollover'},
 {name:'Unstable assistant cannot roll over changed user or committed Send',api:'stageUnstableReadyAssistantRollover'}
];
assert.ok(source.includes('async function recordBusyReadyObservation('));
assert.ok(source.includes('async function recordUnstableReadyAssistantObservation('));
for(const name of new Set(retired.map(t=>t.api)))assert.ok(!source.includes('function '+name+'('),
 'Retired worker API unexpectedly reappeared and may bypass current durable owner guards');
const outcomes=[];
for(const lane of ['ORIGINAL','ADAPTED']){
 const file=path.join(root,'tests/g16',lane,'queue_regression_tests.js');
 assert.equal(sha(file),lane==='ORIGINAL'?
  'D490113A0BEF31A8D1BFAEE787A6650D9F11AA4FDFCA9EA19E52DDC1BCDF281D':
  '9372478DC7999E7C6FB0A4E89CE1A02F49DF8EEE1E4EA99E9C99B7AD449A995C');
 const frozen=fs.readFileSync(file,'utf8');
 for(const item of retired){
  const needle="await test('"+item.name+"'";
  const at=frozen.indexOf(needle);
  assert.ok(at>=0,'Original source G16 case has been deleted: '+item.name);
  const ordinal=(frozen.slice(0,at).match(/await test\('/g)||[]).length+1;
  assert.ok(ordinal>=1&&ordinal<=324);
  const before=frozen.slice(at,at+6500);
  assert.ok(before.includes('ctx.'+item.api+'('),'Frozen case no longer expects retired source API: '+item.name);
  const r=cp.spawnSync(process.execPath,[file],{
   cwd:root,windowsHide:true,encoding:'utf8',timeout:35000,maxBuffer:6*1024*1024,
   env:{...process.env,SKI_QUEUE_CASE_ORDINAL:String(ordinal)}
  });
  const output=r.stdout||'',err=r.stderr||'';
  assert.equal(r.status,1,'Retired original G16 interface must not be silently declared a source success');
  assert.ok(output.includes('REGRESSION RESULTS: 0/1 passed'),'Frozen original case must remain unwaived red');
  assert.ok(err.includes('TypeError'),'Expected exact retired API TypeError, not unrelated failure');
  assert.ok(err.includes('ctx.'+item.api+' is not a function'),'Original G16 expected stale legacy API and current safe source does not expose it');
  outcomes.push({lane,originalCase:item.name,ordinal,legacyAPI:item.api,
   applicationLegacyAPIAbsent:true,originalFrozenTestExpectationsUnmodified:true,
   originalCaseStillFailing:true,releaseGateWaivers:0});
 }
}
assert.equal(outcomes.length,8);
console.log('QA1705_RETIRED_FROZEN_G16_INTERFACE_CAUSAL_PROOF '+JSON.stringify({
 schema:'qa1705-four-original-G16-retired-API-contracts-both-lanes-source-exact-v1',
 sourceSHA256:sha(bg),totalOriginalHistoricalTests:8,uniqueHistoricCaseNames:4,
 currentSourceNewOwnedAPIsExist:true,originalFrozenAssertionsChanged:false,
 mandatoryReleaseG16FailuresUnwaived:true,syntheticSendsCredited:0,release:'BLOCKED',outcomes
}));
