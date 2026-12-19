'use strict';
const fs=require('node:fs'),crypto=require('node:crypto'),
 path=require('node:path'),cp=require('node:child_process'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const SOURCE='92C606767AA49852CC90F42ADA3135E6D5E38668ADADDF8AC083253C877C04C5',FIXTURE='E13B3085EE671304E9D983159FA9C1CDE43B5AFD0994806092F859789FE551F2',HISTORICAL_FIXTURE='FF7FC5C3B60D5610FDF143529396ED66B1784FAA922EBBC79A81C744BEE0605D',PROTO='B01FC9B3F3AA4D27E2F17F28B25FDC3FAE6380CC2800FC6664E2B64E76B60601';
const actual=path.join(root,'application/background.js');
const proto=path.join(root,'tests/qa132/PRIMARY/qa1059_occurrence_owner.cjs');
assert.equal(sha(actual),SOURCE,'Actual source does not match immutable qualification candidate');
assert.equal(sha(proto),PROTO,'Hardened QA132 protocol fixture changed');
const tmp=fs.mkdtempSync(path.join(__dirname,'qa1442-native-boundary-'));
try{
 const rows=[];
 for(const lane of ['PRIMARY','IDENTICAL']){
  const test=path.join(__dirname,lane,'qa1751_physical_report48.cjs');
  const historical=path.join(__dirname,lane,'qa1438_physical_report_test.cjs');
  assert.equal(sha(historical),HISTORICAL_FIXTURE,
   'Original native physical-report test identity changed');
  assert.equal(sha(test),FIXTURE,'Exact browser native-boundary safety test fixture changed');
  const out=path.join(tmp,lane+'.json');
  const p=cp.spawnSync(process.execPath,[test,actual,out,proto],
   {cwd:root,encoding:'utf8',timeout:120000,maxBuffer:3*1024*1024});
  assert.equal(p.status,0,lane+' '+(p.stderr||'').slice(-1600));
  const result=JSON.parse(fs.readFileSync(out,'utf8'));
  assert.equal(result.sourceSHA256,SOURCE);assert.equal(result.tests,48);
  assert.equal(result.passing,48);assert.equal(result.failing,0);
  assert.equal(result.physicalSends,0);assert.equal(result.dispatchAuthorized,false);
  assert(result.cases.every(c=>c.pass));
  rows.push({lane,cases:48,passing:48,fixtureSHA256:FIXTURE,
   receiptSHA256:sha(out)});
 }
 assert.equal(rows.reduce((n,x)=>n+x.passing,0),96);
 console.log('QA1456_NATIVE_BROWSER_RAW_DIGEST_BOUNDARY_96 '+JSON.stringify({
  schema:'QA1442-actual-Chrome-raw-SHA256-native-boundary-96-paired-cases-nonrelease-v1',
  actualSourceSHA256:SOURCE,passing:96,pairedCopies:2,
  oldNativeBoundaryListenerWired:true,physicalSends:0,
  QA132PhysicalSendDispatchNotWired:true,release:'BLOCKED',rows}));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
