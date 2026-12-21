'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),
 crypto=require('node:crypto'),path=require('node:path'),
 os=require('node:os'),cp=require('node:child_process');
const root=path.resolve(__dirname,'../..');
const source=path.join(root,'application/background.js');
const manifest=JSON.parse(fs.readFileSync(path.join(root,'application/SHA256.json'),'utf8'));
const PIN='D34A6FCAD6127EFCD067A4825BDAF5867046B266CA07B108506463C94132531A';
const sha=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').toUpperCase();
assert.equal(sha(source),PIN);
assert.equal(manifest.applicationBackgroundSHA256,PIN);
assert.equal(manifest.files['background.js'],PIN);
for(const [filename,digest] of Object.entries(manifest.files))
 assert.equal(sha(path.join(root,'application',filename)),digest,'SOURCE_ASSET_DRIFT_'+filename);
const orig988=path.join(root,'tests/native-qa988/qa1134_exact38.cjs');
const orig1438A=path.join(root,'tests/native-qa132/PRIMARY/qa1438_physical_report_test.cjs');
const orig1438B=path.join(root,'tests/native-qa132/IDENTICAL/qa1438_physical_report_test.cjs');
assert.equal(sha(orig988),'FA059C8DDD64CB44DAC4BB99132CC923FF5E89040D2AEFA8481B75EC94AADCD3');
const QA1438='FF7FC5C3B60D5610FDF143529396ED66B1784FAA922EBBC79A81C744BEE0605D';
assert.equal(sha(orig1438A),QA1438);assert.equal(sha(orig1438B),QA1438);
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'skipeon-v1127-'));
const result=[];
const plan=[
 ['QA988_45','qa988_exact45.cjs',45,null],
 ['QA988_41','qa988_exact41.cjs',41,null],
 ['QA1438_53','qa1438_exact53.cjs',53,path.join(root,'tests/qa132/PRIMARY/qa1059_occurrence_owner.cjs')],
 ['LOST_TAB_11','qa1100_timestamp11.cjs',11,'TIMESTAMP']
];
try {
 for(const [label,file,count,extra] of plan){
  const output=path.join(temp,label+'.json');
  const args=[path.join(__dirname,file),source];
  if(extra==='TIMESTAMP')args.push(PIN);
  else{
   args.push(output);
   if(extra)args.push(extra);
  }
  const p=cp.spawnSync(process.execPath,args,{
   cwd:root,encoding:'utf8',windowsHide:true,timeout:105000,maxBuffer:5*1024*1024
  });
  assert.ifError(p.error);
  assert.equal(p.status,0,label+' SOURCE_EXACT_CASE_FAILURE '+p.stderr?.slice(-800)+' '+p.stdout?.slice(-600));
  const doc=extra==='TIMESTAMP'?
    JSON.parse(p.stdout.trim().split(/\r?\n/).at(-1)):
    JSON.parse(fs.readFileSync(output,'utf8'));
  const total=doc.tests??doc.testCount??doc.total;
  const passed=doc.passes??doc.passing??doc.passed;
  assert.equal(total,count,label+'_TOTAL_CASE_DRIFT');
  assert.equal(passed,count,label+'_CASE_FAILURE');
  assert.equal(doc.sourceSHA256,PIN,label+'_SOURCE_DRIFT');
  assert.equal(doc.physicalSends??0,0,label+'_ACCIDENTAL_PHYSICAL_SEND');
  result.push({label,passing:passed,total,exactSourceSHA256:doc.sourceSHA256});
 }
 console.log('V1127_PUBLIC_NONRELEASE_NATIVE_EXACT_SOURCE '+JSON.stringify({
  applicationSHA256:PIN,nativeCases:result.reduce((a,x)=>a+x.total,0),
  totalPassed:result.reduce((a,x)=>a+x.passing,0),
  groups:result,originalFrozenSHAUnmodified:true,originalReleaseCredit:false,
  noPhysicalSends:true,release:'BLOCKED'
 }));
}finally{fs.rmSync(temp,{recursive:true,force:true});}
