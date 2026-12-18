 'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),cp=require('node:child_process');
const root=path.resolve(__dirname,'../..');
const digest=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const exact='9B0C00D257321D8A49D40168E7E42127D04A80804186C981F79283B2DF6A452C',frozenHash='D490113A0BEF31A8D1BFAEE787A6650D9F11AA4FDFCA9EA19E52DDC1BCDF281D',priorHash='8F16B2233E7D6C8AAF0B1076FB9676D011568B8C069AF318BD0EF696BBCD24B3',newHash='8826F597B926EE156040B11334FCAD030FFA998AF1BC8CDA830B36FFDD8092EF';
const src=path.join(root,'application/background.js');
const frozen=path.join(root,'tests/g16/ORIGINAL/queue_regression_tests.js');
const prior=path.join(root,'tests/g16/qa1471-seven-owner-fallback-cases.inc.js');
const current=path.join(root,'tests/g16/qa1472-two-postread-stop-cases.inc.js');
const staged=path.join(root,'tests/g16/background.js');
assert.equal(digest(src),exact);assert.equal(digest(frozen),frozenHash);
assert.equal(digest(prior),priorHash);assert.equal(digest(current),newHash);
const source=fs.readFileSync(frozen,'utf8'),key='    const failures=checks.filter(x=>!x.ok);';
assert.equal(source.split(key).length,2);
assert.equal((source.match(/await test\('/g)||[]).length,324);
const expanded=source.replace('requestedOrdinal > 324','requestedOrdinal > 333')
 .replace(key,fs.readFileSync(prior,'utf8')+fs.readFileSync(current,'utf8')+key);
assert.equal((expanded.match(/await test\('/g)||[]).length,333);
const saved=fs.existsSync(staged)?fs.readFileSync(staged):null;
let passed=0;
try{
 fs.writeFileSync(staged,fs.readFileSync(src));
 for(const lane of ['PRIMARY','IDENTICAL']){
  const dir=path.join(root,'tests/g16','qa1472-'+lane+'-transient');
  fs.mkdirSync(dir);
  try{
   const test=path.join(dir,'queue_regression_tests.js');
   fs.writeFileSync(test,expanded);
   for(const ordinal of [332,333]){
    const result=cp.spawnSync(process.execPath,[test],{
     cwd:root,windowsHide:true,encoding:'utf8',timeout:55000,maxBuffer:5*1024*1024,
     env:{...process.env,SKI_QUEUE_CASE_ORDINAL:String(ordinal)}});
    assert.equal(result.status,0,lane+' #'+ordinal+': '+(result.stderr||'').slice(-1200));
    assert.match(result.stdout,/REGRESSION RESULTS: 1\/1 passed/);
    passed++;
   }
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
 }
}finally{
 if(saved===null)fs.rmSync(staged,{force:true});
 else fs.writeFileSync(staged,saved);
}
assert.equal(passed,4);
console.log('QA1472_POST_READ_EMERGENCY_STOP '+JSON.stringify({
 sourceSHA256:exact,passing:4,failing:0,physicalSends:0,release:'BLOCKED'}));