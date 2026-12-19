'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),
 cp=require('node:child_process'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..');
const hash=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const source=path.join(root,'application/background.js');
const expectedSource='3718F69280F5A51C3C8C9DF20E0F3804133AE36931D4E26DA48B0004FEBDF65A';
assert.equal(hash(source),expectedSource,'Wrong candidate runtime');
assert.equal(hash(path.join(root,'tests/g16/background.js')),expectedSource,
  'Frozen G16 must load the exact application candidate');
const loader=path.join(root,'tests/native-qa132/qa1684_strict_original_vm_context_loader.cjs');
const loaderText=fs.readFileSync(loader,'utf8');
assert.ok(loaderText.includes("assert.equal(ctx.chrome,undefined"),'Explicit Chrome fixtures must remain authoritative');
assert.ok(loaderText.includes('if(result===true)accepted='),'Persistence failure cannot become durable owner');
const cases=[
 {ordinal:11,name:'Durable pre-click write occurs before any injected send attempt',
  missing:'ReferenceError: requireManualReview is not defined'},
 {ordinal:157,name:'Durable positive Send acknowledgment commits WAITING before modifying active worker',
  missing:'ReferenceError: exactReadyPostwriteOwner is not defined'}
];
const observations=[];
for(const lane of ['ORIGINAL','ADAPTED']){
 const f=path.join(root,'tests/g16',lane,'queue_regression_tests.js');
 assert.equal(hash(f),lane==='ORIGINAL'?
 'D490113A0BEF31A8D1BFAEE787A6650D9F11AA4FDFCA9EA19E52DDC1BCDF281D':
 '9372478DC7999E7C6FB0A4E89CE1A02F49DF8EEE1E4EA99E9C99B7AD449A995C',
 'Original G16 case assertions changed');
 for(const item of cases){
  const env={...process.env,SKI_QUEUE_CASE_ORDINAL:String(item.ordinal),QA1683_CURRENT_SOURCE:source};
  const baseline=cp.spawnSync(process.execPath,[f],{
    cwd:root,env,encoding:'utf8',maxBuffer:8*1024*1024,timeout:30000,windowsHide:true
  });
  const b=(baseline.stdout||'')+'\n'+(baseline.stderr||'');
  assert.equal(baseline.status,1,'Frozen baseline must reproduce original error');
  assert.ok(b.includes('FAIL '+item.name)&&b.includes(item.missing),
    'Original expected missing owner was not reproduced');
  const corrected=cp.spawnSync(process.execPath,['--require',loader,f],{
    cwd:root,env,encoding:'utf8',maxBuffer:8*1024*1024,timeout:30000,windowsHide:true
  });
  const c=(corrected.stdout||'')+'\n'+(corrected.stderr||'');
  assert.equal(corrected.status,0,
    'Source-exact adapter failed mandatory assertion: '+item.name+' '+c.slice(-1500));
  assert.ok(c.includes('PASS '+item.name)&&c.includes('REGRESSION RESULTS: 1/1 passed'),
    'Mandatory assertion was not actually executed to PASS');
  observations.push({lane,ordinal:item.ordinal,name:item.name,
   baseline:'FROZEN_RED',sourceExactContext:'SAME_FROZEN_ASSERTION_GREEN',
   unmodifiedOriginalFixture:true,physicalSends:0});
 }
}
assert.equal(observations.length,4);
console.log('QA1684_FOUR_ORIGINAL_FROZEN_G16_SOURCE_EXACT_CONTEXT_REPAIRS '+JSON.stringify({
 schema:'skipeon-qa1684-unmodified-original-G16-red-green-context-parity-v1',
 candidateSHA256:expectedSource,originalBaselineRed:4,sourceExactContextGreen:4,
 originalTestAssertionsModified:false,explicitBrowserMocksNotOverwritten:true,
 noCommitBeforePersistAcknowledged:true,authenticatedPhysicalSends:0,
 completeOriginal324:'STILL_UNQUALIFIED',completeAdapted324:'STILL_UNQUALIFIED',
 release:'BLOCKED',observations
}));