
'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const O=require(path.join(__dirname,'coordinator_original.cjs'));
const C=require(path.join(__dirname,'coordinator_trial.cjs'));
const deepClone=x=>structuredClone(x);
const hashA='a'.repeat(64), hashB='b'.repeat(64);
let evaluated=0, suites={};
function test(name,fn) {
  return Promise.resolve().then(fn).then(()=>{
    evaluated++;suites[name.split(':')[0]]=(suites[name.split(':')[0]]||0)+1;
  });
}
function equivalent(name,fn) {
  return test(name,async()=>{
    const x=await fn(O),y=await fn(C);
    assert.deepStrictEqual(y,x,JSON.stringify({name,old:x,new:y}).slice(0,500));
  });
}
function goodMarker(api,overrides={}) {
 const inventory=Object.fromEntries(api.FILES.map(f=>[f,hashA]));
 return {schema:api.SCHEMA,channel:'stable',extensionId:'stable-extension',phase:'PREPARE',
 generation:33,fromVersion:'1.52.333',toVersion:'1.52.334',inventory,...deepClone(overrides)};
}
function fixtureCoordinator(api,opt={}) {
 const m=goodMarker(api,{phase:opt.phase||'PREPARE'});
 const effects=[];
 const binding=api.binding(m);
 const prior=opt.priorPhase?{
 schema:api.SCHEMA,generation:opt.priorGeneration||33,binding:opt.otherBinding?'BAD':binding,
 fromVersion:'1.52.333',toVersion:'1.52.334',phase:opt.priorPhase,checkpointHash:hashB
 }:null;
 const adapter={
 channel:'stable',extensionId:'stable-extension',
 readMarker:async()=>{effects.push('readMarker');return opt.markerNull?null:opt.markerInvalid?{phase:'WAT'}:deepClone(m);},
 readReceipt:async()=>{effects.push('readReceipt');return opt.receiptInvalid?{schema:'BAD'}:deepClone(prior);},
 writeReceipt:async r=>{effects.push(['receipt',deepClone(r)]);},
 authorized:async r=>{effects.push('authorized');return !opt.unauthorized;},
 identity:async()=>{effects.push('identity');return opt.identityMissing?null:
 {extensionId:opt.wrongExtension?'wrong-extension':'stable-extension',workerVersion:
 opt.postReload?'1.52.334':'1.52.333',manifestVersion:opt.workerManifestMismatch?'1.52.332':
 opt.postReload?'1.52.334':'1.52.333'};},
 readFile:async file=>{effects.push(['readFile',file]);if(opt.readFileThrows)throw Error('READ_FAIL');return new Uint8Array([1]).buffer;},
 sha256:async bytes=>{effects.push('sha256');return opt.badHash?hashB:hashA;},
 now:()=>44,
 reload:async()=>{effects.push('reload');if(opt.reloadThrows)throw Error('RELOAD_FAIL');},
 withFence:async fn=>fn({
 pauseAndInspect:async()=>{effects.push('pauseAndInspect');return {quiescent:!opt.notQuiescent,
 checkpointHash:opt.checkpointMismatch?hashA:hashB};},
 releaseVerified:async()=>{effects.push('releaseVerified');return !opt.releaseFails;},
 releaseAborted:async()=>{effects.push('releaseAborted');return !opt.releaseFails;}
 })
 };
 return {adapter,effects};
}
(async()=>{
 assert.equal(O.SCHEMA,C.SCHEMA);
 assert.deepStrictEqual([...O.FILES],[...C.FILES]);
 for(const [a,b] of [
 ['1.52.333','1.52.334'],['1.52.334','1.52.333'],['1.52.333','1.52.333'],
 ['1.2','1.2.0'],['1.2.0.1','1.2'],['1.2.0.2','1.2.0.1'],
 ['0.0','0.0.1'],['65535.0.1','1.0.0'],['65536.0','1.0'],
 ['01.1','1.0'],['invalid','1.0'],['1.0','invalid'],[null,'1.0'],
 ['1.0',null],[1,'1'],['1.2.3.4.5','1.2'],['1.2.3.4','1.2.3.3']])
  await equivalent('version:'+JSON.stringify([a,b]),u=>u.newer(a,b));
 const markerChanges=[
 {},{schema:'bad'},{channel:'other'},{extensionId:'wrong'},{generation:0},
 {generation:-1},{generation:1.1},{generation:'33'},{phase:'MISSING'},
 {phase:'COMMITTED'},{phase:'ABORTED'},{phase:'PREPARE'},
 {fromVersion:'1.52.334'},{toVersion:'1.52.333'},
 {toVersion:'65536.0.0'},{toVersion:'01.3.5'},
 {inventory:{}},{inventory:[]},{inventory:null},{inventory:42},
 {extra:'x'},{channel:null},{schema:null},{fromVersion:'bad'},
 ];
 for(const item of markerChanges)await equivalent('marker:'+JSON.stringify(item),u=>{
   const m=goodMarker(u,item);return u.parseMarker(m,'stable','stable-extension');
 });
 const otherMarkers=[null,undefined,false,0,42,[],{},'invalid'];
 for(const v of otherMarkers)await equivalent('marker-invalid:'+JSON.stringify(v),u=>u.parseMarker(v,'stable','stable-extension'));
 await equivalent('marker:missing-inventory-key',u=>{
  const m=goodMarker(u);delete m.inventory[u.FILES[0]];return u.parseMarker(m,'stable','stable-extension');
 });
 await equivalent('marker:wrong-hash',u=>{
  const m=goodMarker(u);m.inventory[u.FILES[0]]='G'.repeat(64);return u.parseMarker(m,'stable','stable-extension');
 });
 await equivalent('marker:added-inventory-key',u=>{
  const m=goodMarker(u);m.inventory.extra=hashA;return u.parseMarker(m,'stable','stable-extension');
 });
 for(const opt of [{},{badHash:true},{readFileThrows:true}])await equivalent('payload:'+JSON.stringify(opt),async u=>{
  const m=goodMarker(u);const logs=[];
  const okay=await u.verifyPayload(m,async f=>{logs.push(f);if(opt.readFileThrows)throw Error('FAIL');return new ArrayBuffer(2);},async()=>opt.badHash?hashB:hashA);
  return {okay,readCount:logs.length};
 });
 const configs=[
 {},{phase:'COMMITTED'},{phase:'ABORTED'},{receiptInvalid:true},{markerNull:true},
 {markerInvalid:true},{unauthorized:true},{identityMissing:true},{wrongExtension:true},
 {workerManifestMismatch:true},{priorPhase:'PREPARED'},{priorPhase:'VERIFIED'},
 {priorPhase:'RELOAD_RESERVED'},{priorPhase:'ABORTED'},{priorPhase:'RELOAD_FAILED'},
 {priorPhase:'PREPARED',priorGeneration:34},{priorPhase:'PREPARED',priorGeneration:32},
 {priorPhase:'PREPARED',otherBinding:true},{priorPhase:'VERIFIED',postReload:true},
 {priorPhase:'RELOAD_RESERVED',postReload:true},
 {priorPhase:'RELOAD_RESERVED',postReload:true,notQuiescent:true},
 {priorPhase:'RELOAD_RESERVED',postReload:true,releaseFails:true},
 {priorPhase:'RELOAD_RESERVED',postReload:true,checkpointMismatch:true},
 {phase:'COMMITTED',priorPhase:'PREPARED'},
 {phase:'COMMITTED',priorPhase:'PREPARED',badHash:true},
 {phase:'COMMITTED',priorPhase:'PREPARED',readFileThrows:true},
 {phase:'COMMITTED',priorPhase:'PREPARED',notQuiescent:true},
 {phase:'COMMITTED',priorPhase:'PREPARED',checkpointMismatch:true},
 {phase:'COMMITTED',priorPhase:'PREPARED',reloadThrows:true},
 {phase:'COMMITTED',priorPhase:'VERIFIED',postReload:true},
 {phase:'ABORTED',priorPhase:'PREPARED'},
 {phase:'ABORTED',priorPhase:'PREPARED',releaseFails:true},
 {phase:'ABORTED',priorPhase:'PREPARED',wrongExtension:true},
 {phase:'PREPARE',notQuiescent:true},
 {phase:'PREPARE',priorPhase:'PREPARED'},
 {phase:'PREPARE',priorPhase:'PREPARED',checkpointMismatch:true}
 ];
 for(const opts of configs)await equivalent('coordinator:'+JSON.stringify(opts),async u=>{
  const {adapter,effects}=fixtureCoordinator(u,opts);
  try{const result=await u.createCoordinator(adapter).tick();return {result,effects};}
  catch(e){return {exception:String(e),effects};}
 });
 // Same coordinator must remain serialized on concurrent tick requests.
 await equivalent('coordinator:serialized-three-ticks',async u=>{
  const {adapter,effects}=fixtureCoordinator(u,{});
  const coordinator=u.createCoordinator(adapter);
  const results=await Promise.all([coordinator.tick(),coordinator.tick(),coordinator.tick()]);
  return {results,effects};
 });
 console.log(JSON.stringify({allCasesEqual:true,passed:evaluated,total:evaluated,suites}));
})().catch(e=>{console.error(e&&e.stack||String(e));process.exitCode=1;});
