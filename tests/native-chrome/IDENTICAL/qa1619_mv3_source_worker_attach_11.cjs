'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),
 fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../../..');
const sourceFile=path.join(root,'tests/application-hosted.mjs');
const source=fs.readFileSync(sourceFile,'utf8');
const sha=s=>crypto.createHash('sha256').update(s).digest('hex').toUpperCase();
const expected='7EBD8F8C50C17CF7906CB2C5547C6F4D0283B026F2712989F6803A0B77797CF0';
assert.equal(sha(source),expected);
const start=source.indexOf('async function attachChromeServiceWorker(browser) {');
const end=source.indexOf('const application=resolve(',start);
assert.ok(start>=0&&end>start);
const block=source.slice(start,end);
assert.match(block,/attempt<=3/);
assert.match(block,/Target\.attachToTarget/);
assert.match(block,/\{timeout:15000\}/);
assert.match(block,/attempt===3\)throw error/);
let timers=0;
const env={Error,Promise,setTimeout:cb=>{timers++;cb();}};
vm.createContext(env);
vm.runInContext(block+'\nglobalThis.attach=attachChromeServiceWorker;',env);
const missing=()=>Error('Protocol error (Target.attachToTarget): No target with given id found');
async function scenario(name, outcomes, expectedPass, expectedAttempts,expectedMessage=''){
 let calls=0,attachments=0;
 const browser={waitForTarget:async predicate=>{
  calls++;
  const x=outcomes[Math.min(calls-1,outcomes.length-1)];
  if(x==='timeout')throw Error('Timed out waiting for target');
  const target={type:()=>x==='wrongType'?'page':'service_worker',
   url:()=>x==='wrongUrl'?'http://127.0.0.1/':'chrome-extension://abcdefghijklmnopabcdefghijklmnop/background.js',
   worker:async()=>{
    attachments++;
    if(x==='missing')throw missing();
    if(x==='otherError')throw Error('Protocol error (Target.attachToTarget): permission denied');
    if(x==='nullWorker')return null;
    return {evaluate:async()=>({version:'1.52.333'})};
   }};
  if(!predicate(target))throw Error('Browser target predicate rejected invalid type or URL');
  return target;
 }};
 let ok=false,error=null;
 try {
  const result=await env.attach(browser);
  assert.ok(result.worker,'worker returned');
  assert.equal(result.attempts,expectedAttempts);
  assert.equal(result.target.type(),'service_worker');
  ok=true;
 }catch(e){error=String(e?.message||e);}
 assert.equal(ok,expectedPass,name+' outcome');
 assert.equal(calls,expectedAttempts,name+' attempts');
 if(!expectedPass)assert.ok(error.includes(expectedMessage),name+' expected error '+error);
 return {name,passed:true,attempts:calls,attached:attachments,success:ok};
}
(async()=>{
 const cases=[
 ['initial worker attaches',['success'],true,1],
 ['one exact transient attach race then verified worker',['missing','success'],true,2],
 ['two transient attach races then verified worker',['missing','missing','success'],true,3],
 ['all three missing targets must fail',['missing','missing','missing'],false,3,'No target with given id found'],
 ['unrelated protocol error fails immediately',['otherError'],false,1,'permission denied'],
 ['wrong target type fails immediately',['wrongType'],false,1,'predicate rejected'],
 ['wrong target URL fails immediately',['wrongUrl'],false,1,'predicate rejected'],
 ['null workers never count as verified',['nullWorker','nullWorker','nullWorker'],false,3,'MV3 worker unavailable'],
 ['timeout waiting for first target fails',['timeout'],false,1,'Timed out'],
 ['missing followed by null then success',['missing','nullWorker','success'],true,3],
 ['null followed by real worker',['nullWorker','success'],true,2]
 ];
 const results=[];
 for(const [name,outcomes,pass,attempts,error] of cases)
  results.push(await scenario(name,outcomes,pass,attempts,error||''));
 assert.equal(results.length,11);
 assert.ok(timers>=6);
 console.log('QA1619_MV3_ATTACH_SOURCE_EXACT '+JSON.stringify({
  testSHA256:expected,cases:results,total:11,passed:11,failed:0,
  retryOnlyExactMissingTarget:true,maxAttempts:3,unrelatedErrorsFailClosed:true,
  runtimeChromeRequiredByOtherJob:true,physicalAuthenticatedSends:0,release:'BLOCKED'
 }));
})().catch(e=>{console.error(e);process.exitCode=1;});
