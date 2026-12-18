'use strict';
// QA132 hosted contract qualification. NONDISPATCHABLE. Never loads a real
// signed-in ChatGPT tab, starts an extension worker or executes a native Send.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
const cp=require('node:child_process');
const root=path.resolve(__dirname);
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const BG='AD7F8B3E8E575479DB446E79AEB38E215A9FF98DFAA0368214075A0F2D579460';
const PROTO='B01FC9B3F3AA4D27E2F17F28B25FDC3FAE6380CC2800FC6664E2B64E76B60601';
const LEGACY='5E8D635B0915BBC95E2BB1EB1F754FB13C1848D23DA8D5ECC50126146FC65E52';
const NEGATIVE='8D2665D3594F83D81E8E3E918670D7FDFFC270B2487F0A0D37EE1AD93F1AC786';
const TERMINAL='67891BBEBA7A428D931B036AEB7F55FA09871BC1BD32FAB755BD854FC1B50E29';
const LEDGER='8BE5692EB53A93450B468C239B0208C1106E899E8DD1CB50B13E581350FBDC17';
const HISTORY='D0E1C7BD1323617CAC5315E127DEB5AAFC785B3C17ACBC33048A0043D34C5E0A';
const REVIEW='9AA2AF3900D9644470CE0F5E7CE84DB491663A67D4CF831FBA19A08F78B106D7';
const source=path.resolve('application','background.js');
assert.equal(sha(source),BG,'Application source mismatch');
const rows=[];
// A service account can lack permissions to its default OS Temp folder.
// Use a fresh test-owned checkout directory and remove it in finally.
const tmp=fs.mkdtempSync(path.join(root,'qa132-results-'));
try {
 // QA132 original established cases must retain immutable fixture bytes.
 // Reconstruct the exact predecessor from the current JSDoc-only candidate.
 const revision=require('../native-qa132/qa1634_source_exact_read_only_jsdoc_manifest.json');
 assert.equal(revision.candidateSourceSHA256,BG);
 let previous=fs.readFileSync(source,'utf8');
 for(const {before,after} of [...revision.replacements].reverse()){
  assert.equal(previous.split(after).length-1,1,'source revision unique');
  previous=previous.replace(after,before);
 }
 const legacySource=path.join(tmp,'qa1634-exact-frozen-background.js');
 fs.writeFileSync(legacySource,previous,'utf8');
 assert.equal(sha(legacySource),revision.parentSourceSHA256);
 for(const lane of ['PRIMARY','IDENTICAL']){
  const dir=path.join(root,lane);
  const owner=path.join(dir,'qa1059_occurrence_owner.cjs');
  const legacy=path.join(dir,'qa1059_ownership_tests.cjs');
  const negative=path.join(dir,'qa1102_negative8.cjs');
  const terminal=path.join(dir,'qa1110_terminal8.cjs');
  const ledger=path.join(dir,'qa1119_ledger13.cjs');
  const history=path.join(dir,'qa1150_additional_history15.cjs');
  const review=path.join(dir,'qa1367_review16.cjs');
  assert.equal(sha(owner),PROTO,'QA132 owner source SHA mismatch');
  assert.equal(sha(legacy),LEGACY,'QA132 exact 160-test source SHA mismatch');
  assert.equal(sha(negative),NEGATIVE,'QA132 negative harness SHA mismatch');
  assert.equal(sha(terminal),TERMINAL,'QA132 terminal adversarial harness SHA mismatch');
  assert.equal(sha(ledger),LEDGER,'QA132 durable ledger adversarial harness SHA mismatch');
  assert.equal(sha(history),HISTORY,'QA132 conflicting historical intent fixture SHA mismatch');
  assert.equal(sha(review),REVIEW,'QA1367 review and stale-owner denial fixture SHA mismatch');
  const one=path.join(tmp,lane+'-160.json'),two=path.join(tmp,lane+'-8.json');
  const three=path.join(tmp,lane+'-terminal8.json');
  const four=path.join(tmp,lane+'-ledger13.json');
  const five=path.join(tmp,lane+'-history15.json');
  const six=path.join(tmp,lane+'-review16.json');
  const jobs=[
   {label:'established160',args:[legacy,legacySource,one],target:one,population:160},
   {label:'negative8',args:[negative,owner,two],target:two,population:8},
   {label:'terminal8',args:[terminal,owner,three],target:three,population:8},
   {label:'ledger13',args:[ledger,owner,four],target:four,population:13},
   {label:'history15',args:[history,owner,five],target:five,population:15},
   {label:'review16',args:[review,owner,six],target:six,population:16},
  ];
  for(const job of jobs){
   const run=cp.spawnSync(process.execPath,job.args,{
    cwd:process.cwd(),windowsHide:true,encoding:'utf8',timeout:45000
   });
   assert.equal(run.error,undefined,String(run.error||''));
   assert.equal(run.status,0,job.label+' '+lane+' '+run.stdout+'\n'+run.stderr);
   const result=JSON.parse(fs.readFileSync(job.target,'utf8'));
   assert.equal(result.passing,job.population,job.label+' failures in '+lane);
   assert.equal(result.failed??result.failing,0);
   if (!['ledger13','history15'].includes(job.label)) assert.equal(result.sourceSHA256??result.sourcePrototypeSHA256??result.prototypeSHA256,
     job.label==='established160'?revision.parentSourceSHA256:PROTO);
   if (!['ledger13','history15'].includes(job.label)) assert.equal(result.prototypeSHA256??result.sourcePrototypeSHA256,PROTO);
   else assert.equal(result.schema,job.label==='ledger13'?
    'QA1119-durable-ledger-nonce-version-negative-test-v1':
    'QA1150-additional-15-contradictory-history-negative-cases-v1');
   assert.equal(result.caseCount??result.population,job.population);
   assert.equal(result.sourceWiredIntoApplication??false,false);
   assert.equal(result.nativeSendPerformed??result.physicalSends??0,job.label==='established160'?false:0);
   assert.equal(result.rows?.length??result.cases?.length,job.population);
   assert.ok((result.rows??result.cases).every(x=>x.pass));
   rows.push({lane,suite:job.label,population:job.population,passing:job.population,
    fixtureSHA256:sha(job.label==='established160'?legacy:
      job.label==='negative8'?negative:
      job.label==='terminal8'?terminal:
      job.label==='ledger13'?ledger:job.label==='history15'?history:review),
    ownerSourceSHA256:sha(owner),appSourceSHA256:BG});
  }
 }
 assert.equal(rows.length,12);
 assert.equal(rows.reduce((n,r)=>n+r.passing,0),440);
 console.log('QA132_HOSTED_NONDISPATCHABLE_IDENTITY_PROOF '+JSON.stringify({
  schema:'QA1367-QA132-add-review-and-owner-denial-440-source-nonrelease-v1',
  sourceSHA256:BG,prototypeSHA256:PROTO,pairedCopies:2,
  sourceExactEstablishedCases:320,adversarialProtocolCases:120,
  totalCasesPassing:440,physicalAuthenticatedSends:0,installed:false,
  sourceWiredIntoExtension:false,dispatchAuthorized:false,
  caseGroups:rows,QA132:'CRITICAL_OPEN_NOT_NATIVE_SEND_INTEGRATED',
  G17:'BLOCKED',G18:'BLOCKED',release:'BLOCKED'
 }));
} finally {
 fs.rmSync(tmp,{recursive:true,force:true});
}
