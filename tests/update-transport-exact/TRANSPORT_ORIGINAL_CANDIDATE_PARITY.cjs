
'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {webcrypto:crypto}=require('node:crypto');
const O=require(path.join(__dirname,'transport_original.cjs'));
const C=require(path.join(__dirname,'transport_trial.cjs'));
let passed=0;
const population={};
async function test(label,fn){
 const [old,now]=await Promise.all([capture(()=>fn(O,'original')),capture(()=>fn(C,'candidate'))]);
 assert.deepStrictEqual(now,old,label+' '+JSON.stringify({old,now}).slice(0,1100));
 passed++;
 const group=label.split(':')[0];
 population[group]=(population[group]||0)+1;
}
async function capture(fn) {
 try{return {result:await fn()};}
 catch(e){return {thrown:e?.name||'UnknownError',message:String(e?.message||e)};}
}
assert.deepStrictEqual({...O.FILES},{...C.FILES});
const raw='a'.repeat(64),wrong='b'.repeat(64);
const keys=['authorization','abort','receipt'];
(async()=>{
const key=await O.importKey(raw,crypto);
const other=await O.importKey(wrong,crypto);
const json=[
 null,true,false,0,1,-1,3.5,'','abc','🦊',[],[1,2,3],
 [null,{b:2,a:1}],{z:3,a:1},{nested:{b:{z:9,x:1},a:0}}, {a:[{z:1,a:2},[4,3],null]},
 {array:[null,false,true,4,'a']},{base:{a:{a:{z:0,b:1}}}},
 {emoji:'🐙',dash:'a-b',quotes:'a"b'},
 {number:100000,negative:-20,fraction:0.4},
];
for(const [i,value] of json.entries())await test('canonical:'+i,async u=>u.canonical(value));
for(const [i,x] of [raw,wrong,'0'.repeat(64),'f'.repeat(64),'F'.repeat(64),'xyz','',null,42,undefined,'0'.repeat(63),'0'.repeat(65)].entries())
 await test('importKey:'+i,async u=>{
  const item=await u.importKey(x,crypto);
  return {type:item.type,algorithm:item.algorithm,usages:[...item.usages],extractable:item.extractable};
 });
const bodies=[
 {x:1,y:2}, {z:{a:1,b:[true,false]},k:null},{generation:1,binding:'good'},
 {phase:'PREPARE',version:'1.52.334'},{time:42,code:'α'},
 {a:{nested:{z:1,a:2}}},{array:[1,'x',true,null]},
];
for(const kind of keys){
 for(const [i,body] of bodies.entries()){
  await test('sign:'+kind+':'+i,async u=>u.sign(kind,body,key,crypto));
  await test('verify-valid:'+kind+':'+i,async u=>{
    const envelope=await O.sign(kind,body,key,crypto);
    return u.verify(kind,envelope,key,crypto);
  });
 }
}
await test('sign-invalid-kind:nonexistent',async u=>u.sign('nonexistent',{phase:'COMMITTED'},key,crypto));
const envelope=await O.sign('authorization',{channel:'production',extensionId:'test'},key,crypto);
const bad=[
 ['valid',envelope,'authorization',key],
 ['other-key',envelope,'authorization',other],
 ['wrong-kind',envelope,'abort',key],
 ['missing',null,'authorization',key],
 ['forged-mac',{...envelope,mac:'0'.repeat(64)},'authorization',key],
 ['forged-schema',{...envelope,schema:'different'},'authorization',key],
 ['forged-kind',{...envelope,kind:'receipt'},'authorization',key],
 ['forged-body',{...envelope,body:{channel:'wrong'}},'authorization',key],
 ['extra-key',{...envelope,extra:'x'},'authorization',key],
 ['empty-mac',{...envelope,mac:''},'authorization',key],
 ['upper-mac',{...envelope,mac:envelope.mac.toUpperCase()},'authorization',key],
 ['empty-body',{...envelope,body:null},'authorization',key],
 ['array-body',{...envelope,body:[]},'authorization',key],
 ['no-body',{schema:envelope.schema,kind:'authorization',mac:envelope.mac},'authorization',key],
 ['unsupported-kind',envelope,'totally-invalid',key]
];
for(const [label,e,kind,k] of bad)await test('verify-negative:'+label,async u=>u.verify(kind,e,k,crypto));
function directory(options={}){
 const seen=[];
 const obj={
  kind:options.directoryKind||'directory',
  queryPermission:async ({mode})=>{seen.push(['permission',mode]);if(options.permissionThrows)throw Error('PERMISSION_THROW');return options.permission||'granted';},
  getFileHandle:async (name,flags)=>{
   seen.push(['getFileHandle',name,flags?.create]);
   if(options.fileThrows)throw Error('FILE_MISSING');
   const text=options.text||JSON.stringify(envelope);
   const content={size:options.size===undefined?Buffer.byteLength(text):options.size,text:async()=>text};
   return {kind:options.fileKind||'file',name:options.fileName||name,
      getFile:async()=>{seen.push(['getFile']);return content;},
      createWritable:async()=>{
        seen.push(['createWritable']);
        return {write:async text=>seen.push(['write',text]),close:async()=>seen.push(['close']),abort:async()=>seen.push(['abort'])};
      }
   };
  }
 };
 if(options.noPermission)delete obj.queryPermission;
 if(options.noFileGetter)delete obj.getFileHandle;
 return {dir:obj,seen};
}
const scenarios=[
 {},{permission:'denied'},{permission:'prompt'},{permissionThrows:true},
 {fileThrows:true},{fileKind:'directory'},{fileName:'wrong'},{size:0},
 {size:131073},{size:-1},{size:131072,text:'{'},{text:'{'},{text:'{}'},
 {text:'[]'},{text:'null'},{text:JSON.stringify({...envelope,mac:'0'.repeat(64)})},
 {directoryKind:'file'},{noPermission:true},{noFileGetter:true}
];
for(const [i,opt] of scenarios.entries()){
 await test('readEnvelope:'+i,async u=>{
   const {dir,seen}=directory(opt);
   const result=await u.readEnvelope(dir,'authorization',key,crypto);
   return {result,seen};
 });
}
for(const dir of [null,undefined,false,{}]){
 await test('readEnvelope-invalid-dir:'+String(dir),async u=>u.readEnvelope(dir,'authorization',key,crypto));
}
const validReceipt={generation:42,binding:'test-binding',checkpointHash:'a'.repeat(64),phase:'PREPARED',quiescent:true};
const validAuthorization={generation:42,binding:'test-binding',receiptNonce:'b'.repeat(64),channel:'production',extensionId:'test-extension'};
const receiptChanges=[
 {},{generation:41},{binding:'wrong'},{checkpointHash:'bogus'},
 {checkpointHash:'A'.repeat(64)},{phase:'WRONG'},{phase:'VERIFIED'},
 {phase:'ABORTED'},{phase:'VERIFIED',quiescent:false},{phase:'ABORTED',quiescent:false},
 {quiescent:false},{quiescent:1},
];
const authChanges=[
 {},{generation:41},{binding:'wrong'},{receiptNonce:'bogus'},
 {receiptNonce:'B'.repeat(64)},{channel:'wrong'},{extensionId:'wrong'}
];
for(const [i,change] of receiptChanges.entries()){
 await test('publishReceipt-record:'+i,async u=>{
  const {dir,seen}=directory();
  const result=await u.publishReceipt({dir,key},{...validReceipt,...change},validAuthorization,42,crypto);
  return {result,seen};
 });
}
for(const [i,change] of authChanges.entries()){
 await test('publishReceipt-authorization:'+i,async u=>{
  const {dir,seen}=directory();
  const result=await u.publishReceipt({dir,key},validReceipt,{...validAuthorization,...change},42,crypto);
  return {result,seen};
 });
}
for(const [i,opt] of [{permission:'denied'},{permissionThrows:true},{fileThrows:true},{fileKind:'directory'},{fileName:'WRONG'}].entries()){
 await test('publishReceipt-fs:'+i,async u=>{
   const {dir,seen}=directory(opt);
   const result=await u.publishReceipt({dir,key},validReceipt,validAuthorization,42,crypto);
   return {result,seen};
 });
}
await test('publishReceipt-missing-enrollment',async u=>u.publishReceipt(null,validReceipt,validAuthorization,42,crypto));
await test('publishReceipt-missing-receipt',async u=>{
 const {dir}=directory();return u.publishReceipt({dir,key},null,validAuthorization,42,crypto);
});
await test('publishReceipt-missing-authorization',async u=>{
 const {dir}=directory();return u.publishReceipt({dir,key},validReceipt,null,42,crypto);
});
console.log(JSON.stringify({allEqual:true,passed,total:passed,groups:population}));
})().catch(e=>{console.error(e.stack||String(e));process.exitCode=1;});
