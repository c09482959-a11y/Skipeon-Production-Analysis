'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),
 crypto=require('node:crypto'),cp=require('node:child_process'),os=require('node:os');
const root=path.resolve(__dirname,'../..');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const source=path.join(root,'application/background.js'),expected='C2E049091C27DF8CB64AA7F1FE5650F81D3E5A6CF0489D8B286548150B50FE54',fixtureExpected='80C37CD0019F4604791F0CFC29F4FFE41EECFE8CE18011BCDB2DE9630ECA008E';
assert.equal(sha(source),expected);
let total=0;
for(const lane of ['PRIMARY','IDENTICAL']){
 const fixture=path.join(__dirname,lane,'qa1484_postwrite_busy_ready_owner.cjs');
 assert.equal(sha(fixture),fixtureExpected);
 const out=path.join(__dirname,'qa1484-'+lane+'.temp.json');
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
console.log('QA1484_BUSY_READY_POSTWRITE_OWNER '+JSON.stringify({
 sourceSHA256:expected,passing:total,failing:0,newAuthenticatedSends:0,release:'BLOCKED'}));