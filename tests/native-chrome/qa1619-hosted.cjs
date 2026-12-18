'use strict';
// Every original QA1619 assertion remains byte-identical. Also derive a
// candidate-source copy changing ONLY the SHA identity, never the behavior
// assertions; test-owned copies are deleted after qualification.
const assert=require('node:assert/strict'),path=require('node:path'),
 fs=require('node:fs'),crypto=require('node:crypto'),cp=require('node:child_process');
const root=path.resolve(__dirname,'../..');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const shaText=t=>crypto.createHash('sha256').update(t).digest('hex').toUpperCase();
const fixtureSHA='0FE0653597F006C710366A4F24A4A96BB0C30B6C2FCE6A3F84ADC83646488D46';
const historicalTestSHA='7EBD8F8C50C17CF7906CB2C5547C6F4D0283B026F2712989F6803A0B77797CF0';
const candidateTestSHA='3449C6FB3041C43EDDE5E5AA545CB5613ADF595294E16413EBEA393ACFA4745E';
const predecessorBG='18A3AEAA92211958F6B39DAEE87BF39D59EE61A7B208AD64A75D62D70A756DB2';
const currentBG='AD7F8B3E8E575479DB446E79AEB38E215A9FF98DFAA0368214075A0F2D579460';
const candidateFile=path.join(root,'tests/application-hosted.mjs');
assert.equal(sha(path.join(root,'application/background.js')),currentBG);
assert.equal(sha(candidateFile),candidateTestSHA);
const current=fs.readFileSync(candidateFile,'utf8');
assert.equal(current.split(currentBG).length-1,1,'one exact background source pin');
const previous=current.replace(currentBG,predecessorBG);
assert.equal(shaText(previous),historicalTestSHA,'historical source restored byte-exact');
assert.equal(previous.replace(predecessorBG,currentBG),current,'same executable test body');
let total=0, historicalPass=0,currentPass=0;
const owned=fs.mkdtempSync(path.join(__dirname,'qa1636-owned-'));
try{
 for(const [variant,source,expected] of [
   ['HISTORICAL',previous,historicalTestSHA],
   ['CANDIDATE',current,candidateTestSHA]
 ]){
  const site=path.join(owned,variant);
  const target=path.join(site,'tests/application-hosted.mjs');
  fs.mkdirSync(path.dirname(target),{recursive:true});
  fs.writeFileSync(target,source,'utf8');
  assert.equal(sha(target),expected,'source version identity preserved');
  for(const lane of ['PRIMARY','IDENTICAL']){
   const original=path.join(__dirname,lane,'qa1619_mv3_source_worker_attach_11.cjs');
   assert.equal(sha(original),fixtureSHA,'original frozen fixture SHA');
   const code=fs.readFileSync(original,'utf8');
   assert.equal(code.split(historicalTestSHA).length-1,1,'one source SHA pin only');
   const executable=variant==='CANDIDATE'
    ? code.replace(historicalTestSHA,candidateTestSHA) : code;
   assert.equal(executable.replace(candidateTestSHA,historicalTestSHA),code,
     'candidate fixture differs only in the source identity literal');
   const file=path.join(site,'tests/native-chrome',lane,'qa1619_mv3_source_worker_attach_11.cjs');
   fs.mkdirSync(path.dirname(file),{recursive:true});
   fs.writeFileSync(file,executable,'utf8');
   if(variant==='HISTORICAL')assert.equal(sha(file),fixtureSHA);
   const p=cp.spawnSync(process.execPath,[file],{
     cwd:site,encoding:'utf8',timeout:30000,windowsHide:true});
   assert.equal(p.status,0,variant+'/'+lane+': '+String(p.stderr||'').slice(-1350));
   const marker='QA1619_MV3_ATTACH_SOURCE_EXACT ';
   const line=String(p.stdout).split(/\r?\n/).find(x=>x.startsWith(marker));
   assert.ok(line,variant+'/'+lane+' case output missing');
   const result=JSON.parse(line.slice(marker.length));
   assert.equal(result.testSHA256,expected);
   assert.equal(result.passed,11);
   assert.equal(result.failed,0);
   assert.equal(result.retryOnlyExactMissingTarget,true);
   assert.equal(result.maxAttempts,3);
   assert.equal(result.unrelatedErrorsFailClosed,true);
   total+=result.passed;
   if(variant==='HISTORICAL')historicalPass+=result.passed;
   else currentPass+=result.passed;
  }
 }
 assert.equal(historicalPass,22);
 assert.equal(currentPass,22);
 assert.equal(total,44);
 console.log('QA1636_DUAL_CHROME_WORKER_ATTACH '+JSON.stringify({
  historicalTestSHA256:historicalTestSHA,
  currentTestSHA256:candidateTestSHA,
  backgroundSHA256:currentBG,
  frozenFixtureSHA256:fixtureSHA,
  historicalFrozenTestsPassed:historicalPass,
  exactCurrentSourceTestsPassed:currentPass,
  passed:total,total,failed:0,
  onlySourceSHAChangedBetweenVariants:true,
  allSafetyAssertionsUnchanged:true,
  physicalAuthenticatedSends:0,release:'BLOCKED'
 }));
}finally{
 fs.rmSync(owned,{recursive:true,force:true});
}
