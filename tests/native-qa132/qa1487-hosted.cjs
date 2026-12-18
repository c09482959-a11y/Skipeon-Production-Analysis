'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),
 crypto=require('node:crypto'),cp=require('node:child_process'),os=require('node:os');
const root=path.resolve(__dirname,'../..');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const source=path.join(root,'application/background.js'),expected='20D29485DE6ABD8248D7A962FF4704583FB8FC8FF3CDB45F6EE302536FB2CD18',fixtureExpected='7F6F9CC8BE35254B1493C54FC733913AF12E4DCB2D62A6C5551E2B9BA2CE2E91';
assert.equal(sha(source),expected);
let total=0;
for(const lane of ['PRIMARY','IDENTICAL']){
 const fixture=path.join(__dirname,lane,'qa1487_tab_reconcile_exact_owner.cjs');
 assert.equal(sha(fixture),fixtureExpected);
 const out=path.join(__dirname,'qa1487-'+lane+'.temp.json');
 try{
  const z=cp.spawnSync(process.execPath,[fixture,source,out],{cwd:root,
    windowsHide:true,encoding:'utf8',timeout:95000,maxBuffer:4*1024*1024});
  assert.equal(z.status,0,lane+' '+(z.stdout||'').slice(-350)+' '+(z.stderr||'').slice(-500));
  const d=JSON.parse(fs.readFileSync(out,'utf8'));
  assert.equal(d.sourceSHA256,expected);
  assert.equal(d.passing,22);assert.equal(d.failing,0);
  assert.equal(d.newAuthenticatedSends,0);
  assert(d.cases.every(q=>q.passed));
  total+=d.passing;
 }finally{fs.rmSync(out,{force:true});}
}
assert.equal(total,44);
console.log('QA1487_RECEIPTED_TAB_POSTWRITE_STOP_OWNER '+JSON.stringify({
 sourceSHA256:expected,passing:total,failing:0,newAuthenticatedSends:0,release:'BLOCKED'}));