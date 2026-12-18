'use strict';
// Independently run all 47 frozen source-bound hosted Node fixture wrappers.
// No original G16 release gating is substituted by this diagnostic gate.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {spawn}=require('node:child_process');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..','..');
const cases=Object.freeze(["tests/g16/qa1471-hosted.cjs", "tests/g16/qa1472-hosted.cjs", "tests/g16/qa1481-storage-reconciled-diagnostic.cjs", "tests/g16/qa1482-combined-owner-reconciled-diagnostic.cjs", "tests/g16/qa1484-storage-reconciled-diagnostic.cjs", "tests/g16/qa1485-storage-reconciled-diagnostic.cjs", "tests/native-archive/qa1179-hosted.cjs", "tests/native-ledger/qa1187-hosted.cjs", "tests/native-qa132/qa1385-hosted.cjs", "tests/native-qa132/qa1409-native-cas-hosted.cjs", "tests/native-qa132/qa1429-native-terminal-hosted.cjs", "tests/native-qa132/qa1442-native-boundary-hosted.cjs", "tests/native-qa132/qa1469-hosted.cjs", "tests/native-qa132/qa1470-hosted.cjs", "tests/native-qa132/qa1473-hosted.cjs", "tests/native-qa132/qa1474-hosted.cjs", "tests/native-qa132/qa1475-hosted.cjs", "tests/native-qa132/qa1476-hosted.cjs", "tests/native-qa132/qa1477-hosted.cjs", "tests/native-qa132/qa1478-hosted.cjs", "tests/native-qa132/qa1479-hosted.cjs", "tests/native-qa132/qa1480-hosted.cjs", "tests/native-qa132/qa1483-hosted.cjs", "tests/native-qa132/qa1484-hosted.cjs", "tests/native-qa132/qa1485-hosted.cjs", "tests/native-qa132/qa1486-hosted.cjs", "tests/native-qa132/qa1487-hosted.cjs", "tests/native-qa132/qa1488-hosted.cjs", "tests/native-qa988/qa1139-hosted.cjs", "tests/qa132/qa132-hosted.cjs", "tests/native-qa132/qa1489-hosted.cjs", "tests/native-qa132/qa1490-hosted.cjs", "tests/native-qa132/qa1490-integrated-hosted.cjs", "tests/native-qa132/qa1491-hosted.cjs", "tests/native-qa132/qa1493-hosted.cjs", "tests/native-qa132/qa1494-hosted.cjs", "tests/native-qa132/qa1496-hosted.cjs", "tests/native-qa132/qa1497-hosted.cjs", "tests/native-qa132/qa1498-hosted.cjs", "tests/native-qa132/qa1499-hosted.cjs", "tests/native-qa132/qa1500-hosted.cjs", "tests/native-qa132/qa1501-hosted.cjs", "tests/native-qa132/qa1502-hosted.cjs", "tests/native-qa132/qa1503-hosted.cjs", "tests/native-qa132/qa1504-hosted.cjs", "tests/native-qa132/qa1506-hosted.cjs", "tests/native-qa132/qa1507-hosted.cjs"]);
const source=p=>crypto.createHash('sha256').update(fs.readFileSync(path.join(root,p))).digest('hex').toUpperCase();
assert.equal(source('application/background.js'),'9B0C00D257321D8A49D40168E7E42127D04A80804186C981F79283B2DF6A452C');
assert.equal(source('application/health.js'),'5C65F5E50CE7A4C3126D4323F082AB0680D800CC8258ADB96460D13CCE33FECA');
assert.equal(cases.length,47);
assert.equal(new Set(cases).size,47);
for(const p of cases){
 assert.ok(p.startsWith('tests/')&&p.endsWith('.cjs')&&!p.includes('..'),'UNSAFE_TEST_CASE_PATH');
 assert.ok(fs.statSync(path.join(root,p)).isFile(),'MISSING_SOURCE_BOUND_CASE '+p);
}
// QA1552: G16 QA1471 and QA1472 both own tests/g16/background.js.
 // Never execute either with another source-bound wrapper, or with each
 // other. The prior four-worker scheduling produced an ENOENT race in real
 // Windows hosted qualification. Preserve four-way parallelism elsewhere.
const exclusiveSharedG16=new Set(['tests/g16/qa1471-hosted.cjs',
                                  'tests/g16/qa1472-hosted.cjs']);
const isolated=cases.filter(p=>exclusiveSharedG16.has(p)||p.includes('qa1469-hosted.cjs'));
assert.deepEqual(isolated,['tests/g16/qa1471-hosted.cjs',
                           'tests/g16/qa1472-hosted.cjs',
                           'tests/native-qa132/qa1469-hosted.cjs']);
const parallel=cases.filter(p=>!isolated.includes(p));
async function run(p){
 return new Promise(resolve=>{
  const child=spawn(process.execPath,[path.join(root,p)],{
   cwd:root,env:process.env,windowsHide:true,stdio:['ignore','pipe','pipe']
  });
  let stdout='',stderr='',timedOut=false;
  const cap=(v,s)=>[v+s].map(x=>x.slice(-6000))[0];
  child.stdout.on('data',b=>{stdout=cap(stdout,b.toString('utf8'))});
  child.stderr.on('data',b=>{stderr=cap(stderr,b.toString('utf8'))});
  const timer=setTimeout(()=>{timedOut=true;child.kill();},125000);
  child.once('error',error=>{clearTimeout(timer);resolve({path:p,pass:false,reason:error.message})});
  child.once('close',code=>{
   clearTimeout(timer);
   resolve({path:p,pass:code===0&&!timedOut,code,timeout:timedOut,
     tail:code===0?'':(stderr||stdout).slice(-1200)});
  });
 });
}
(async()=>{
 let cursor=0;const rows=[];
 async function worker(){
  while(cursor<parallel.length){
   const i=cursor++;
   const result=await run(parallel[i]);
   rows.push(result);
   console.log((result.pass?'PASS ':'FAIL ')+result.path+(result.pass?'':' '+result.tail));
  }
 }
 await Promise.all(Array.from({length:4},worker));
 for(const p of isolated){
  const result=await run(p);rows.push(result);
  console.log((result.pass?'PASS ':'FAIL ')+result.path+(result.pass?'':' '+result.tail));
 }
 assert.equal(rows.length,47);
 assert.equal(new Set(rows.map(x=>x.path)).size,47);
 const failures=rows.filter(x=>!x.pass);
 const summary={schema:'QA1546-Windows-exact-source-all-47-regressions-v1',
  appBackgroundSHA256:source('application/background.js'),
  appHealthSHA256:source('application/health.js'),
  total:rows.length,passed:rows.length-failures.length,failed:failures.length,
  originalG16NotWaived:true,qa1469RunExclusively:true,
  mutuallyExclusiveSharedG16:['tests/g16/qa1471-hosted.cjs','tests/g16/qa1472-hosted.cjs'],
  sharedG16MutableBackgroundNeverConcurrent:true,
  maxConcurrentOtherWrappers:4,physicalAuthenticatedSends:0,
  release:'BLOCKED'};
 console.log('QA1546_ALL_47_SOURCE_BOUND '+JSON.stringify(summary));
 assert.equal(failures.length,0,'SOURCE_BOUND_FAILURES '+failures.map(f=>f.path).join(','));
})().catch(e=>{console.error(e.stack||e);process.exitCode=1;});
