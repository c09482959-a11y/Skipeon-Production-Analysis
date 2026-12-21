'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),
 crypto=require('node:crypto'),cp=require('node:child_process');
const root=path.resolve(__dirname,'../..');
const source=path.join(root,'application/background.js');
const proto=path.join(root,'tests/qa132/PRIMARY/qa1059_occurrence_owner.cjs');
const frozenName='qa1438_physical_report_test.cjs';
const derived=path.join(__dirname,'qa1438_source_exact_53_postwrite_document_negatives_nonrelease.cjs');
const sha=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').toUpperCase();
const SOURCE='2981C4DA9E70C55644A16FAD1FF0C4D92EC68212656F6F0755D5C77409B039B6';
const ORIGINAL='FF7FC5C3B60D5610FDF143529396ED66B1784FAA922EBBC79A81C744BEE0605D';
const PROTO='B01FC9B3F3AA4D27E2F17F28B25FDC3FAE6380CC2800FC6664E2B64E76B60601';
const DERIVED='1E423821F7DC262C5DE5D3DD11CFD9A787B4EA5895E8A52DDDBEA8B028A03CBF';
assert.equal(sha(source),SOURCE);
assert.equal(sha(proto),PROTO);
assert.equal(sha(derived),DERIVED);
const primary=path.join(__dirname,'PRIMARY',frozenName);
const identical=path.join(__dirname,'IDENTICAL',frozenName);
assert.equal(sha(primary),ORIGINAL);assert.equal(sha(identical),ORIGINAL);
const reference=fs.readFileSync(primary,'utf8');
const adapted=fs.readFileSync(derived,'utf8');
const start='const sourceExactPostDocumentNegative=[';
const end='const rejected=[';
assert.equal(adapted.split(start).length-1,1);
assert.equal(adapted.split(end).length-1,1);
const a=adapted.indexOf(start),b=adapted.indexOf(end,a);
assert.ok(b>a);
let onlyMockChange=adapted.slice(0,a)+adapted.slice(b);
const updated="result:{href:f.tab.url,ready:'complete'}";
const previous="result:{href:'https://chatgpt.com/',ready:'complete'}";
assert.equal(onlyMockChange.split(updated).length-1,1);
onlyMockChange=onlyMockChange.replace(updated,previous);
assert.equal(onlyMockChange,reference,
 'Derived positive fixture must preserve EVERY original assertion and only correct the post-navigation mock URL plus five explicit negative tests');
const expectedFailureNames=[
 'physical browser raw prompt digest and QA132 JSON provenance must be separate',
 'actual injected native boundary source produces exactly one durable physical report',
 'full browser CAS reservation through actual native boundary to one-use terminal credit',
 'same physical boundary cannot be reported twice or advance durable version'
];
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'skipeon-v1111-'));
function execute(f,label) {
 const outfile=path.join(directory,label+'.json');
 const p=cp.spawnSync(process.execPath,[f,source,outfile,proto],
  {cwd:root,encoding:'utf8',timeout:110000,windowsHide:true,maxBuffer:4*1024*1024});
 assert.ifError(p.error);
 assert.ok(fs.existsSync(outfile),'SOURCE_BOUND_EVIDENCE_MISSING:'+label);
 return {status:p.status,receipt:JSON.parse(fs.readFileSync(outfile,'utf8'))};
}
try{
 const frozenCases=[];
 for(const [label,fixture] of [['PRIMARY',primary],['IDENTICAL',identical]]) {
  const {status,receipt}=execute(fixture,label);
  assert.equal(status,1,'FROZEN_ORIGINAL_UNEXPECTEDLY_GREEN');
  assert.equal(receipt.tests,48);
  assert.equal(receipt.passing,44);assert.equal(receipt.failing,4);
  assert.equal(receipt.sourceSHA256,SOURCE);
  assert.equal(receipt.physicalSends,0);
  assert.deepEqual(receipt.cases.filter(c=>!c.pass).map(c=>c.name),expectedFailureNames);
  frozenCases.push({label,passes:44,failures:4});
 }
 const {status,receipt}=execute(derived,'DERIVED');
 assert.equal(status,0,'SOURCE_BOUND_53_CASE_DIAGNOSTIC_RED');
 assert.equal(receipt.tests,53);assert.equal(receipt.passing,53);
 assert.equal(receipt.failing,0);
 assert.equal(receipt.sourceSHA256,SOURCE);
 assert.equal(receipt.physicalSends,0);
 const newChecks=receipt.cases.filter(c=>c.name.startsWith('postwrite document source-exact denial:'));
 assert.equal(newChecks.length,5);
 assert.ok(newChecks.every(c=>c.pass));
 console.log('V1111_V1098_SOURCE_EXACT_NATIVE_BOUNDARY_DIAGNOSTIC '+JSON.stringify({
  sourceSHA256:SOURCE,frozenOriginal:frozenCases,derived:{passing:53,total:53},
  additionalDenialCasesPassed:5,unchangedOriginalAssertions:true,
  originalReleaseCredit:false,authenticatedSends:0,release:'BLOCKED'}));
}finally{fs.rmSync(directory,{recursive:true,force:true});}
