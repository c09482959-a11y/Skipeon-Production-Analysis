'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),
 crypto=require('node:crypto'),cp=require('node:child_process');
const root=path.resolve(__dirname,'../..'),source=path.join(root,'application/background.js');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const expected='F2AE77AB829588F2989D18F7E2FBE83E72D8CD8CC76740B493D23DEB80B6E549',fixtureExpected='DC4088C2C5B1C3BD3EBDE2DEF207D7A18D4B79B0A03886519ED48A61BBF48E66';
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
