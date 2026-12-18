'use strict';
// QA1544 independent source-exact health page A/B; all DOM, IndexedDB, file
// picks, Workers, diagnostic queues and Chrome APIs are disposable test doubles.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto');
const hash=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
const originalFile=process.argv[2],candidateFile=process.argv[3];
assert(originalFile&&candidateFile);
// Git is authoritative for baseline fixture bytes; checkout autocrlf may
// transform them in a Windows runner, but never silently change test inputs.
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const original=execFileSync('git',['show','HEAD:tests/native-health/QA1544_BASELINE_HEALTH.js'],
 {cwd:path.resolve(__dirname,'..','..'),windowsHide:true});
const checkout=fs.readFileSync(originalFile);
assert.equal(checkout.toString('utf8').replace(/\r\n/g,'\n'),
 original.toString('utf8').replace(/\r\n/g,'\n'),
 'BASELINE_CHECKOUT_DIFFERS_BEYOND_WINDOWS_LINE_ENDINGS');
const candidate=fs.readFileSync(candidateFile);
assert.equal(hash(original),'7E6CC4F24CF36C7BAEB21644370D947385E249C07E62B66AD669D402BE36D2FE');
assert.equal(hash(candidate),'5C65F5E50CE7A4C3126D4323F082AB0680D800CC8258ADB96460D13CCE33FECA');
const FILE='skipeon-production-live.json';
const DeterministicDate=class extends Date{static now(){return 1700000000000}};
const expectedReport={schema:'skipeon-production-diagnostic-v1',scope:'DURABLE_AND_WORKER_METADATA_ONLY',deliveryProvenByReport:false,collectedAt:1700000000,report:'test-owned-metadata'};
const cases=[
{name:'reject null handle',kind:'configure',handle:'null',want:'WRONG_FILENAME'},
{name:'reject wrong file kind',kind:'configure',handle:'directory',want:'WRONG_FILENAME'},
{name:'reject wrong selected file name',kind:'configure',handle:'wrong',want:'WRONG_FILENAME'},
{name:'refuse configuration with diagnostics disabled',kind:'configure',diag:false,want:'DIAGNOSTICS_OFF'},
{name:'reject file setup without WebLock',kind:'configure',lock:false,want:'BUSY'},
{name:'reject file setup permission denied',kind:'configure',permission:'denied',want:'PERMISSION_REQUIRED'},
{name:'accept named file setup with enabled diagnostic and lock',kind:'configure',want:'ENABLED'},
{name:'no write when diagnostics disabled',kind:'write',diag:false,want:'DIAGNOSTICS_OFF'},
{name:'no write when WebLock unavailable',kind:'write',lock:false,want:'BUSY'},
{name:'no write without selected file',kind:'write',want:'FILE_SETUP_REQUIRED'},
{name:'write refuses invalid file handle',kind:'write',stored:'wrong',want:'INVALID_HANDLE'},
{name:'write refuses selected file without permission',kind:'write',stored:'valid',permission:'denied',want:'PERMISSION_REQUIRED'},
{name:'write rejects invalid report schema',kind:'write',stored:'valid',report:{...expectedReport,schema:'untrusted'},want:'INVALID_REPORT'},
{name:'write rejects report scope',kind:'write',stored:'valid',report:{...expectedReport,scope:'PROMPT_DATA'},want:'INVALID_REPORT'},
{name:'write rejects false delivery evidence changed to true',kind:'write',stored:'valid',report:{...expectedReport,deliveryProvenByReport:true},want:'INVALID_REPORT'},
{name:'write rejects 4 MB oversized report',kind:'write',stored:'valid',report:{...expectedReport,bulk:'x'.repeat(4*1024*1024)},want:'REPORT_TOO_LARGE'},
{name:'write succeeds with authorized selected file',kind:'write',stored:'valid',want:'WRITTEN'},
{name:'write reports opening failure',kind:'write',stored:'valid',streamFailure:'open',want:'WRITE_FAILED'},
{name:'write reports write failure and aborts',kind:'write',stored:'valid',streamFailure:'write',want:'WRITE_FAILED'},
{name:'write reports close failure and aborts',kind:'write',stored:'valid',streamFailure:'close',want:'WRITE_FAILED'},
{name:'UI initial diagnostic read',kind:'ui',uiAction:'initial',want:'ok'},
{name:'UI file picker unavailable',kind:'ui',uiAction:'picker-missing',want:'Chrome file picker unavailable.'},
{name:'UI valid file selection enables diagnostics',kind:'ui',uiAction:'picker-success',want:'ok'},
{name:'UI invalid update key blocks enrollment',kind:'ui',uiAction:'enroll-invalid',want:'Valid installer key and directory picker required.'},
{name:'UI valid update key invokes owner-scoped directory enrollment',kind:'ui',uiAction:'enroll-success',want:'ENROLLED'},
{name:'UI update directory picker unavailable',kind:'ui',uiAction:'enroll-picker-missing',want:'Valid installer key and directory picker required.'},
{name:'UI runtime unavailable',kind:'ui',uiAction:'runtime-fail',want:'Diagnostic worker unavailable.'}
];
const norm=x=>JSON.parse(JSON.stringify(x===undefined?null:x));
const flush=async()=>{for(let i=0;i<20;i++)await Promise.resolve()};
async function evaluate(text,sc){
 const events=[],stored={},handlers={},timers=new Map();
 let diagnostics=sc.diag!==false,tid=1;
 const makeHandle=(kind='valid')=>kind==='null'?null:{
  kind:kind==='directory'?'directory':'file',
  name:kind==='wrong'?'different-name.json':FILE,
  queryPermission:async({mode})=>{events.push(['permission',mode]);return sc.permission||'granted'},
  createWritable:async({keepExistingData})=>{
   events.push(['createWritable',keepExistingData]);
   if(sc.streamFailure==='open')throw Error('Injected open');
   return {
    write:async text=>{events.push(['write',String(text).length]);if(sc.streamFailure==='write')throw Error('Injected write')},
    close:async()=>{events.push(['close']);if(sc.streamFailure==='close')throw Error('Injected close')},
    abort:async()=>events.push(['abort'])
   };
  }
 };
 const makeStore=tx=>({
   get:key=>{const req={};queueMicrotask(()=>{req.result=stored[key];req.onsuccess?.();tx.oncomplete?.()});return req},
   put:(value,key)=>{const req={};queueMicrotask(()=>{stored[key]=value;req.result=key;req.onsuccess?.();tx.oncomplete?.()});return req}
 });
 const indexedDB={open:()=>{const request={};request.result={
   createObjectStore:()=>{},close:()=>events.push(['dbclose']),
   transaction:(name,mode)=>{const tx={objectStore:()=>makeStore(tx)};events.push(['tx',name,mode]);return tx}
 };queueMicrotask(()=>{request.onupgradeneeded?.();request.onsuccess?.()});return request}};
 const locks={request:async(name,options,fn)=>{events.push(['lock',name,options.mode,options.ifAvailable??false]);return fn(sc.lock===false?null:{name})}};
 const elements=Object.fromEntries(['live-status','health','live-enable','update-enroll','update-key','update-status'].map(id=>[id,{
   textContent:'',disabled:false,value:'',addEventListener:(type,cb)=>{handlers[id+':'+type]=cb;events.push(['listener',id,type]);}
 }]));
 const document={visibilityState:'visible',getElementById:id=>elements[id]??null};
 const window={
  showSaveFilePicker:async()=>{events.push(['filepicker']);return makeHandle()},
  showDirectoryPicker:async()=>{events.push(['directorypicker']);return {kind:'directory'}}
 };
 if(sc.uiAction==='picker-missing')delete window.showSaveFilePicker;
 if(sc.uiAction==='enroll-picker-missing')delete window.showDirectoryPicker;
 const ctx=vm.createContext({
   console,Promise,Date:DeterministicDate,Number,Boolean,Object,Array,JSON,setTimeout:(fn,ms)=>{const id=tid++;timers.set(id,[fn,ms]);return id},
   clearTimeout:id=>timers.delete(id),setInterval:(fn,ms)=>{const id=tid++;timers.set(id,[fn,ms]);return id},
   indexedDB,chrome:{
    storage:{local:{get:async()=>{events.push(['diagnostic-preference']);return {skipeonDetailedDiagnostics:diagnostics}}}},
    runtime:{sendMessage:async payload=>{events.push(['runtime-send',payload.action]);if(sc.uiAction==='runtime-fail')throw Error('worker gone');return {ok:true,mirror:{status:'READY',lastSuccessfulWriteAt:0},report:{schema:'test'}}}}
   },
   navigator:{locks},document:sc.kind==='ui'?document:undefined,window,
   sessionStorage:{getItem:()=>null,setItem:()=>{}},
   SkipeonUpdateTransport:{enroll:async(handle,key)=>{events.push(['enroll',handle.kind,key.length]);return 'ENROLLED'}},
   queueMicrotask
 });
 vm.runInContext(text,ctx,{timeout:1000});
 const api=ctx.SkipeonLiveDiagnosticFile;
 assert(api&&api.FILE===FILE);
 let value;
 if(sc.kind==='configure') value=await api.configure(makeHandle(sc.handle||'valid'));
 else if(sc.kind==='write'){
   if(sc.stored)stored.file=makeHandle(sc.stored);
   value=await api.write(async()=>sc.report||expectedReport);
 }else if(sc.kind==='ui'){
   await flush();
   if(sc.uiAction==='picker-missing'||sc.uiAction==='picker-success'){
     await handlers['live-enable:click']();
   } else if(sc.uiAction?.startsWith('enroll-')){
     elements['update-key'].value=sc.uiAction==='enroll-invalid'?'invalid':'aa'.repeat(32);
     await handlers['update-enroll:click']();
   }
   await flush();
   if(sc.uiAction==='picker-success'){
     assert.ok(events.some(x=>x[0]==='filepicker'),'Picker was not opened');
     assert.ok(events.some(x=>x[0]==='tx'&&x[2]==='readwrite'),'Selected file was not persisted');
   }
   value={
     status:elements['live-status'].textContent,
     updateStatus:elements['update-status'].textContent,
     health:elements.health.textContent,
     key:elements['update-key'].value,
     disabled:elements['live-enable'].disabled
   };
 }
 if(value?.status && sc.want && sc.kind!=='ui')assert.equal(value.status,sc.want,sc.name);
 if(sc.kind==='ui'&&sc.want==='ENROLLED')assert.equal(value.updateStatus,'ENROLLED');
 if(sc.kind==='ui'&&sc.want==='ok')assert.ok(value.status.includes('READY'));
 if(sc.kind==='ui'&&sc.want!=='ok'&&sc.want!=='ENROLLED')assert.ok(value.status===sc.want||value.updateStatus===sc.want,sc.name+' '+JSON.stringify(value));
 return {value:norm(value),events:norm(events)};
}
(async()=>{
 const results=[];
 for(const sc of cases){
  const left=await evaluate(original.toString('utf8'),sc);
  const right=await evaluate(candidate.toString('utf8'),sc);
  assert.deepEqual(right,left,'QA1544_HEALTH_DIFFERENTIAL_MISMATCH_'+sc.name);
  results.push({name:sc.name,pass:true,events:left.events.length});
 }
 assert.equal(results.length,27);
 const out={schema:'QA1544-source-exact-health-page-27-case-A-B-with-browser-storage-test-doubles-v1',
  originalSHA256:hash(original),candidateSHA256:hash(candidate),
  cases:results.length,passed:results.length,differences:0,
  testOwnedChromeAndFileSystemOnly:true,physicalAuthenticatedSends:0,
  originalFrozenG16Unchanged:true,release:'BLOCKED',results};
 // Static stdout-only hosted evidence; no modification to source files.
 console.log('QA1544_HEALTH_27_CASE_AB '+JSON.stringify({cases:out.cases,passed:out.passed,differences:0,
 originalSHA256:out.originalSHA256,candidateSHA256:out.candidateSHA256,release:'BLOCKED'}));
})().catch(e=>{console.error(e.stack);process.exitCode=1});
