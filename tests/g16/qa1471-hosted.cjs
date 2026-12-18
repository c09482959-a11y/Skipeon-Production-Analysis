 'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),cp=require('node:child_process');
const root=path.resolve(__dirname,'../..');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const expectedSource='A7774C66A57F4BE04F2E42651CEF22E08EDCB681BCB6736B7CE61E518598F4EF',expectedBase='D490113A0BEF31A8D1BFAEE787A6650D9F11AA4FDFCA9EA19E52DDC1BCDF281D',expectedInc='36BF1DEC9EEE89F75A40F307217329FF22D34F2681C866D8099349E1AC0E4A0F';
const source=path.join(root,'application/background.js');
const base=path.join(root,'tests/g16/ORIGINAL/queue_regression_tests.js');
const addon=path.join(root,'tests/g16/qa1471-seven-owner-fallback-cases.inc.js');
const staged=path.join(root,'tests/g16/background.js');
assert.equal(sha(source),expectedSource);
assert.equal(sha(base),expectedBase,'Frozen original G16 assertions were modified');
assert.equal(sha(addon),expectedInc,'Seven new safety tests were modified');
const old=fs.existsSync(staged)?fs.readFileSync(staged):null;
const original=fs.readFileSync(base,'utf8');
assert.equal((original.match(/await test\('/g)||[]).length,324);
const point='    const failures=checks.filter(x=>!x.ok);';
assert.equal(original.split(point).length,2);
assert(original.includes('requestedOrdinal > 324'));
const expanded=original.replace('requestedOrdinal > 324','requestedOrdinal > 331')
 .replace(point,fs.readFileSync(addon,'utf8')+point);
assert.equal((expanded.match(/await test\('/g)||[]).length,331);
let total=0;
try {
 fs.writeFileSync(staged,fs.readFileSync(source));
 for(const lane of ['PRIMARY','IDENTICAL']) {
  const target=path.join(root,'tests/g16','qa1471-'+lane+'-transient');
  fs.mkdirSync(target,{recursive:false});
  const generated=path.join(target,'queue_regression_tests.js');
  fs.writeFileSync(generated,expanded);
  try {
   for(let ordinal=325;ordinal<=331;ordinal++) {
    const out=cp.spawnSync(process.execPath,[generated],{
     cwd:root,windowsHide:true,encoding:'utf8',timeout:45000,maxBuffer:5*1024*1024,
     env:{...process.env,SKI_QUEUE_CASE_ORDINAL:String(ordinal)}});
    assert.equal(out.status,0,lane+' #'+ordinal+': '+(out.stderr||'').slice(-1200));
    assert.match(out.stdout,/REGRESSION RESULTS: 1\/1 passed/);
    total++;
   }
  }finally{fs.rmSync(target,{recursive:true,force:true});}
 }
}finally{
 if(old===null)fs.rmSync(staged,{force:true});
 else fs.writeFileSync(staged,old);
}
assert.equal(total,14);
console.log('QA1471_POSTSTART_FALLBACK_OWNER '+JSON.stringify({
 sourceSHA256:expectedSource,passed:14,failed:0,physicalSends:0,release:'BLOCKED'}));