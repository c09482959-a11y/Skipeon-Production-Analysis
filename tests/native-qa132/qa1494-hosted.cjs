'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),
 crypto=require('node:crypto'),cp=require('node:child_process');
const root=path.resolve(__dirname,'../..'),source=path.join(root,'application/background.js');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const expected='A5D541E637B5E07818FAB6F30F186C09140162E1534481894EA8E9E4E5C7F547',fixtureExpected='50A89746A4A44960C62F7A625AE6F673A9350EDB236D68595CC900C24CE6127F';
assert.equal(sha(source),expected,'QA1494 actual source identity');
let total=0;
for(const lane of ['PRIMARY','IDENTICAL']){
 const fixture=path.join(__dirname,lane,'qa1494_five_ready_postwrite_owner_paths.cjs');
 assert.equal(sha(fixture),fixtureExpected,'same five-path qualification fixture');
 const report=path.join(__dirname,'qa1494-'+lane+'.temp.json');
 try{
  const r=cp.spawnSync(process.execPath,[fixture,source,report],
   {cwd:root,windowsHide:true,encoding:'utf8',timeout:100000,maxBuffer:5*1024*1024});
  assert.equal(r.status,0,lane+' '+(r.stderr||'').slice(-450));
  const j=JSON.parse(fs.readFileSync(report,'utf8'));
  assert.equal(j.sourceSHA256,expected);
  assert.equal(j.passing,50);assert.equal(j.failing,0);
  assert.equal(j.physicalSends,0);assert.equal(j.terminalCredits,0);
  assert.equal(j.paths.length,5);assert(j.cases.every(x=>x.passed));
  total+=j.passing;
 }finally{fs.rmSync(report,{force:true});}
}
assert.equal(total,100);
console.log('QA1494_FIVE_READY_PATHS '+JSON.stringify({
 sourceSHA256:expected,passing:total,failing:0,realSends:0,release:'BLOCKED'}));
