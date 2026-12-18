'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),
 crypto=require('node:crypto'),cp=require('node:child_process');
const root=path.resolve(__dirname,'../..'),source=path.join(root,'application/background.js');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const EXPECTED='6A2902CD53D7D5DFFB213CABBD61067179BB4CAC50AFA8394FF5EBF7A582BBA8';
assert.equal(sha(source),EXPECTED,'exact QA1496 application source identity');
const suites=[
 ['qa1496_queue_advance_exact_persistence_postwrite.cjs','2B22E9F290B6B329218BC6D757916FCC914A92E3C9A8A7FC6CE5468CE030AD0E'],
 ['qa1496_queue_advance_cached_noop_stop_proof.cjs','EEADA1EF4B34EAA7FB0A4D2F11DF167E4F3883204A4EC52FD370DE34FE6850E5']
];
let total=0;
for(const lane of ['PRIMARY','IDENTICAL']){
 for(const [name,pin] of suites){
  const fixture=path.join(__dirname,lane,name);
  assert.equal(sha(fixture),pin,'exact original paired fixture identity');
  const output=path.join(__dirname,'qa1496-'+lane+'-'+name+'.temporary.json');
  try{
   const r=cp.spawnSync(process.execPath,[fixture,source,output],
    {cwd:root,encoding:'utf8',windowsHide:true,timeout:100000,maxBuffer:6*1024*1024});
   assert.equal(r.status,0,lane+'/'+name+' '+(r.stderr||'').slice(-700));
   const j=JSON.parse(fs.readFileSync(output,'utf8'));
   assert.equal(j.sourceSHA256,EXPECTED);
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
 sourceSHA256:EXPECTED,passed:total,failed:0,newAuthenticatedSends:0,
 originalG16Unwaived:182,release:'BLOCKED'}));
