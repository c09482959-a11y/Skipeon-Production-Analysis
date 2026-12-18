'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),
 crypto=require('node:crypto'),cp=require('node:child_process');
const root=path.resolve(__dirname,'../..');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const source=path.join(root,'application/background.js');
const expected='20D29485DE6ABD8248D7A962FF4704583FB8FC8FF3CDB45F6EE302536FB2CD18',fixtureExpected='8EFDBE46CAC2CBE0912BD7A1958BF338C0322B96D345C1CD67F23F1E51C2AEBB';
assert.equal(sha(source),expected);
let passing=0;
for(const lane of ['PRIMARY','IDENTICAL']){
 const fixture=path.join(__dirname,lane,'qa1490_ambiguous_native_call_report.cjs');
 assert.equal(sha(fixture),fixtureExpected,'exact owner test fixture identity');
 const report=path.join(__dirname,'qa1490-'+lane+'.temp.json');
 try{
  const r=cp.spawnSync(process.execPath,[fixture,source,report],
   {cwd:root,windowsHide:true,encoding:'utf8',timeout:95000,maxBuffer:4*1024*1024});
  assert.equal(r.status,0,lane+' '+(r.stdout||'').slice(-400)+' '+(r.stderr||'').slice(-500));
  const j=JSON.parse(fs.readFileSync(report,'utf8'));
  assert.equal(j.sourceSHA256,expected);
  assert.equal(j.passing,10);assert.equal(j.failing,0);
  assert.equal(j.newPhysicalSends,0);assert.equal(j.terminalCredits,0);
  assert.equal(j.originalQueueWrites,0);
  assert(j.rows.every(x=>x.pass));
  passing+=j.passing;
 }finally{fs.rmSync(report,{force:true});}
}
assert.equal(passing,20);
console.log('QA1490_NATIVE_LEGACY_AMBIGUITY_OWNER '+JSON.stringify({
 sourceSHA256:expected,passing,failing:0,newPhysicalSends:0,
 terminalCredits:0,release:'BLOCKED'}));
