 'use strict';
const fs=require('node:fs'),crypto=require('node:crypto'),cp=require('node:child_process'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const src=path.join(root,'application/background.js');
const expected='A7774C66A57F4BE04F2E42651CEF22E08EDCB681BCB6736B7CE61E518598F4EF',fixtureSHA='02E45C95ED660C904B92791E145C679E032DB42DF32BD62785E7C502D3BAB6F9';
assert.equal(sha(src),expected);
const proto=path.join(root,'tests/qa132/PRIMARY/qa1059_occurrence_owner.cjs');
let total=0;
for(const lane of ['PRIMARY','IDENTICAL']){
 const fixture=path.join(__dirname,lane,'qa1469_native_report_post_write_owner_race.cjs');
 assert.equal(sha(fixture),fixtureSHA);
 const out=path.join(__dirname,'qa1469-'+lane+'.tmp.json');
 try{
  const run=cp.spawnSync(process.execPath,[fixture,src,out,proto],{cwd:root,windowsHide:true,encoding:'utf8',timeout:120000,maxBuffer:8*1024*1024});
  assert.equal(run.status,0,(run.stderr||'').slice(-1300));
  const result=JSON.parse(fs.readFileSync(out,'utf8'));
  assert.equal(result.sourceSHA256,expected);
  assert.equal(result.tests,71);
  assert.equal(result.passing,71);
  assert.equal(result.failing,0);
  assert.equal(result.physicalSends,0);
  assert.equal(result.dispatchAuthorized,false);
  assert(result.cases.every(x=>x.pass));
  total+=result.passing;
 }finally{fs.rmSync(out,{force:true});}
}
assert.equal(total,142);
console.log('QA1469_NATIVE_POSTWRITE_STOP_TAB_ACCOUNT_DOCUMENT '+JSON.stringify({sourceSHA256:expected,passing:142,failing:0,physicalSends:0,release:'BLOCKED'}));