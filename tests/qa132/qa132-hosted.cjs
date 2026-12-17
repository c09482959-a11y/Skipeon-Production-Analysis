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
const BG='AEA1E4DBE07F0A8291EDEBE5EB8B3B66D929F7990F848AA9F80DD39C8A3C7C72';
const PROTO='1100A388DB01ED2E916BF4A96F084593CE56A2F182443C83393825FBCA632BE9';
const LEGACY='EB8D643B2EBB739B8508363506AD3886F476F9D12CB7C01B03CF9807CB137B85';
const NEGATIVE='8D2665D3594F83D81E8E3E918670D7FDFFC270B2487F0A0D37EE1AD93F1AC786';
const source=path.resolve('application','background.js');
assert.equal(sha(source),BG,'Application source mismatch');
const rows=[];
// A service account can lack permissions to its default OS Temp folder.
// Use a fresh test-owned checkout directory and remove it in finally.
const tmp=fs.mkdtempSync(path.join(root,'qa132-results-'));
try {
 for(const lane of ['PRIMARY','IDENTICAL']){
  const dir=path.join(root,lane);
  const owner=path.join(dir,'qa1059_occurrence_owner.cjs');
  const legacy=path.join(dir,'qa1059_ownership_tests.cjs');
  const negative=path.join(dir,'qa1102_negative8.cjs');
  assert.equal(sha(owner),PROTO,'QA132 owner source SHA mismatch');
  assert.equal(sha(legacy),LEGACY,'QA132 exact 160-test source SHA mismatch');
  assert.equal(sha(negative),NEGATIVE,'QA132 negative harness SHA mismatch');
  const one=path.join(tmp,lane+'-160.json'),two=path.join(tmp,lane+'-8.json');
  const jobs=[
   {label:'established160',args:[legacy,source,one],target:one,population:160},
   {label:'negative8',args:[negative,owner,two],target:two,population:8},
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
   assert.equal(result.sourceSHA256??result.sourcePrototypeSHA256,job.label==='established160'?BG:PROTO);
   assert.equal(result.prototypeSHA256??result.sourcePrototypeSHA256,PROTO);
   assert.equal(result.caseCount??result.population,job.population);
   assert.equal(result.sourceWiredIntoApplication??false,false);
   assert.equal(result.nativeSendPerformed??result.physicalSends??0,job.label==='established160'?false:0);
   assert.equal(result.rows?.length??result.cases?.length,job.population);
   assert.ok((result.rows??result.cases).every(x=>x.pass));
   rows.push({lane,suite:job.label,population:job.population,passing:job.population,
    fixtureSHA256:sha(job.label==='established160'?legacy:negative),
    ownerSourceSHA256:sha(owner),appSourceSHA256:BG});
  }
 }
 assert.equal(rows.length,4);
 assert.equal(rows.reduce((n,r)=>n+r.passing,0),336);
 console.log('QA132_HOSTED_NONDISPATCHABLE_IDENTITY_PROOF '+JSON.stringify({
  schema:'QA1105-exact-source-paired-QA132-identity-and-replay-negatives-v1',
  sourceSHA256:BG,prototypeSHA256:PROTO,pairedCopies:2,
  sourceExactEstablishedCases:320,redGreenNewNegativeCases:16,
  totalCasesPassing:336,physicalAuthenticatedSends:0,installed:false,
  sourceWiredIntoExtension:false,dispatchAuthorized:false,
  caseGroups:rows,QA132:'CRITICAL_OPEN_NOT_NATIVE_SEND_INTEGRATED',
  G17:'BLOCKED',G18:'BLOCKED',release:'BLOCKED'
 }));
} finally {
 fs.rmSync(tmp,{recursive:true,force:true});
}
