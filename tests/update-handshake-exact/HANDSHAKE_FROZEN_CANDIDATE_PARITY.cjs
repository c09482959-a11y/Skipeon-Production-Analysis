
'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const nodeCrypto=require('node:crypto');
const crypto=nodeCrypto.webcrypto;
const O=require(path.join(__dirname,'FROZEN','update_handshake.js'));
const C=require(path.join(__dirname,'CANDIDATE','update_handshake.js'));
const OU=require(path.join(__dirname,'FROZEN','update_coordinator.js'));
const CU=require(path.join(__dirname,'CANDIDATE','update_coordinator.js'));
assert.deepStrictEqual([...OU.FILES],[...CU.FILES]);
const digest=nodeCrypto.createHash('sha256').update(Buffer.from([1,2,3,4])).digest('hex'),checkpoint='b'.repeat(64);
let total=0;
const results={};
async function equivalent(group,name,run){
 let old,newer;
 try{old=await run(O,OU);}catch(e){old={error:String(e)};}
 try{newer=await run(C,CU);}catch(e){newer={error:String(e)};}
 if(group==='handshake') {
   const oracle=new Map([
    [JSON.stringify({}),'PREPARED'],
    [JSON.stringify({phase:'COMMITTED'}),'HOLD_NO_PREPARE_RECEIPT'],
    [JSON.stringify({phase:'COMMITTED',prior:'PREPARED'}),'RELOAD_RESERVED'],
    [JSON.stringify({phase:'COMMITTED',prior:'PREPARED',reloadFailed:true}),'HOLD_RELOAD_FAILED'],
    [JSON.stringify({phase:'COMMITTED',prior:'VERIFIED',afterReload:true}),'VERIFIED'],
    [JSON.stringify({phase:'COMMITTED',prior:'VERIFIED',afterReload:true,identityDriftAfterFirst:true}),'HOLD_RELEASE_VERIFICATION'],
    [JSON.stringify({phase:'COMMITTED',prior:'VERIFIED',afterReload:true,payloadTamperAfterFirstVerification:true}),'HOLD_RELEASE_VERIFICATION'],
    [JSON.stringify({phase:'ABORTED',prior:'PREPARED'}),'ABORTED'],
    [JSON.stringify({phase:'ABORTED',prior:'PREPARED',missingAbortProof:true}),'HOLD_ABORT_VERIFICATION'],
    [JSON.stringify({phase:'ABORTED',prior:'PREPARED',invalidAbortHash:true}),'HOLD_ABORT_VERIFICATION'],
    [JSON.stringify({noAuthorization:true}),'HOLD_UNAUTHORIZED_RELEASE']
   ]);
   if(oracle.has(name)) {
    assert.equal(old?.result?.status,oracle.get(name),'BASELINE_ORACLE_MISSING_'+name);
    assert.equal(newer?.result?.status,oracle.get(name),'CANDIDATE_ORACLE_MISSING_'+name);
   }
   if(name===JSON.stringify({phase:'COMMITTED',prior:'PREPARED'})){
    assert.ok(old.effects.includes('reload'),'MISSING_RELOAD_ACTION');
    assert.ok(old.effects.some(e=>Array.isArray(e)&&e[0]==='writeReceipt'&&e[1]?.phase==='RELOAD_RESERVED'),'MISSING_ATOMIC_RELOAD_RECEIPT');
   }
   if(name===JSON.stringify({phase:'ABORTED',prior:'PREPARED'})) {
    assert.ok(old.effects.some(e=>Array.isArray(e)&&e[0]==='release'&&e[1]?.phase==='ABORTED'),'MISSING_TRUSTED_ABORT_RELEASE');
   }
 }
 assert.deepStrictEqual(newer,old,group+'/'+name+' '+JSON.stringify({old,newer}).slice(0,1200));
 results[group]=(results[group]||0)+1;
 total++;
}
function marker(u,opts={}){
 return {schema:u.SCHEMA,channel:'production',extensionId:'qualified-id',phase:opts.phase||'PREPARE',
  generation:42,fromVersion:'1.52.333',toVersion:'1.52.334',
  inventory:Object.fromEntries(u.FILES.map(f=>[f,digest]))};
}
function authorization(u,m,opt={}){
 return {schema:'skipeon-update-authorization-v1',channel:'production',extensionId:'qualified-id',
 generation:42,binding:u.binding(m),fromVersion:'1.52.333',toVersion:'1.52.334',qualificationSHA256:digest,
 primaryPassed:true,identicalPassed:true,predecessorInventory:Object.fromEntries(u.FILES.map(f=>[f,digest])),...opt};
}
function setup(H,U,opt={}){
 const effects=[];
 let n=0;
 let payloadReads=0, identityCalls=0;
 const m=marker(U,opt);
 let auth=authorization(U,m,opt.authorizationOverrides||{});
 if(opt.noAuthorization)auth=null;
 if(opt.differentAuthorizationBinding)auth.binding='mismatch';
 const prior=opt.prior?{schema:U.SCHEMA,generation:opt.priorGeneration||42,binding:opt.priorDifferentBinding?'DIFFERENT':U.binding(m),
 fromVersion:'1.52.333',toVersion:'1.52.334',phase:opt.prior,checkpointHash:checkpoint}:null;
 const markerBody=opt.markerInvalid?'{INVALID':JSON.stringify(opt.markerMissingSchema?{...m,schema:undefined}:m);
 const body=Buffer.from([1,2,3,4]);
 function dir(){
  return {
   kind:opt.invalidHandleKind?'file':'directory',
   queryPermission:async()=>{effects.push('permission');if(opt.permissionThrow)throw Error('PERM_THROW');return opt.permissionDenied?'denied':'granted';},
   getDirectoryHandle:async name=>{effects.push('subdir:'+name);return dir();},
   getFileHandle:async name=>{
    effects.push('file:'+name);
    if(opt.missingFile)throw Object.assign(Error('missing'),{name:'NotFoundError'});
    const isMarker=name==='skipeon-update-generation.json';
    if(!isMarker)payloadReads++;
    return {kind:opt.fileKindWrong?'directory':'file',name:opt.filenameWrong?'wrong':name,
     getFile:async()=>{effects.push('getFile');
      return {size:opt.sizeInvalid?0:(isMarker?markerBody.length:body.byteLength),
       text:async()=>markerBody,
       arrayBuffer:async()=>{
        const value=opt.payloadTamperAfterFirstVerification && payloadReads>U.FILES.length?Buffer.from([4,3,2,1]):body;
        return value.buffer.slice(value.byteOffset,value.byteOffset+value.byteLength);
       }};
     }};
   }
  };
 }
 const adapter={
  channel:'production',extensionId:'qualified-id',crypto,
  readDirectory:async()=>{effects.push('readDirectory');return opt.nullDirectory?null:dir();},
  readAuthorization:async()=>{effects.push('readAuthorization');return auth;},
  requestDrain:async()=>{effects.push('requestDrain');return !opt.drainFailed;},
  wakeController:async()=>{effects.push('wakeController');},
  inspectParked:async()=>{effects.push('inspectParked');return {quiescent:!opt.notQuiescent,checkpointHash:opt.checkpointDifferent?digest:checkpoint};},
  identity:async()=>{effects.push('identity');identityCalls++;return opt.noIdentity?null:{
   extensionId:opt.wrongIdentityExtension?'wrong':'qualified-id',
   workerVersion:opt.identityDriftAfterFirst&&identityCalls>1?'1.52.333':opt.afterReload?'1.52.334':'1.52.333',
   manifestVersion:opt.manifestMismatch?'1.52.332':opt.afterReload?'1.52.334':'1.52.333'};},
  release:async x=>{effects.push(['release',x]);return !opt.releaseFails;},
  readReceipt:async()=>{effects.push('readReceipt');return opt.invalidReceipt?{phase:'INVALID'}:prior;},
  writeReceipt:async r=>{effects.push(['writeReceipt',r]);},
  now:()=>42,
  reload:async()=>{effects.push('reload');if(opt.reloadFailed)throw Error('RELOAD_FAILURE');},
  withUpdateTransaction:async fn=>{effects.push('withUpdateTransaction');return fn();},
  readAbortProof:async()=>{
   effects.push('readAbortProof');
   return opt.missingAbortProof?null:
    {phase:'ROLLED_BACK',binding:U.binding(m),generation:m.generation,checkpointHash:checkpoint,
      predecessorInventoryHash:opt.invalidAbortHash?checkpoint:await H.digest(JSON.stringify(
       Object.fromEntries(U.FILES.map(f=>[f,digest]))),crypto)};
  }
 };
 return {adapter,effects};
}
(async()=>{
 for(const str of ['', 'abc', '🦉','{"canonical":true}','a'.repeat(104)]){
  await equivalent('digest','utf8:'+str,async H=>H.digest(str,crypto));
 }
 for(const arr of [new Uint8Array([]),new Uint8Array([0,1,2]),new Uint8Array(64).fill(255)]){
  await equivalent('digest','bytes:'+arr.length,async H=>H.digest(arr,crypto));
 }
 const variants=[
 {},{schema:'bad'}, {channel:'wrong'},{extensionId:'different'}, {generation:0},
 {generation:43},{binding:'forged'},{fromVersion:'1.52.332'},{toVersion:'1.52.335'},
 {qualificationSHA256:'x'}, {qualificationSHA256:'A'.repeat(64)}, {primaryPassed:false},
 {identicalPassed:false},{predecessorInventory:{}},{predecessorInventory:null},
 {predecessorInventory:[]},{extra:'ignored'}
 ];
 for(const v of variants){
  await equivalent('authorization',JSON.stringify(v),async (H,U)=>{
   const m=marker(U);const a=authorization(U,m,v);return H.validAuthorization(a,m);
  });
 }
 for(const invalid of [null,false,0,{},[],undefined,'none']){
  await equivalent('authorization-invalid',String(invalid),async(H,U)=>H.validAuthorization(invalid,marker(U)));
 }
 const flows=[
 {},{phase:'COMMITTED'},{phase:'ABORTED'}, {prior:'PREPARED'}, {prior:'VERIFIED'}, {prior:'RELOAD_RESERVED'},
 {prior:'ABORTED'}, {prior:'RELOAD_FAILED'}, {prior:'PREPARED',priorGeneration:43},
 {prior:'PREPARED',priorDifferentBinding:true},
 {prior:'RELOAD_RESERVED',afterReload:true},{prior:'VERIFIED',afterReload:true},
 {prior:'RELOAD_RESERVED',afterReload:true,notQuiescent:true},
 {prior:'RELOAD_RESERVED',afterReload:true,releaseFails:true},
 {prior:'RELOAD_RESERVED',afterReload:true,checkpointDifferent:true},
 {phase:'COMMITTED',prior:'PREPARED'},{phase:'COMMITTED',prior:'PREPARED',missingFile:true},
 {phase:'COMMITTED',prior:'PREPARED',sizeInvalid:true},
 {phase:'COMMITTED',prior:'PREPARED',filenameWrong:true},
 {phase:'COMMITTED',prior:'PREPARED',fileKindWrong:true},
 {phase:'COMMITTED',prior:'PREPARED',notQuiescent:true},
 {phase:'COMMITTED',prior:'PREPARED',checkpointDifferent:true},
 {phase:'COMMITTED',prior:'PREPARED',reloadFailed:true},
 {phase:'COMMITTED',prior:'VERIFIED',afterReload:true},
 {phase:'COMMITTED',prior:'VERIFIED',afterReload:true,identityDriftAfterFirst:true},
 {phase:'COMMITTED',prior:'VERIFIED',afterReload:true,payloadTamperAfterFirstVerification:true},
 {phase:'ABORTED',prior:'PREPARED'},
 {phase:'ABORTED',prior:'PREPARED',missingAbortProof:true},
 {phase:'ABORTED',prior:'PREPARED',invalidAbortHash:true},
 {phase:'ABORTED',prior:'PREPARED',releaseFails:true},
 {phase:'ABORTED',prior:'PREPARED',wrongIdentityExtension:true},
 {noAuthorization:true},{differentAuthorizationBinding:true},
 {authorizationOverrides:{primaryPassed:false}},{authorizationOverrides:{identicalPassed:false}},
 {authorizationOverrides:{qualificationSHA256:'bad'}},{authorizationOverrides:{predecessorInventory:{}}},
 {nullDirectory:true},{invalidHandleKind:true},{permissionDenied:true},{permissionThrow:true},
 {markerInvalid:true},{markerMissingSchema:true},{wrongIdentityExtension:true},
 {notQuiescent:true},{drainFailed:true},{noIdentity:true},{manifestMismatch:true},
 {invalidReceipt:true},{prior:'PREPARED',authorizationOverrides:{primaryPassed:false}},
 {prior:'PREPARED',authorizationOverrides:{predecessorInventory:{}}},
 {phase:'COMMITTED',prior:'PREPARED',authorizationOverrides:{qualificationSHA256:'bad'}},
 {prior:'PREPARED',noIdentity:true}
 ];
 for(const opt of flows){
  await equivalent('handshake',JSON.stringify(opt),async (H,U)=>{
   const {adapter,effects}=setup(H,U,opt);
   try {return {result:await H.createHandshake(adapter).tick(),effects};}
   catch(e){return {error:String(e),effects};}
  });
 }
 await equivalent('handshake','three-concurrent-ticks',async(H,U)=>{
   const {adapter,effects}=setup(H,U,{});
   const h=H.createHandshake(adapter);
   try{return {results:await Promise.all([h.tick(),h.tick(),h.tick()]),effects};}
   catch(e){return {error:String(e),effects};}
 });
 console.log(JSON.stringify({passed:total,total,allEqual:true,groups:results}));
})().catch(e=>{console.error(e.stack||String(e));process.exitCode=1;});
