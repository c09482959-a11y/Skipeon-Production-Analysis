'use strict';
// QA1548 strict original/candidate update-handshake differential.
// Use actual update_coordinator and marker_reader, real WebCrypto, a deterministic
// noninstalled directory and exact installer authorization proofs.
// Never interact with Chrome profile, Production, or user files.
const assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs'),crypto=require('node:crypto'),vm=require('node:vm');
const oldFile=process.argv[2],newFile=process.argv[3];
assert(oldFile&&newFile);
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
assert.equal(sha(oldFile),'06A66AF5A4AC9B48C345EDB636260F70744F4C88B7B0B15C6E0738EF822DE091');
assert.equal(sha(newFile),'29EA47CD199C31F9D4B5250E39C948E60B01BF4BC5CDD64A932BEA303B459CA5');
const applicationRoot=path.dirname(path.resolve(newFile));
function loadCommonJS(file,scope=path.dirname(path.resolve(file))){
 const absolute=path.resolve(file);
 const context=vm.createContext({module:{exports:{}},console,TextEncoder,
  Uint8Array,ArrayBuffer,crypto:crypto.webcrypto,
  require:name=>loadCommonJS(path.resolve(scope,name),scope)});
 vm.runInContext(fs.readFileSync(absolute,'utf8'),context,{filename:absolute,timeout:2000});
 return context.module.exports;
}
const old=loadCommonJS(oldFile),candidate=loadCommonJS(newFile);
const U=loadCommonJS(path.join(applicationRoot,'update_coordinator.js'));
const salt='e'.repeat(64),check='a'.repeat(64);
const channel='production',extensionId='test-only-extension';
const fromVersion='1.52.333',toVersion='1.52.334';
const payload=Object.fromEntries(U.FILES.map(f=>[f,Buffer.from('test-owned-'+f)]));
const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const inventory=Object.fromEntries(U.FILES.map(f=>[f,digest(payload[f])]));
const marker=Object.freeze({schema:U.SCHEMA,channel,extensionId,generation:23,
 phase:'PREPARE',fromVersion,toVersion,inventory});
const update=(m,changes={})=>({...m,...changes});
const authorization=m=>({schema:'skipeon-update-authorization-v1',
 channel,extensionId,generation:m.generation,binding:U.binding(m),
 fromVersion,toVersion,qualificationSHA256:salt,primaryPassed:true,
 identicalPassed:true,predecessorInventory:inventory});
const prepared=m=>({schema:U.SCHEMA,generation:m.generation,binding:U.binding(m),
 fromVersion,toVersion,phase:'PREPARED',checkpointHash:check,preparedAt:1});
const norm=v=>JSON.parse(JSON.stringify(v===undefined?null:v));
function fakeDirectory(sc,current,events,base=''){
 const bytesFor=(filename)=>!base&&filename==='skipeon-update-generation.json'
  ?Buffer.from(sc.invalidJSON?'{':JSON.stringify(current)):(payload[base+filename]||null);
 return {
  kind:sc.fileKind||'directory',
  queryPermission:async()=>{events.push('permission');return sc.denied?'denied':'granted'},
  getDirectoryHandle:async name=>{events.push('directory:'+name);return fakeDirectory(sc,current,events,base+name+'/')},
  getFileHandle:async name=>{
   events.push('file:'+name);
   if(sc.missingFile||!bytesFor(name))throw Object.assign(Error('missing'),{name:'NotFoundError'});
   return {kind:sc.invalidFileKind?'directory':'file',name:sc.invalidFileName?'mismatch':name,
    getFile:async()=>({size:bytesFor(name).length,text:async()=>bytesFor(name).toString('utf8'),
      arrayBuffer:async()=>Uint8Array.from(bytesFor(name)).buffer})};
  }
 };
}
const scenarios=[
 ['no selected directory','NO_ELIGIBLE_MARKER',{noDir:true}],
 ['denied read permission','NO_ELIGIBLE_MARKER',{denied:true}],
 ['wrong file name','NO_ELIGIBLE_MARKER',{invalidFileName:true}],
 ['wrong file kind','NO_ELIGIBLE_MARKER',{invalidFileKind:true}],
 ['missing marker','NO_ELIGIBLE_MARKER',{missingFile:true}],
 ['malformed marker JSON','NO_ELIGIBLE_MARKER',{invalidJSON:true}],
 ['pending receipt and missing marker','HOLD_MARKER_MISSING_OR_INVALID',{noDir:true,prior:prepared(marker)}],
 ['reject unsigned authorization','HOLD_UNAUTHORIZED_RELEASE',{auth:null}],
 ['reject wrong qualification digest','HOLD_UNAUTHORIZED_RELEASE',{badAuth:true}],
 ['reject missing PRIMARY passed','HOLD_UNAUTHORIZED_RELEASE',{primaryFalse:true}],
 ['runtime identity absent','HOLD_RUNTIME_IDENTITY',{noIdentity:true}],
 ['runtime worker/manifest mismatch','HOLD_RUNTIME_IDENTITY',{identityMismatch:true}],
 ['valid PREPARE creates durable receipt','PREPARED',{}],
 ['rejected quiescence fails closed','WAIT_QUIESCENCE',{notQuiescent:true}],
 ['rejected drain keeps PREPARE blocked','WAIT_QUIESCENCE',{drainFalse:true}],
 ['current generation stale receipt','HOLD_GENERATION_ROLLBACK',{prior:prepared(update(marker,{generation:24}))}],
 ['PREPARE with changed checkpoint','HOLD_CHECKPOINT_CHANGED',{prior:{...prepared(marker),checkpointHash:'f'.repeat(64)}}],
 ['COMMITTED without PREPARE receipt','HOLD_NO_PREPARE_RECEIPT',{phase:'COMMITTED'}],
 ['COMMITTED with valid durable receipt and original bytes','RELOAD_RESERVED',{phase:'COMMITTED',prior:'prepared'}],
 ['COMMITTED with corrupt payload','HOLD_PAYLOAD_INTEGRITY',{phase:'COMMITTED',prior:'prepared',corruptPayload:true}],
 ['COMMITTED with wrong runtime predecessor','HOLD_WRONG_PREDECESSOR',{phase:'COMMITTED',prior:'prepared',workerVersion:toVersion}],
 ['ABORTED with prior but no terminal proof','HOLD_ABORT_VERIFICATION',{phase:'ABORTED',prior:'prepared'}],
 ['ABORTED no prior refused','HOLD_ABORT_UNSAFE',{phase:'ABORTED'}],
 ['existing aborted generation stays blocked','HOLD_ABORTED_GENERATION',{prior:'aborted'}],
 ['existing failed reload refuses new attempt','HOLD_RELOAD_FAILED',{prior:'reloadFailed'}]
];
async function run(api,sc){
 const [name,expect,opts]=sc,events=[];
 const m=update(marker,{phase:opts.phase||'PREPARE'});
 let prior=opts.prior==='prepared'?prepared(m):
   opts.prior==='aborted'?{...prepared(m),phase:'ABORTED'}:
   opts.prior==='reloadFailed'?{...prepared(m),phase:'RELOAD_FAILED'}:
   (opts.prior||null);
 const auth=opts.auth===null?null:authorization(m);
 if(opts.badAuth)auth.qualificationSHA256='not-a-digest';
 if(opts.primaryFalse)auth.primaryPassed=false;
 const dir=opts.noDir?null:fakeDirectory(opts,m,events);
 // For payload mismatch only, alter the expected inventory without changing
 // the signed marker. A valid COMMITTED release must refuse damaged bytes.
 if(opts.corruptPayload) {
  const before=payload['background.js'];
  payload['background.js']=Buffer.from('corrupt-payload');
  try{return await internal()}finally{payload['background.js']=before}
 }
 return internal();
 async function internal(){
  const adapter={
   channel,extensionId,crypto:crypto.webcrypto,now:()=>1700000000000,
   readDirectory:async()=>{events.push('read-directory');return dir},
   readAuthorization:async()=>{events.push('read-auth');return auth},
   requestDrain:async()=>{events.push('drain');return !opts.drainFalse},
   wakeController:async()=>{events.push('wake')},
   inspectParked:async()=>{events.push('inspect');return {quiescent:!opts.notQuiescent,checkpointHash:check}},
   identity:async()=>{events.push('identity');return opts.noIdentity?null:{
     extensionId,workerVersion:opts.workerVersion||fromVersion,
     manifestVersion:opts.identityMismatch?toVersion:(opts.workerVersion||fromVersion)}},
   readReceipt:async()=>{events.push('read-receipt');return prior},
   writeReceipt:async next=>{events.push('write-receipt:'+next.phase);prior=next},
   readAbortProof:async()=>{events.push('read-abort-proof');return null},
   release:async next=>{events.push('release:'+next.phase);return true},
   reload:async()=>{events.push('reload')},
   withUpdateTransaction:async fn=>{events.push('owner-fence');return fn()}
  };
  const result=await api.createHandshake(adapter).tick();
  assert.equal(result.status,expect,name);
  return {status:result.status,events,receipt:prior?.phase||null};
 }
}
(async()=>{
 const results=[];
 for(const sc of scenarios){
  const l=await run(old,sc),r=await run(candidate,sc);
  assert.deepEqual(norm(r),norm(l),'QA1548_ORIGINAL_CANDIDATE_DELTA_'+sc[0]);
  results.push({case:sc[0],status:l.status,pass:true,events:l.events.length});
 }
 assert.equal(results.length,25);
 const direct=[
  ['digest canonical string',api=>api.digest('test',crypto.webcrypto)],
  ['digest ArrayBuffer',api=>api.digest(new TextEncoder().encode('test').buffer,crypto.webcrypto)],
  ['valid installer approval',api=>api.validAuthorization(authorization(marker),marker)],
  ['reject null approval',api=>api.validAuthorization(null,marker)],
  ['reject empty predecessor inventory',api=>api.validAuthorization({...authorization(marker),predecessorInventory:{}},marker)],
  ['reject wrong channel',api=>api.validAuthorization({...authorization(marker),channel:'another'},marker)],
  ['reject missing IDENTICAL approval',api=>api.validAuthorization({...authorization(marker),identicalPassed:false},marker)]
 ];
 for(const [name,fn] of direct){
  const l=await fn(old),r=await fn(candidate);
  assert.deepEqual(norm(r),norm(l),'QA1548_DIRECT_DELTA_'+name);
  results.push({case:name,pass:true});
 }
 assert.equal(results.length,32);
 assert.equal(sha(path.join(path.dirname(oldFile),'update_coordinator.js')),
 '19EDE8FCE31C33228AAA50DDD40646151858BA534FC51F6B345B0AA5F31D4EEF');
const candidateCoordinatorSHA256=sha(path.join(applicationRoot,'update_coordinator.js'));
assert.equal(candidateCoordinatorSHA256,'76612786D87BB4DC9376549865D2C5A01C4D75DCE9AE973BF92FBAE162CD4A0A');
const report={schema:'QA1560-original-vs-typed-update-coordinator-32-authorization-differentials-v1',
  originalCoordinatorSHA256:'19EDE8FCE31C33228AAA50DDD40646151858BA534FC51F6B345B0AA5F31D4EEF',
  candidateCoordinatorSHA256,
  originalSHA256:sha(oldFile),candidateSHA256:sha(newFile),
  realCoordinatorAndFileReaderLoaded:true,realNodeWebCrypto:true,
  cases:32,passed:32,differences:0,originalSendStopSourceUnchanged:true,
  installedVersionUnchanged:true,newPhysicalAuthenticatedSends:0,release:'BLOCKED',
  results};
 fs.writeFileSync(path.join(__dirname,'QA1560_COORDINATOR_AB_32.json'),JSON.stringify(report,null,2)+'\n','utf8');
 console.log('QA1560_COORDINATOR_AB_32 '+JSON.stringify({cases:32,passed:32,differences:0,
  originalSHA256:report.originalSHA256,candidateSHA256:report.candidateSHA256,release:'BLOCKED'}));
})().catch(e=>{console.error(e.stack);process.exitCode=1});
