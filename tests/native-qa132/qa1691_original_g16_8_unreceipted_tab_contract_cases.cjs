'use strict';
const path=require('node:path'),fs=require('node:fs'),cp=require('node:child_process'),
 assert=require('node:assert/strict'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..');
const bg=path.join(root,'application/background.js');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
assert.equal(sha(bg),'E301F48F3B5CCCCE6AD618818182767887DA0FE7551DA9FD946A5C9A73AABE28',
 'QA1691 tests must bind the exact unchanged QA1688 source');
const selected=new Map([
 [113,'Lost exact ChatGPT conversation is automatically recreated without a popup'],
 [114,'Missing virgin chat tab is recreated only before any submission attempt'],
 [138,'Chrome provisional new-tab URL never corrupts canonical conversation target'],
 [143,'Accepted rebound commits tab identity before it becomes active']
]);
const preloader=path.join(root,'tests/native-qa132/qa1691_four_unreceipted_newtab_original_case_negatives.cjs');
const outcomes=[];
for(const lane of ['ORIGINAL','ADAPTED']){
 const fixture=path.join(root,'tests/g16',lane,'queue_regression_tests.js');
 assert.equal(sha(fixture),lane==='ORIGINAL'?
  'D490113A0BEF31A8D1BFAEE787A6650D9F11AA4FDFCA9EA19E52DDC1BCDF281D':
  '9372478DC7999E7C6FB0A4E89CE1A02F49DF8EEE1E4EA99E9C99B7AD449A995C',
  'No original or adapted G16 assertion or source was altered');
 for(const [ordinal,name] of selected){
  const r=cp.spawnSync(process.execPath,['--require',preloader,fixture],{
   cwd:root,windowsHide:true,encoding:'utf8',timeout:30000,maxBuffer:5*1024*1024,
   env:{...process.env,QA1691_CURRENT_SOURCE:bg,SKI_QUEUE_CASE_ORDINAL:String(ordinal)}
  });
  const stdout=r.stdout||'',stderr=r.stderr||'';
  assert.equal(r.status,1,'Historic unsafe tab-creation expectation must not be reported as a source pass');
  assert.ok(stdout.includes('REGRESSION RESULTS: 0/1 passed'),'Original G16 assertion must remain failed, not waived');
  const raw=stdout.split('\n').filter(x=>x.startsWith('QA1691_ORIGINAL_FROZEN_TAB_SOURCE_ADJUDICATION '));
  assert.equal(raw.length,1,'Must execute actual source resolver for each original case');
  const proof=JSON.parse(raw[0].slice('QA1691_ORIGINAL_FROZEN_TAB_SOURCE_ADJUDICATION '.length));
  assert.equal(proof.originalG16Ordinal,ordinal);
  assert.equal(proof.originalCaseName,name);
  assert.equal(proof.ownerHadPendingReceipt,false);
  assert.equal(proof.actualResolverReturned,'null');
  assert.equal(proof.callsToNewChromeTabCreate,0,
   'No duplicate tab is permitted when old original G16 lacks a durable physical recreation receipt');
  assert.ok(stderr.includes("Cannot read properties of null (reading 'id')"),
    'Only the unchanged historic unsafe tab expectation should cause the deliberate red case');
  outcomes.push({lane,originalG16Ordinal:ordinal,originalCaseName:name,
   currentSourceCorrectlyDeniesUnreceiptedTabCreate:true,
   originalFrozenCaseIsStillFailing:true,physicalTabCreates:0});
 }
}
assert.equal(outcomes.length,8);
console.log('QA1691_ORIGINAL_FROZEN_TAB_RECREATION_8_CAUSAL_CONTRACT_RED '+JSON.stringify({
 schema:'qa1691-exact-current-source-four-unreceipted-G16-tab-contract-conflicts-per-lane-v1',
 sourceSHA256:sha(bg),immutableFrozenOriginalAndAdapted:true,
 pairedCases:8,actualPhysicalTabCreates:0,historicalG16CasesRemainUnwaivedFailing:8,
 thisIsNotAnAcceptedG16TestCorrection:true,
 codeqlBrowserReleaseUnaffected:true,newAuthenticatedSends:0,release:'BLOCKED',outcomes
}));
