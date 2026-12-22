'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),
 cp=require('node:child_process'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const digest=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const SOURCE='75A1E7B35008089DA9F4E803443AA6365A321ED3C62F26D0030A79F3376F3B6F',FIXTURE='4B29DDA56B2F47F035DD64B4CCE02B2DDB25F1480BFEEEA76F153EF60254595B',PROTO='B01FC9B3F3AA4D27E2F17F28B25FDC3FAE6380CC2800FC6664E2B64E76B60601';
const app=path.join(root,'application/background.js');
const prototype=path.join(root,'tests/qa132/PRIMARY/qa1059_occurrence_owner.cjs');
assert.equal(digest(app),SOURCE,'Native Chrome service worker SHA mismatch');
assert.equal(digest(prototype),PROTO,'Hardened owner protocol source mismatch');
const folder=fs.mkdtempSync(path.join(__dirname,'qa1409-results-'));
const rows=[];
try{
 for(const lane of ['PRIMARY','IDENTICAL']){
  const f=path.join(__dirname,lane,'qa1405_browser_cas_test.cjs');
  assert.equal(digest(f),FIXTURE,'Exact native document CAS test fixture changed');
  const out=path.join(folder,lane+'.json');
  const p=cp.spawnSync(process.execPath,[f,app,out,prototype],
    {cwd:root,encoding:'utf8',timeout:120000,maxBuffer:4*1024*1024});
  assert.equal(p.status,0,lane+': '+(p.stderr||'').slice(-1700));
  const r=JSON.parse(fs.readFileSync(out,'utf8'));
  assert.equal(r.sourceSHA256,SOURCE);
  assert.equal(r.passing,61);assert.equal(r.failing,0);
  assert.equal(r.tests,61);assert.equal(r.physicalSends,0);
  assert.equal(r.dispatchAuthorized,false);
  assert(r.cases.every(x=>x.pass));
  rows.push({lane,passing:r.passing,sourceSHA256:r.sourceSHA256,
   fixtureSHA256:FIXTURE,receiptSHA256:digest(out)});
 }
 assert.equal(rows.reduce((x,r)=>x+r.passing,0),122);
 console.log('QA1409_NATIVE_CHROME_CAS_SOURCE_PROOF '+JSON.stringify({
  schema:'QA1409-native-document-bound-Chrome-storage-CAS-122-paired-nonrelease-v1',
  sourceSHA256:SOURCE,fixtureSHA256:FIXTURE,
  passing:122,pairedCopies:2,actualNativeSource:true,
  durableChromeIntentCASImplemented:true,
  physicalSendDispatched:false,terminalCreditWritten:false,rows,release:'BLOCKED'}));
}finally{fs.rmSync(folder,{recursive:true,force:true});}
