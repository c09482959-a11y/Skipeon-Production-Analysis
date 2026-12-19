'use strict';
const assert=require('node:assert/strict'),crypto=require('node:crypto'),
 fs=require('node:fs'),path=require('node:path'),os=require('node:os'),
 cp=require('node:child_process');
const root=path.resolve(__dirname,'../..');
const app=path.join(root,'application/background.js');
const fixture=path.join(__dirname,'qa1751_crlf_source14.cjs');
const historicalFixture=path.join(__dirname,'qa1177-exact-source.cjs');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const SOURCE='EF78C7F71E61BDAB230DB76E2AF0AF91C78209E7C8D5C46039E175D07CDC54C7';
const FIXTURE='C0B774A321A6FBBEB4105201EB900D5A98D610D7A7EE21249E41E06C922CF76D';
const HISTORICAL_FIXTURE='0D6B38F769EC822437D32B22135AC7C9A05A5D2BC695D48A72794F1C16F50990';
assert.equal(sha(app),SOURCE,'EXACT_NATIVE_ARCHIVE_SOURCE_SHA_MISMATCH');
assert.equal(sha(historicalFixture),HISTORICAL_FIXTURE,'HISTORICAL_ARCHIVE_FIXTURE_DRIFT');
assert.equal(sha(fixture),FIXTURE,'EXACT_NATIVE_ARCHIVE_FIXTURE_SHA_MISMATCH');
const tmp=fs.mkdtempSync(path.join(__dirname,'qa1179-results-'));
const rows=[];
try {
 for(const lane of ['PRIMARY','IDENTICAL']){
  const result=path.join(tmp,lane+'.json');
  const run=cp.spawnSync(process.execPath,[fixture,app,result],
   {cwd:root,windowsHide:true,encoding:'utf8',timeout:45000});
  assert.equal(run.error,undefined,String(run.error||''));
  assert.equal(run.status,0,lane+' '+run.stdout+' '+run.stderr);
  const proof=JSON.parse(fs.readFileSync(result,'utf8'));
  assert.equal(proof.sourceSHA256,SOURCE);
  assert.equal(proof.cases.length,7);
  assert.equal(proof.totalPredicates,14);
  assert.equal(proof.passing,14);
  assert.equal(proof.failing,0);
  assert.equal(proof.nativeSends,0);
  assert.equal(proof.installedChanged,false);
  assert.ok(proof.cases.every(c=>c.pass813&&c.pass867));
  for(const name of [
    'alternate message same physical click must deny',
    'replayable duplicate same physical click must deny',
    'denied possibleSend duplicate same physical click must deny',
    'replayable conflicting alternate-message click must deny']){
    const c=proof.cases.find(x=>x.name===name);
    assert.ok(c&&c.actual813Denied&&c.actual867Denied);
  }
  rows.push({lane,cases:14,fixtureSHA256:FIXTURE,sourceSHA256:SOURCE});
 }
 assert.equal(rows.reduce((n,x)=>n+x.cases,0),28);
 console.log('QA1179_NATIVE_ARCHIVE_SOURCE_EXACT '+JSON.stringify({
   sourceSHA256:SOURCE,fixtureSHA256:FIXTURE,pairedCasesPassing:28,
   nativeSends:0,installedProduction:false,QA132MultiItemStillOpen:true,
   release:'BLOCKED',rows}));
}finally{
 fs.rmSync(tmp,{recursive:true,force:true});
}
