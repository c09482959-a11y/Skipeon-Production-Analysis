'use strict';
const fs=require('node:fs'),crypto=require('node:crypto'),path=require('node:path'),
 cp=require('node:child_process'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const SRC='DACD47E4DF7D8CB54AB29699CD715525F4BBD2B181C8F9A5FA7E8158D1010836',FIXTURE='37191636EC899F85F02656C3DCCBBFBC83691F301638ED8C351B5E2AC290C036',PROTO='B01FC9B3F3AA4D27E2F17F28B25FDC3FAE6380CC2800FC6664E2B64E76B60601';
const source=path.join(root,'application/background.js');
const prototype=path.join(root,'tests/qa132/PRIMARY/qa1059_occurrence_owner.cjs');
assert.equal(sha(source),SRC,'Staged actual service-worker source changed');
assert.equal(sha(prototype),PROTO,'Hardened occurrence prototype bytes changed');
const tmp=fs.mkdtempSync(path.join(__dirname,'qa1429-terminal-result-'));
try{
 const rows=[];
 for(const lane of ['PRIMARY','IDENTICAL']){
  const fixture=path.join(__dirname,lane,'qa1425_terminal_credit_test.cjs');
  assert.equal(sha(fixture),FIXTURE,'Exact terminal and physical receipt fixture changed');
  const out=path.join(tmp,lane+'.json');
  const proc=cp.spawnSync(process.execPath,[fixture,source,out,prototype],{
   cwd:root,encoding:'utf8',timeout:120000,maxBuffer:3*1024*1024});
  assert.equal(proc.status,0,lane+' '+(proc.stderr||'').slice(-1600));
  const test=JSON.parse(fs.readFileSync(out,'utf8'));
  assert.equal(test.sourceSHA256,SRC);
  assert.equal(test.passing,71);assert.equal(test.failing,0);
  assert.equal(test.tests,71);assert.equal(test.physicalSends,0);
  assert.equal(test.dispatchAuthorized,false);
  assert(test.cases.every(x=>x.pass));
  rows.push({lane,cases:test.tests,passing:test.passing,
   fixtureSHA256:FIXTURE,receiptSHA256:sha(out)});
 }
 assert.equal(rows.reduce((total,row)=>total+row.passing,0),142);
 console.log('QA1429_HOSTED_NATIVE_REPORT_TERMINAL_142 '+JSON.stringify({
  schema:'QA1429-native-physical-call-report-terminal-no-Send-142-v1',
  actualStagedSourceSHA256:SRC,passing:142,pairedCopies:2,
  physicalCallReporterConnected:false,physicalSends:0,
  terminalControllerWired:false,release:'BLOCKED',rows}));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
