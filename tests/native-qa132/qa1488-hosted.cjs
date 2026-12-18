'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),
 crypto=require('node:crypto'),cp=require('node:child_process'),os=require('node:os');
const root=path.resolve(__dirname,'../..');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const source=path.join(root,'application/background.js'),expected='18A3AEAA92211958F6B39DAEE87BF39D59EE61A7B208AD64A75D62D70A756DB2',fixtureExpected='D810108F851CDC4F9C7F07F8CEBB86CF5BDF70CD7444BACB56FE66E66CD5DD79';
assert.equal(sha(source),expected);
let total=0;
for(const lane of ['PRIMARY','IDENTICAL']){
 const fixture=path.join(__dirname,lane,'qa1488_already_committed_receipt_readback_owner.cjs');
 assert.equal(sha(fixture),fixtureExpected);
 const out=path.join(__dirname,'qa1488-'+lane+'.temp.json');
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
console.log('QA1488_COMMITTED_PHYSICAL_TAB_READBACK_STOP_OWNER '+JSON.stringify({
 sourceSHA256:expected,passing:total,failing:0,newAuthenticatedSends:0,release:'BLOCKED'}));