'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),
 crypto=require('node:crypto'),cp=require('node:child_process'),path=require('node:path');
const root=path.resolve(__dirname,'../..');
const source=path.join(root,'application/background.js');
const fixture=path.join(__dirname,'qa1751_crlf_source26.cjs');
const historicalFixture=path.join(__dirname,'qa1185-exact-source.cjs');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const SOURCE='DA18DB1D2DBEB35838851AFBBFBBA3F5FCA591203058E8CCBF98CC2DBB28EEFD';
const FIXTURE='62AF03343ED5F53F0CAC48F6FB0C274E17F06B15665FC9E57D9C9C37D18EFED6';
const HISTORICAL_FIXTURE='99B5309A4FFBA06904B6DC113C129D52243182FE998120E43C575B47CA373103';
assert.equal(sha(source),SOURCE);
assert.equal(sha(historicalFixture),HISTORICAL_FIXTURE,'HISTORICAL_LEDGER_FIXTURE_DRIFT');
assert.equal(sha(fixture),FIXTURE);
const tmp=fs.mkdtempSync(path.join(__dirname,'qa1187-results-'));
const rows=[];
try {
 for(const lane of ['PRIMARY','IDENTICAL']){
  const out=path.join(tmp,lane+'.json');
  const run=cp.spawnSync(process.execPath,[fixture,source,out],{
   cwd:root,windowsHide:true,encoding:'utf8',timeout:45000});
  assert.equal(run.error,undefined,String(run.error||''));
  assert.equal(run.status,0,lane+' '+run.stdout+' '+run.stderr);
  const j=JSON.parse(fs.readFileSync(out,'utf8'));
  assert.equal(j.sourceSHA256,SOURCE);
  assert.equal(j.totalPredicates,26);
  assert.equal(j.passing,26);
  assert.equal(j.failing,0);
  assert.equal(j.cases.length,13);
  assert.ok(j.cases.every(x=>x.pass813 && x.pass867));
  for(const name of ['sparse hole after original must deny',
   'sparse hole before original must deny',
   'null historical member must deny',
   'primitive historical member must deny',
   'array historical member must deny',
   'unidentified historical object must deny']){
   const x=j.cases.find(c=>c.name===name);
   assert.ok(x&&x.actual813Denied===true&&x.actual867Denied===true,lane+' '+name);
  }
  assert.equal(j.nativeSends,0);
  assert.equal(j.installedChanged,false);
  rows.push({lane,passed:j.passing,sourceSHA256:SOURCE,fixtureSHA256:FIXTURE});
 }
 assert.equal(rows.reduce((v,x)=>v+x.passed,0),52);
 console.log('QA1187_NATIVE_ARCHIVE_HISTORY_DENSE '+JSON.stringify({
  sourceSHA256:SOURCE,fixtureSHA256:FIXTURE,
  pairedChecksPassed:52,rows,liveSends:0,
  installedProductionChanged:false,QA132NativeMultiItemIntegrated:false,release:'BLOCKED'}));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
