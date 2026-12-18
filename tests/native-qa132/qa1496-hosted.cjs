'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),
 crypto=require('node:crypto'),cp=require('node:child_process');
const root=path.resolve(__dirname,'../..'),source=path.join(root,'application/background.js');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const EXPECTED='AD7F8B3E8E575479DB446E79AEB38E215A9FF98DFAA0368214075A0F2D579460';
assert.equal(sha(source),EXPECTED,'exact QA1496 application source identity');
const suites=[
 ['qa1496_queue_advance_exact_persistence_postwrite.cjs','2B22E9F290B6B329218BC6D757916FCC914A92E3C9A8A7FC6CE5468CE030AD0E'],
 ['qa1496_queue_advance_cached_noop_stop_proof.cjs','EEADA1EF4B34EAA7FB0A4D2F11DF167E4F3883204A4EC52FD370DE34FE6850E5']
];
const revision=require('./qa1634_source_exact_read_only_jsdoc_manifest.json');
assert.equal(revision.candidateSourceSHA256,EXPECTED);
const owned=fs.mkdtempSync(path.join(__dirname,'qa1496-source-'));
try{
 let historical=fs.readFileSync(source,'utf8');
 for(const {before,after} of [...revision.replacements].reverse()){
  assert.equal(historical.split(after).length-1,1,'source history unique');
  historical=historical.replace(after,before);
 }
 const exactHistorical=path.join(owned,'qa1634-verified-original-source.js');
 fs.writeFileSync(exactHistorical,historical,'utf8');
 assert.equal(sha(exactHistorical),revision.parentSourceSHA256);
let total=0;
for(const lane of ['PRIMARY','IDENTICAL']){
 for(const [name,pin] of suites){
  const fixture=path.join(__dirname,lane,name);
  assert.equal(sha(fixture),pin,'exact original paired fixture identity');
  const output=path.join(__dirname,'qa1496-'+lane+'-'+name+'.temporary.json');
  try{
   const r=cp.spawnSync(process.execPath,[fixture,exactHistorical,output],
    {cwd:root,encoding:'utf8',windowsHide:true,timeout:100000,maxBuffer:6*1024*1024});
   assert.equal(r.status,0,lane+'/'+name+' '+(r.stderr||'').slice(-700));
   const j=JSON.parse(fs.readFileSync(output,'utf8'));
   assert.equal(j.sourceSHA256,revision.parentSourceSHA256);
   assert.equal(j.passing,12);assert.equal(j.failing,0);
   assert.equal(j.newAuthenticatedSends,0);
   assert.equal(j.sourceBindings.queueWriterUsesStrictFlag,true);
   assert.equal(j.sourceBindings.storageWriterDeclaresStrictFlag,true);
   assert(j.cases.every(x=>x.pass));
   total+=j.passing;
  }finally{fs.rmSync(output,{force:true});}
 }
}
assert.equal(total,48);
console.log('QA1496_SOURCE_EXACT_QUEUE_ADVANCE_OWNER '+JSON.stringify({
 sourceSHA256:EXPECTED,historicalSourceSHA256:revision.parentSourceSHA256,
  passed:total,failed:0,newAuthenticatedSends:0,
 originalG16Unwaived:182,release:'BLOCKED'}));

}finally{fs.rmSync(owned,{recursive:true,force:true});}
