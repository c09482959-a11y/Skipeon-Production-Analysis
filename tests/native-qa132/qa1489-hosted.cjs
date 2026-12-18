'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),
 crypto=require('node:crypto'),cp=require('node:child_process');
const root=path.resolve(__dirname,'../..');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const source=path.join(root,'application/background.js');
const expected='A5D541E637B5E07818FAB6F30F186C09140162E1534481894EA8E9E4E5C7F547',fixtureExpected='540822560BEC2C1227A7713983189FAC30E69C08645758A87CB46B99A003C156';
assert.equal(sha(source),expected,'QA1489 exact staged application source');
let total=0;
for(const lane of ['PRIMARY','IDENTICAL']){
 const fixture=path.join(__dirname,lane,'qa1489_final_session_fence.cjs');
 assert.equal(sha(fixture),fixtureExpected,'QA1489 independent fixture identity');
 const out=path.join(__dirname,'qa1489-'+lane+'.temp.json');
 try{
  const z=cp.spawnSync(process.execPath,[fixture,source,out],{cwd:root,
    windowsHide:true,encoding:'utf8',timeout:95000,maxBuffer:4*1024*1024});
  assert.equal(z.status,0,lane+' '+(z.stdout||'').slice(-500)+' '+(z.stderr||'').slice(-500));
  const d=JSON.parse(fs.readFileSync(out,'utf8'));
  assert.equal(d.sourceSHA256,expected);
  assert.equal(d.passing,12);assert.equal(d.failing,0);
  assert.equal(d.newAuthenticatedSends,0);
  assert(d.cases.every(q=>q.passed));
  total+=d.passing;
 }finally{fs.rmSync(out,{force:true});}
}
assert.equal(total,24);
console.log('QA1489_FINAL_SESSION_STOP_READBACK '+JSON.stringify({
 sourceSHA256:expected,passing:total,failing:0,newAuthenticatedSends:0,release:'BLOCKED'}));
