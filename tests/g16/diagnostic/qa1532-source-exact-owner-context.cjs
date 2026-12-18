'use strict';
// QA1532: deterministic, optional, nonrelease G16 diagnosis. The ORIGINAL and
// ADAPTED release suite files in this public analysis repo are never patched.
// Only two known, pre-native-owner test doubles receive the independently
// reviewed diagnostic setup, with all 324 assertions/case names intact.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const cp=require('node:child_process');
const crypto=require('node:crypto');
const root=path.resolve(__dirname,'..','..','..');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
const known={
 ORIGINAL:{
  frozenSHA:'D490113A0BEF31A8D1BFAEE787A6650D9F11AA4FDFCA9EA19E52DDC1BCDF281D',
  patchedSHA:'8181D10C438F3E235F61EC6C5C8F322F69D99F2142D427ADCA660FD47EF7EAA0',
  patchSHA:'CF7C6FF1D1E05891921207E606BA961A896D2DF078CC816913E33559BA183E3E'
 },
 ADAPTED:{
  frozenSHA:'9372478DC7999E7C6FB0A4E89CE1A02F49DF8EEE1E4EA99E9C99B7AD449A995C',
  patchedSHA:'A5038CA01DF41D2B7C846390A87D43F668DACCCF1FBEC962CC823D9D259FEB4E',
  patchSHA:'D7D504A2377AEBA6CE5C050377122E21C23E770175E243615423D86854483742'
 }
};
const requested=process.argv[2];
assert.ok(Object.hasOwn(known,requested),'Explicit ORIGINAL or ADAPTED lane required');
const lane=known[requested];
const parentSource=fs.readFileSync(path.join(root,'application','background.js'));
assert.equal(sha(parentSource),'F2AE77AB829588F2989D18F7E2FBE83E72D8CD8CC76740B493D23DEB80B6E549',
 'Diagnostic cannot analyze wrong candidate');
const frozenPath=path.join(root,'tests','g16',requested,'queue_regression_tests.js');
const frozen=fs.readFileSync(frozenPath);
assert.equal(sha(frozen),lane.frozenSHA,'MANDATORY_FROZEN_G16_CHANGED');
const patchPath=path.join(__dirname,requested+'.patch');
assert.equal(sha(fs.readFileSync(patchPath)),lane.patchSHA,'QA1532_DIAGNOSTIC_PATCH_MUTATED');
// Capture test names from immutable original, not the diagnostic patch.
const frozenText=frozen.toString('utf8').replace(/\r\n/g,'\n');
const allNames=[...frozenText.matchAll(/await test\('([^']+)'/g)].map(x=>x[1]);
assert.equal(allNames.length,324);
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'skipeon-qa1532-g16-'));
try{
 const laneDir=path.join(temp,requested);
 fs.mkdirSync(laneDir);
 fs.writeFileSync(path.join(temp,'background.js'),parentSource);
 const candidate=path.join(laneDir,'queue_regression_tests.js');
 fs.writeFileSync(candidate,frozenText);
 const patch=cp.spawnSync('git',['apply','--whitespace=nowarn',patchPath],{
  cwd:temp,windowsHide:true,encoding:'utf8',timeout:30000
 });
 assert.equal(patch.error,undefined,'git executable failed '+String(patch.error||''));
 assert.equal(patch.status,0,'EXACT_DIAGNOSTIC_PATCH_NOT_APPLICABLE '+patch.stderr);
 // Git for Windows can normalize patch output to CRLF under core.autocrlf.
 // Verify the canonical UTF-8 LF representation, then execute exact bytes.
 const amended=Buffer.from(fs.readFileSync(candidate).toString('utf8').replace(/\r\n/g,'\n'),'utf8');
 assert.equal(sha(amended),lane.patchedSHA,'QA1532_PATCHED_FIXTURE_DIGEST_MISMATCH');
 fs.writeFileSync(candidate,amended);
 assert.equal((amended.toString('utf8').match(/assert\./g)||[]).length,
  (frozenText.match(/assert\./g)||[]).length,'TEST_ASSERTION_WEAKENED');
 assert.equal((amended.toString('utf8').match(/await test\(/g)||[]).length,324,'MANDATORY_324_CASES_CHANGED');
 const run=cp.spawnSync(process.execPath,[candidate],{
  cwd:laneDir,windowsHide:true,encoding:'utf8',
  timeout:120000,maxBuffer:10*1024*1024
 });
 assert.equal(run.error,undefined,'G16 diagnostic VM execution failed '+String(run.error||''));
 assert.equal(run.status,1,'Expected G16 mandatory failures; never misstate full clearance');
 const output=run.stdout||'';
 const errors=run.stderr||'';
 const m=output.match(/REGRESSION RESULTS:\s*(\d+)\/324 passed/);
 assert.ok(m,'NO_DIAGNOSTIC_324_CASE_SUMMARY');
 assert.equal(Number(m[1]),233,'DIAGNOSTIC_PASS_COUNT_DRIFT');
 const getNames=(stream,prefix)=>{
  const arr=[];
  for(const line of stream.split(/\r?\n/)){
   if(!line.startsWith(prefix+' '))continue;
   const txt=line.slice(prefix.length+1);
   const matches=allNames.filter(n=>txt.startsWith(n)&&
     (txt.length===n.length||txt[n.length]===' '));
   assert.ok(matches.length,'UNMAPPED_G16_'+prefix+'_'+txt.slice(0,100));
   arr.push(matches.sort((a,b)=>b.length-a.length)[0]);
  }
  return arr;
 };
 const passing=getNames(output,'PASS');
 const failing=getNames(errors,'FAIL');
 assert.equal(passing.length,233,'DIAGNOSTIC_PASS_DETAILS_INCOMPLETE');
 assert.equal(failing.length,91,'DIAGNOSTIC_FAIL_DETAILS_INCOMPLETE');
 const digest=sha(Buffer.from(failing.join('\n'),'utf8'));
 assert.equal(digest,'0F4C4F8F647AB872AD0FBB7AB2DC2A2C51CE719AAD8DDA6F65117DB0DF1BB1CD',
  'HISTORICAL_91_FAILURE_POPULATION_CHANGED');
 for(const expectedName of [
  'Durable pre-click write occurs before any injected send attempt',
  'Durable positive Send acknowledgment commits WAITING before modifying active worker'
 ])assert.ok(passing.includes(expectedName),'KNOWN_ACK_OWNER_CASE_STILL_FAILING_'+expectedName);
 assert.equal(sha(fs.readFileSync(frozenPath)),lane.frozenSHA);
 console.log('QA1532_G16_DIAGNOSTIC_ONLY_'+requested+' '+JSON.stringify({
  schema:'QA1532-fail-closed-source-bound-original-324-legacy-owner-context-diagnostic-v1',
  candidateSHA256:sha(parentSource),frozenG16SHA256:lane.frozenSHA,
  patchedOnlyIsolatedTemporaryFixtureSHA256:lane.patchedSHA,
  originalAssertionsUnmodified:true,
  diagnosticPass:passing.length,diagnosticFail:failing.length,
  exactHistoricalFailureNamesAndOrderSHA256:digest,
  sourceUnmodified:true,
  requiredOriginalG16GateStillFails:true,authenticatedSends:0,
  release:'BLOCKED'
 }));
}finally{fs.rmSync(temp,{recursive:true,force:true});}
