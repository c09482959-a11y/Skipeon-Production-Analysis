'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),
 crypto=require('node:crypto'),cp=require('node:child_process'),os=require('node:os');
const root=path.resolve(__dirname,'../..');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const source=path.join(root,'application/background.js'),expected='F74C4B6E817DD3913EA80049AAB2A51678465B8D252ECA3449B3340508A203B9',fixtureExpected='33E5EC4ADCB66FB5D6C48F3DFAC0D6E9C19F70DFFFD5AD29F441AD3C852DA44B';
assert.equal(sha(source),expected);
let total=0;
for(const lane of ['PRIMARY','IDENTICAL']){
 const fixture=path.join(__dirname,lane,'qa1486_initial_window_postwrite_owner.cjs');
 assert.equal(sha(fixture),fixtureExpected);
 const out=path.join(__dirname,'qa1486-'+lane+'.temp.json');
 try{
  const z=cp.spawnSync(process.execPath,[fixture,source,out],{cwd:root,
    windowsHide:true,encoding:'utf8',timeout:95000,maxBuffer:4*1024*1024});
  assert.equal(z.status,0,lane+' '+(z.stdout||'').slice(-350)+' '+(z.stderr||'').slice(-500));
  const d=JSON.parse(fs.readFileSync(out,'utf8'));
  assert.equal(d.sourceSHA256,expected);
  assert.equal(d.passing,11);assert.equal(d.failing,0);
  assert.equal(d.newAuthenticatedSends,0);
  assert(d.cases.every(q=>q.passed));
  total+=d.passing;
 }finally{fs.rmSync(out,{force:true});}
}
assert.equal(total,22);
console.log('QA1486_READY_INITIAL_WINDOW_STOP_OWNER '+JSON.stringify({
 sourceSHA256:expected,passing:total,failing:0,newAuthenticatedSends:0,release:'BLOCKED'}));