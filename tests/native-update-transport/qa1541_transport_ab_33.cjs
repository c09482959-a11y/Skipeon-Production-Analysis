'use strict';
// QA1541 original/candidate transport behavior differential; no user files,
// network, Chrome profile, native enrollments, or extension state ever touched.
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const {TextEncoder}=require('node:util');
const oldFile=process.argv[2],newFile=process.argv[3];
assert(oldFile&&newFile,'Must provide original+candidate absolute source paths');
const hash=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
// Exact Git blob, not Windows autocrlf-transformed checkout bytes, owns baseline identity.
const repoRoot=path.resolve(__dirname,'..','..');
const before=execFileSync('git',['show','HEAD:tests/native-update-transport/QA1541_BASELINE_UPDATE_TRANSPORT.js'],{cwd:repoRoot,windowsHide:true});
const checkedOut=fs.readFileSync(oldFile);
assert.equal(checkedOut.toString('utf8').replace(/\r\n/g,'\n'),before.toString('utf8'),
 'WINDOWS_BASELINE_DIFFERENT_BEYOND_CRLF');
const after=fs.readFileSync(newFile);
assert.equal(hash(before),'469385872528BA6521B4329C12114C28ABF1DEC8E1A0E874B46BF5F0DAED7AE9');
assert.equal(hash(after),'F3845B5B0D40B7BBC4825D2C8E1B0E2BA407A7062B43D9BC93374A3173FA0F8F');
const build=x=>{
 const context=vm.createContext({module:{exports:{}},console,TextEncoder,crypto:crypto.webcrypto,
  Uint8Array,Number,Array,Object,Error,JSON,parseInt,navigator:{locks:null},chrome:{runtime:{id:'test-extension'}},
 });
 vm.runInContext(x.toString('utf8'),context,{timeout:1000});
 const api=context.module.exports;
 assert.deepEqual(Object.keys(api).sort(),['FILES','canonical','enroll','enrolled','importKey','publishReceipt','readEnvelope','sign','verify'].sort());
 return api;
};
const original=build(before),candidate=build(after);
const raw='11'.repeat(32),other='22'.repeat(32),qual='a'.repeat(64),mac='b'.repeat(64);
const body={channel:'production',extensionId:'test-extension',generation:2,receiptNonce:mac,
 checkpointHash:qual,binding:'test-owner',phase:'PREPARED',quiescent:true};
function fakeDir(text,{permission='granted',error=null,fileKind='file',filename='skipeon-update-authorization.json',size=null}={}){
 return {kind:'directory',queryPermission:async()=>permission,
  getFileHandle:async()=>{if(error)throw error;return {kind:fileKind,name:filename,
    getFile:async()=>({size:size??Buffer.byteLength(text),text:async()=>text})};}};
}
const tests=[
 ['canonical deep key order',api=>api.canonical({z:[{c:1,b:2}],a:4})],
 ['canonical null and arrays',api=>api.canonical([null,'str',1,{y:2,x:1}])],
 ['importKey valid',async api=>{const k=await api.importKey(raw,crypto.webcrypto);return {type:k.type,name:k.algorithm.name,usages:k.usages}} ],
 ['importKey short reject',api=>api.importKey('11',crypto.webcrypto)],
 ['importKey uppercase reject',api=>api.importKey('AB'.repeat(32),crypto.webcrypto)],
 ['importKey nonstring reject',api=>api.importKey(null,crypto.webcrypto)],
 ['sign valid',async api=>api.sign('authorization',body,await api.importKey(raw,crypto.webcrypto),crypto.webcrypto)],
 ['sign wrong kind',async api=>api.sign('unknown',body,await api.importKey(raw,crypto.webcrypto),crypto.webcrypto)],
 ['verify correct signature',async api=>{const key=await api.importKey(raw,crypto.webcrypto);const e=await api.sign('authorization',body,key,crypto.webcrypto);return api.verify('authorization',e,key,crypto.webcrypto)}],
 ['verify wrong key',async api=>{const k=await api.importKey(raw,crypto.webcrypto),o=await api.importKey(other,crypto.webcrypto),e=await api.sign('authorization',body,k,crypto.webcrypto);return api.verify('authorization',e,o,crypto.webcrypto)}],
 ['verify tampered data',async api=>{const k=await api.importKey(raw,crypto.webcrypto),e=await api.sign('authorization',body,k,crypto.webcrypto);e.body={...body,generation:7};return api.verify('authorization',e,k,crypto.webcrypto)}],
 ['verify extra signed-envelope property',async api=>{const k=await api.importKey(raw,crypto.webcrypto),e=await api.sign('authorization',body,k,crypto.webcrypto);e.surprise='x';return api.verify('authorization',e,k,crypto.webcrypto)}],
 ['verify wrong schema',async api=>{const k=await api.importKey(raw,crypto.webcrypto),e=await api.sign('authorization',body,k,crypto.webcrypto);e.schema='untrusted';return api.verify('authorization',e,k,crypto.webcrypto)}],
 ['verify wrong signed kind',async api=>{const k=await api.importKey(raw,crypto.webcrypto),e=await api.sign('authorization',body,k,crypto.webcrypto);return api.verify('receipt',e,k,crypto.webcrypto)}],
 ['verify invalid mac',async api=>{const k=await api.importKey(raw,crypto.webcrypto),e=await api.sign('authorization',body,k,crypto.webcrypto);e.mac='bad';return api.verify('authorization',e,k,crypto.webcrypto)}],
 ['verify body array',async api=>{const k=await api.importKey(raw,crypto.webcrypto),e=await api.sign('authorization',body,k,crypto.webcrypto);e.body=[];return api.verify('authorization',e,k,crypto.webcrypto)}],
 ['verify null envelope',async api=>api.verify('authorization',null,await api.importKey(raw,crypto.webcrypto),crypto.webcrypto)],
 ['readEnvelope null directory',async api=>api.readEnvelope(null,'authorization',await api.importKey(raw,crypto.webcrypto),crypto.webcrypto)],
 ['readEnvelope wrong file-kind directory',async api=>api.readEnvelope({kind:'file'},'authorization',await api.importKey(raw,crypto.webcrypto),crypto.webcrypto)],
 ['readEnvelope denied permission',async api=>api.readEnvelope(fakeDir('{}',{permission:'denied'}),'authorization',await api.importKey(raw,crypto.webcrypto),crypto.webcrypto)],
 ['readEnvelope valid authorized',async api=>{const k=await api.importKey(raw,crypto.webcrypto),e=await api.sign('authorization',body,k,crypto.webcrypto);return api.readEnvelope(fakeDir(JSON.stringify(e)),'authorization',k,crypto.webcrypto)}],
 ['readEnvelope wrong file name',async api=>api.readEnvelope(fakeDir('{}',{filename:'evil.json'}),'authorization',await api.importKey(raw,crypto.webcrypto),crypto.webcrypto)],
 ['readEnvelope wrong file kind',async api=>api.readEnvelope(fakeDir('{}',{fileKind:'directory'}),'authorization',await api.importKey(raw,crypto.webcrypto),crypto.webcrypto)],
 ['readEnvelope malformed JSON',async api=>api.readEnvelope(fakeDir('{'),'authorization',await api.importKey(raw,crypto.webcrypto),crypto.webcrypto)],
 ['readEnvelope oversized file',async api=>api.readEnvelope(fakeDir('{}',{size:200000}),'authorization',await api.importKey(raw,crypto.webcrypto),crypto.webcrypto)],
 ['readEnvelope thrown getFile',async api=>api.readEnvelope(fakeDir('{}',{error:Error('DENIED')}),'authorization',await api.importKey(raw,crypto.webcrypto),crypto.webcrypto)],
 ['enroll null directory',api=>api.enroll(null,raw)],
 ['enroll denied permission',api=>api.enroll(fakeDir('{}',{permission:'denied'}),raw)],
 ['enroll no named lock',api=>api.enroll(fakeDir('{}'),raw)],
 ['publishReceipt no enrollment',api=>api.publishReceipt(null,body,body,Date.now(),crypto.webcrypto)],
 ['publishReceipt invalid phase',async api=>api.publishReceipt({dir:fakeDir('{}'),key:await api.importKey(raw,crypto.webcrypto)},{...body,phase:'INVALID'},body,42,crypto.webcrypto)],
 ['publishReceipt generation mismatch',async api=>api.publishReceipt({dir:fakeDir('{}'),key:await api.importKey(raw,crypto.webcrypto)},{...body,generation:99},body,42,crypto.webcrypto)],
 ['publishReceipt denied permission',async api=>api.publishReceipt({dir:fakeDir('{}',{permission:'denied'}),key:await api.importKey(raw,crypto.webcrypto)},body,body,42,crypto.webcrypto)]
];
const normalize=v=>JSON.parse(JSON.stringify(v));
const call=async(api,f)=>{
 try{const value=await f(api);return {kind:'success',value:normalize(value===undefined?null:value)};}
 catch(e){return {kind:'error',name:e?.name||'Error',message:String(e?.message||e)};}
};
(async()=>{
 const rows=[];
 for(const [name,run] of tests){
  const left=await call(original,run),right=await call(candidate,run);
  assert.deepEqual(right,left,'QA1541_DIFFERENTIAL_MISMATCH_'+name);
  rows.push({name,pass:true,resultKind:left.kind});
 }
 assert.equal(rows.length,33);
 console.log('QA1541_UPDATE_TRANSPORT_33_CASE_DIFF '+JSON.stringify({
  baselineSHA256:hash(before),candidateSHA256:hash(after),cases:rows.length,
  passed:rows.length,changedOutcomes:0,physicalSends:0,authorizationStateMutated:false,
  status:'NONRELEASE',rows
 }));
})().catch(e=>{console.error(e.stack);process.exitCode=1});
