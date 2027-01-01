// Local update transport. No network or native messaging. Enrollment is
// explicit, from the packaged health page, with an owner-held random key.
// Strong JSON, cryptographic and envelope contracts for a read-only isolated successor.
/** @typedef {null|boolean|number|string|JsonValue[]|{[key:string]:JsonValue}} JsonValue */
/** @typedef {'authorization'|'abort'|'receipt'} EnvelopeKind */
/** @typedef {{schema:string,kind:EnvelopeKind,body:JsonValue,mac:string}} SignedEnvelope */
/** @typedef {FileSystemDirectoryHandle & {queryPermission:(options:{mode:'read'|'readwrite'})=>Promise<PermissionState>}} ReadableDirectory */
/** @typedef {{schema:1,channel:'production',extensionId:string,dir:ReadableDirectory,key:CryptoKey}} Enrollment */
/** @typedef {{generation:number,binding:string,checkpointHash:string,phase:string,quiescent:boolean}} ReceiptBody */
/** @typedef {{binding:string,generation:number,receiptNonce:string,channel:string,extensionId:string}} AuthBody */
/** @param {typeof globalThis & {SkipeonUpdateTransport?:object}} root */
(function(root){
'use strict';
const FILES=Object.freeze({authorization:'skipeon-update-authorization.json',abort:'skipeon-update-abort.json',receipt:'skipeon-update-receipt.json'});
const DB='skipeon-local-update-enrollment-v1',LOCK='skipeon-update-enrollment-v1',MAX=131072;
/** @param {ArrayBuffer} b */
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
/** @param {string} s */
const bytes=s=>Uint8Array.from((/** @type {RegExpMatchArray} */ (s.match(/../g))).map(x=>parseInt(x,16)));
/** @param {unknown} s */
const validHex=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
/** @param {JsonValue} v @returns {JsonValue} */
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
/** @param {EnvelopeKind} kind @param {JsonValue} body */
const encoded=(kind,body)=>new TextEncoder().encode(JSON.stringify(canonical({schema:'skipeon-update-envelope-v1',kind,body})));
/** @param {string} raw @param {Crypto} [cryptoApi] */
async function importKey(raw,cryptoApi=crypto){
 if(!validHex(raw))throw Error('INVALID_ENROLLMENT_KEY');
 return cryptoApi.subtle.importKey('raw',bytes(raw),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
}
/** @param {EnvelopeKind} kind @param {JsonValue} body @param {CryptoKey} key @param {Crypto} [cryptoApi] */
async function sign(kind,body,key,cryptoApi=crypto){
 if(!Object.hasOwn(FILES,kind))throw Error('INVALID_ENVELOPE_KIND');
 return {schema:'skipeon-update-envelope-v1',kind,body,mac:hex(await cryptoApi.subtle.sign('HMAC',key,encoded(kind,body)))};
}
/** @param {EnvelopeKind} kind @param {SignedEnvelope|null} envelope @param {CryptoKey} key @param {Crypto} [cryptoApi] */
async function verify(kind,envelope,key,cryptoApi=crypto){
 if(!Object.hasOwn(FILES,kind)||!envelope||envelope.schema!=='skipeon-update-envelope-v1'||envelope.kind!==kind||
    Object.keys(envelope).sort().join(',')!=='body,kind,mac,schema'||!validHex(envelope.mac)||!envelope.body||typeof envelope.body!=='object'||Array.isArray(envelope.body))return null;
 return await cryptoApi.subtle.verify('HMAC',key,bytes(envelope.mac),encoded(kind,envelope.body))?envelope.body:null;
}
/** @template T @param {IDBTransactionMode} mode @param {(store:IDBObjectStore)=>IDBRequest<T>} operation @returns {Promise<T|undefined>} */
function access(mode,operation){
 return new Promise((resolve,reject)=>{
  const open=indexedDB.open(DB,1);
  open.onupgradeneeded=()=>open.result.createObjectStore('settings');
  open.onerror=open.onblocked=()=>reject(Error('UPDATE_DB_OPEN'));
  open.onsuccess=()=>{const db=open.result;try{const tx=db.transaction('settings',mode),r=operation(tx.objectStore('settings'));
   /** @type {T|undefined} */
   let value;
   r.onsuccess=()=>{value=r.result};tx.oncomplete=()=>{db.close();resolve(value)};
   tx.onabort=tx.onerror=()=>{db.close();reject(Error('UPDATE_DB_TRANSACTION'))};
  }catch(e){db.close();reject(e)}};
 });
}
const readEnrollment=()=>access('readonly',s=>(/** @type {IDBRequest<Enrollment|undefined>} */ (s.get('enrollment'))));
/** @param {ReadableDirectory | null | undefined} h */
const dirOK=h=>h&&h.kind==='directory'&&typeof h.queryPermission==='function'&&typeof h.getFileHandle==='function';
/** @param {ReadableDirectory} dir @param {EnvelopeKind} kind @param {CryptoKey} key @param {Crypto} [cryptoApi] */
async function readEnvelope(dir,kind,key,cryptoApi=crypto){
 if(!dirOK(dir)||!Object.hasOwn(FILES,kind)||await dir.queryPermission({mode:'read'})!=='granted')return null;
 try{
  const h=await dir.getFileHandle(FILES[kind],{create:false});
  if(h.kind!=='file'||h.name!==FILES[kind])return null;
  const f=await h.getFile();if(!Number.isSafeInteger(f.size)||f.size<1||f.size>MAX)return null;
  const s=await f.text();if(new TextEncoder().encode(s).length>MAX)return null;
  return await verify(kind,JSON.parse(s),key,cryptoApi);
 }catch(_){return null}
}
/** @param {ReadableDirectory} dir @param {string} raw */
async function enroll(dir,raw){
 if(!dirOK(dir)||await dir.queryPermission({mode:'readwrite'})!=='granted')return 'PERMISSION_REQUIRED';
 if(!navigator?.locks?.request)return 'LOCK_UNAVAILABLE';
 return navigator.locks.request(LOCK,{mode:'exclusive'},async lock=>{
  if(!lock)return 'LOCK_UNAVAILABLE';
  const old=await readEnrollment();
  if(old){
   // Reconnection is allowed only to the originally enrolled directory
   // and with the same enrolled key. Never rotate authority by a new pick.
   if(!dirOK(old.dir)||typeof old.dir.isSameEntry!=='function'||!await old.dir.isSameEntry(dir))return 'ALREADY_ENROLLED';
   const challenge=await readEnvelope(dir,'authorization',old.key);
   if(!challenge||!await readEnvelope(dir,'authorization',await importKey(raw)))return 'AUTHORIZATION_REQUIRED';
   if(challenge.channel!=='production'||challenge.extensionId!==chrome.runtime.id)return 'AUTHORIZATION_REQUIRED';
   await access('readwrite',s=>s.put({...old,dir},'enrollment'));
   return 'RECONNECTED';
  }
  const key=await importKey(raw);
  // Authenticate an installer-authored enrollment challenge before storing
  // a key or directory. A generic marker is not enrollment authority.
  const a=await readEnvelope(dir,'authorization',key);
  if(!a||a.channel!=='production'||a.extensionId!==chrome.runtime.id||
    a.fromVersion!==chrome.runtime.getManifest().version||
    !Number.isSafeInteger(a.generation)||!validHex(a.qualificationSHA256)||
    a.primaryPassed!==true||a.identicalPassed!==true)return 'AUTHORIZATION_REQUIRED';
  await access('readwrite',s=>s.put({schema:1,channel:'production',extensionId:chrome.runtime.id,dir,key},'enrollment'));
  return 'ENROLLED';
 });
}
async function enrolled(){
 const e=await readEnrollment();
 return e&&e.schema===1&&e.channel==='production'&&e.extensionId===chrome.runtime.id&&dirOK(e.dir)&&e.key?e:null;
}
/** @param {Enrollment|null} e @param {ReceiptBody|null} receipt @param {AuthBody|null} authorization @param {number} [now] @param {Crypto} [cryptoApi] */
async function publishReceipt(e,receipt,authorization,now=Date.now(),cryptoApi=crypto){
 if(!e||!receipt||!authorization||receipt.binding!==authorization.binding||
    receipt.generation!==authorization.generation||!validHex(receipt.checkpointHash)||
    !['PREPARED','VERIFIED','ABORTED'].includes(receipt.phase)||
    receipt.quiescent!==(receipt.phase==='PREPARED')||!validHex(authorization.receiptNonce)||
    await e.dir.queryPermission({mode:'readwrite'})!=='granted')return false;
 const body={channel:authorization.channel,extensionId:authorization.extensionId,generation:receipt.generation,
  binding:receipt.binding,checkpointHash:receipt.checkpointHash,phase:receipt.phase,quiescent:receipt.quiescent,
  receiptNonce:authorization.receiptNonce,observedAt:now};
 const envelope=await sign('receipt',body,e.key,cryptoApi);
 const h=await e.dir.getFileHandle(FILES.receipt,{create:true});
 if(h.kind!=='file'||h.name!==FILES.receipt)return false;
 let stream;
 try{stream=await h.createWritable({keepExistingData:false});await stream.write(JSON.stringify(envelope)+'\n');await stream.close();return true}
 catch(_){try{await stream?.abort()}catch(_){}return false}
}
const api=Object.freeze({FILES,canonical,importKey,sign,verify,readEnvelope,enroll,enrolled,publishReceipt});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else (/** @type {typeof globalThis & {SkipeonUpdateTransport?:object}} */ (root)).SkipeonUpdateTransport=api;
})(globalThis);
