'use strict';
const fs=require('node:fs'),crypto=require('node:crypto'),path=require('node:path'),cp=require('node:child_process'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const source=path.join(root,'application','background.js');
const fixture=path.join(__dirname,'qa1751_source_exact_postwrite38.cjs');
const historicalFixture=path.join(__dirname,'qa1134_exact38.cjs');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const SOURCE='0887461204465E872AEEA8A2DF5B15A122B5F29F3296D8CFE63DE101E2B41F34';
const FIXTURE='21303F3F40C9D5BF3C6F9085DA86FC414DFEC8D25CC77EE0CC607B6AC6D9A61F';
const HISTORICAL_FIXTURE='FA059C8DDD64CB44DAC4BB99132CC923FF5E89040D2AEFA8481B75EC94AADCD3';
assert.equal(sha(source),SOURCE);assert.equal(sha(fixture),FIXTURE);
assert.equal(sha(historicalFixture),HISTORICAL_FIXTURE,
 'Original independent historical 38-case test must remain byte-exact');
const tmp=fs.mkdtempSync(path.join(__dirname,'qa988-results-'));
let rows=[];
try {
 for(const lane of ['PRIMARY','IDENTICAL']){
  const receipt=path.join(tmp,lane+'-38.json');
  const r=cp.spawnSync(process.execPath,[fixture,source,receipt],{cwd:root,windowsHide:true,encoding:'utf8',timeout:50000});
  assert.equal(r.error,undefined,String(r.error||''));
  assert.equal(r.status,0,lane+' '+r.stdout+' '+r.stderr);
  const j=JSON.parse(fs.readFileSync(receipt,'utf8'));
  assert.equal(j.sourceSHA256,SOURCE);
  assert.equal(j.testCount,38);assert.equal(j.passing,38);assert.equal(j.failed,0);
  assert.equal(j.physicalSends,0);assert.equal(j.queueShifts,0);
  assert.ok(j.cases.every(x=>x.pass===true));
  for(const name of ['positive exact native once to committed WAITING',
    'two observations with same physical timestamp must fail closed',
    'same observation object reused cannot constitute second independent observation']){
    assert.ok(j.cases.some(x=>x.name===name && x.pass===true),lane+' '+name);
  }
  rows.push({lane,cases:j.passing,fixtureSHA256:FIXTURE,sourceSHA256:SOURCE});
 }
 assert.equal(rows.length,2);
 assert.equal(rows.reduce((v,x)=>v+x.cases,0),76);
 console.log('QA1139_EXACT_RUNTIME_NATIVE_TERMINAL_NONRELEASE '+JSON.stringify({
  schema:'QA1139-source-bound-native-QA988-38-paired-v1',sourceSHA256:SOURCE,
  fixtureSHA256:FIXTURE,pairedCasesPassed:76,rows,
  realAuthenticatedSends:0,productionInstalled:false,
  nativeMultiItemStillUnqualified:true,release:'BLOCKED'}));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
