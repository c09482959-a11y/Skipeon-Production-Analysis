'use strict';
// QA1638: exact original and current-source dual-lane safety qualification.
// Never modify or weaken immutable original QA1603/QA1599 fixtures.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),
 crypto=require('node:crypto'),cp=require('node:child_process');
const root=path.resolve(__dirname,'../..');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const shaText=t=>crypto.createHash('sha256').update(t).digest('hex').toUpperCase();
const revision=require('./qa1634_source_exact_read_only_jsdoc_manifest.json');
const candidateFile=path.join(root,'application/background.js');
assert.equal(sha(candidateFile),revision.candidateSourceSHA256);
const candidate=fs.readFileSync(candidateFile,'utf8');
let historical=candidate;
for(const {before,after} of [...revision.replacements].reverse()){
 assert.equal(historical.split(after).length-1,1,'QA1634 original source reconstruction unique');
 historical=historical.replace(after,before);
}
assert.equal(shaText(historical),revision.parentSourceSHA256);
const frozenFixtureSHA='5C88BE6A92E3043EE990DBC47E3A3B6E98AA6BF78AB3FB820148C2A797D6F35C';
const historicalBG=revision.parentSourceSHA256, currentBG=revision.candidateSourceSHA256;
const filename='qa1599_postwrite_create_stop_owner_18.cjs';
let total=0,originalPassed=0,currentPassed=0;
const owned=fs.mkdtempSync(path.join(__dirname,'qa1638-owned-'));
try{
 for(const [variant,background,expectedSource] of [
  ['ORIGINAL',historical,historicalBG],
  ['CURRENT',candidate,currentBG]
 ]){
  const prefix=path.join(owned,variant);
  const app=path.join(prefix,'application/background.js');
  fs.mkdirSync(path.dirname(app),{recursive:true});
  fs.writeFileSync(app,background,'utf8');
  assert.equal(sha(app),expectedSource);
  for(const lane of ['PRIMARY','IDENTICAL']){
   const original=path.join(__dirname,lane,filename);
   assert.equal(sha(original),frozenFixtureSHA,'immutable fixture changed');
   const originalText=fs.readFileSync(original,'utf8');
   assert.equal(originalText.split(historicalBG).length-1,1,
      'historical fixture must contain exactly one prior source pin');
   const variantText=variant==='CURRENT'
     ? originalText.replace(historicalBG,currentBG):originalText;
   assert.equal(variantText.replace(currentBG,historicalBG),originalText,
      'current-source variant differs by only SHA, never test conditions');
   const executable=path.join(prefix,'tests/native-qa132',lane,filename);
   fs.mkdirSync(path.dirname(executable),{recursive:true});
   fs.writeFileSync(executable,variantText,'utf8');
   if(variant==='ORIGINAL')assert.equal(sha(executable),frozenFixtureSHA);
   const job=cp.spawnSync(process.execPath,[executable],{
     cwd:prefix,encoding:'utf8',timeout:30000,windowsHide:true,maxBuffer:6*1024*1024});
   assert.equal(job.status,0,variant+'/'+lane+': '+String(job.stderr||'').slice(-1400));
   const marker='QA1599_PRECREATE_DURABLE_FENCE ';
   const line=String(job.stdout).split(/\r?\n/).find(x=>x.startsWith(marker));
   assert.ok(line,variant+'/'+lane+' positive-negative evidence missing');
   const report=JSON.parse(line.slice(marker.length));
   assert.equal(report.sourceSHA256,expectedSource);
   assert.equal(report.passed,18);
   assert.equal(report.negative,17);
   assert.equal(report.positive,1);
   assert.equal(report.actualPhysicalChatGPTSends,0);
   total+=18;
   if(variant==='ORIGINAL')originalPassed+=18;
   else currentPassed+=18;
  }
 }
 assert.equal(originalPassed,2*18);
 assert.equal(currentPassed,2*18);
 assert.equal(total,4*18);
 console.log('QA1638_DUAL_SOURCE_QA1599 '+JSON.stringify({
  originalBackgroundSHA256:historicalBG,currentBackgroundSHA256:currentBG,
  immutableOriginalFixtureSHA256:frozenFixtureSHA,
  originalCasesPassed:originalPassed,currentCasesPassed:currentPassed,
  passed:total,total,failed:0,allOriginalTestAssertionsUnchanged:true,
  sourceVariantsDiffOnlyInCommentJSDoc:true,
  authenticatedPhysicalSends:0,release:'BLOCKED'
 }));
}finally{fs.rmSync(owned,{recursive:true,force:true});}
