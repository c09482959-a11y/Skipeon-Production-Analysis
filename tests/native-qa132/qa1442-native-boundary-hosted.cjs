'use strict';
const fs=require('node:fs'),crypto=require('node:crypto'),
 path=require('node:path'),cp=require('node:child_process'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const SOURCE='3DEB7A32D9A20A4B762117607723209C119FE84E331E8FF80F9513F586554F38',FIXTURE='0E6DAD681C5090EF8D0289FD886C087B994A192170671BE66CC0F1C7C85EBE01',PROTO='B01FC9B3F3AA4D27E2F17F28B25FDC3FAE6380CC2800FC6664E2B64E76B60601';
const actual=path.join(root,'application/background.js');
const proto=path.join(root,'tests/qa132/PRIMARY/qa1059_occurrence_owner.cjs');
assert.equal(sha(actual),SOURCE,'Actual source does not match immutable qualification candidate');
assert.equal(sha(proto),PROTO,'Hardened QA132 protocol fixture changed');
const tmp=fs.mkdtempSync(path.join(__dirname,'qa1442-native-boundary-'));
try{
 const rows=[];
 for(const lane of ['PRIMARY','IDENTICAL']){
  const test=path.join(__dirname,lane,'qa1438_physical_report_test.cjs');
  assert.equal(sha(test),FIXTURE,'Exact browser native-boundary safety test fixture changed');
  const out=path.join(tmp,lane+'.json');
  const p=cp.spawnSync(process.execPath,[test,actual,out,proto],
   {cwd:root,encoding:'utf8',timeout:120000,maxBuffer:3*1024*1024});
  assert.equal(p.status,0,lane+' '+(p.stderr||'').slice(-1600));
  const result=JSON.parse(fs.readFileSync(out,'utf8'));
  assert.equal(result.sourceSHA256,SOURCE);assert.equal(result.tests,45);
  assert.equal(result.passing,45);assert.equal(result.failing,0);
  assert.equal(result.physicalSends,0);assert.equal(result.dispatchAuthorized,false);
  assert(result.cases.every(c=>c.pass));
  rows.push({lane,cases:45,passing:45,fixtureSHA256:FIXTURE,
   receiptSHA256:sha(out)});
 }
 assert.equal(rows.reduce((n,x)=>n+x.passing,0),90);
 console.log('QA1442_NATIVE_BROWSER_BOUNDARY_REPORT_90 '+JSON.stringify({
  schema:'QA1442-actual-Chrome-native-click-boundary-90-paired-cases-nonrelease-v1',
  actualSourceSHA256:SOURCE,passing:90,pairedCopies:2,
  oldNativeBoundaryListenerWired:true,physicalSends:0,
  QA132PhysicalSendDispatchNotWired:true,release:'BLOCKED',rows}));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
