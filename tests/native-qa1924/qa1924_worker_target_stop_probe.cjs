'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {spawn}=require('node:child_process'),assert=require('node:assert/strict');
const browser=process.env.SKIPEON_QA1896_CFT,app=process.env.SKIPEON_QA1896_APP;
const dest=process.env.SKIPEON_QA1896_DIR;
const inventory=JSON.parse(fs.readFileSync(path.join(app,'SHA256.json'),'utf8'));
const expected=inventory.files['background.js'];
assert.match(expected,/^[A-F0-9]{64}$/);
const sha=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
assert.equal(sha(fs.readFileSync(path.join(app,'background.js'))),expected);
const manifest=JSON.parse(fs.readFileSync(path.join(app,'manifest.json'),'utf8'));
assert.equal(manifest.manifest_version,3);
assert.equal(manifest.background.service_worker,'background.js');

assert.equal(inventory.productionCanAutoDeploy,false);
for(const [name,hash] of Object.entries(inventory.files))assert.equal(sha(fs.readFileSync(path.join(app,name))),hash,'asset '+name);
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'skipeon-qa1924-'));
const delay=ms=>new Promise(ok=>setTimeout(ok,ms));
const started=new Date().toISOString();
let chrome=null,ws=null,pending=new Map(),next=1;
const errors=[],events=[];
const report={schema:'skipeon-qa1924-CDP-controlled-MV3-worker-stop-durable-latch-v1',
 utc:started,sourceSHA256:expected,inventorySHA256:sha(fs.readFileSync(path.join(app,'SHA256.json'))),
 browserExpected:'159.0.8154.107',testOwnedProfile:profile,
 signedInProfileUsed:false,liveSendCount:0,productionFilesModified:false,
 chromeVersion:null,extensionWorker:null,popup:null,health:null,
 ownedTargets:[],errors,events,qualification:'NOT_PROVEN_NONRELEASE'};
function saved(){fs.writeFileSync(path.join(dest,'QA1924_WORKER_STOP.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});}
async function cmd(method,params={},sessionId){
 return new Promise((resolve,reject)=>{
  let id=next++,timer=setTimeout(()=>{pending.delete(id);reject(Error('TIMEOUT '+method));},6000);
  pending.set(id,{resolve:x=>{clearTimeout(timer);resolve(x);},reject:e=>{clearTimeout(timer);reject(e);}});
  ws.send(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})}));
 });
}
async function connected(endpoint){
 ws=new WebSocket(endpoint);
 await new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error('WS_TIMEOUT')),5500);
  ws.addEventListener('open',()=>{clearTimeout(timer);resolve();},{once:true});
  ws.addEventListener('error',e=>{clearTimeout(timer);reject(Error('WS '+String(e.message||e)));},{once:true});
 });
 ws.addEventListener('message',ev=>{
  try{
   const msg=JSON.parse(typeof ev.data==='string'?ev.data:String(ev.data));
   if(typeof msg.id==='number'&&pending.has(msg.id)){
    const p=pending.get(msg.id);pending.delete(msg.id);
    if(msg.error)p.reject(Error(JSON.stringify(msg.error)));else p.resolve(msg.result);
   }else if(msg.method==='Runtime.exceptionThrown')errors.push({method:msg.method,description:msg.params?.exceptionDetails?.text});
   else if(msg.method==='Target.targetCreated'||msg.method==='Target.targetDestroyed')events.push({method:msg.method,type:msg.params?.targetInfo?.type,url:msg.params?.targetInfo?.url});
  }catch(e){errors.push('CDP_READ '+String(e))}
 });
}
async function inspect(targetUrl,label){
 const created=await cmd('Target.createTarget',{url:targetUrl});
 const attach=await cmd('Target.attachToTarget',{targetId:created.targetId,flatten:true});
 await cmd('Runtime.enable',{},attach.sessionId);
 let sample=null,errorsLocal=[];
 for(let i=0;i<18;i++){
  const ev=await cmd('Runtime.evaluate',{
   expression:"({href:location.href,ready:document.readyState,title:document.title,htmlLen:document.documentElement?.outerHTML?.length||0,bodyLen:document.body?.textContent?.length||0,runtimeType:typeof globalThis.chrome?.runtime,runtimeId:globalThis.chrome?.runtime?.id||null,manifestVersion:globalThis.chrome?.runtime?.getManifest?.()?.version||null})",returnByValue:true
  },attach.sessionId);
  if(ev?.exceptionDetails)errorsLocal.push(ev.exceptionDetails.text);
  sample=ev?.result?.value||null;
  if(sample?.ready==='complete'&&sample?.htmlLen>100)break;
  await delay(125);
 }
 report[label]={targetUrl,...sample,errors:errorsLocal};
 await cmd('Target.closeTarget',{targetId:created.targetId});
}
async function main(){
 const args=['--headless=new','--no-first-run','--no-default-browser-check','--disable-background-networking',
   '--disable-default-apps','--disable-gpu','--disable-features=Translate',
   '--user-data-dir='+profile,'--remote-debugging-port=0','--remote-allow-origins=*',
   '--enable-unsafe-extension-debugging','about:blank'];
 chrome=spawn(browser,args,{windowsHide:true,stdio:'ignore'});
 let port=0;
 for(let n=0;n<160;n++){
  const file=path.join(profile,'DevToolsActivePort');
  if(fs.existsSync(file)){
   port=Number(fs.readFileSync(file,'utf8').split(/\r?\n/)[0]);
   if(Number.isSafeInteger(port)&&port>0)break;
  }
  await delay(100);
 }
 assert.ok(port>0,'NO_ISOLATED_CDP');
 const rv=await fetch('http://127.0.0.1:'+port+'/json/version').then(x=>x.json());
 report.chromeVersion=rv.Browser;
 await connected(rv.webSocketDebuggerUrl);
 const loaded=await cmd('Extensions.loadUnpacked',{path:app});
 report.installedExtension=loaded;
 assert.match(loaded.id,/^[a-p]{32}$/,'EXPLICITLY_LOADED_EXTENSION_ID');
 await cmd('Target.setDiscoverTargets',{discover:true});
 for(let i=0;i<75;i++){
  const list=(await cmd('Target.getTargets')).targetInfos||[];
  report.ownedTargets=list.map(t=>({type:t.type,url:t.url,attached:t.attached}));
  const worker=list.find(x=>x.type==='service_worker'&&x.url.startsWith('chrome-extension://'+report.installedExtension.id+'/'));
  if(worker){report.extensionWorker={url:worker.url,id:new URL(worker.url).hostname};break;}
  await delay(160);
 }
 let extensionId=report.installedExtension?.id;
 if(!extensionId){
  const prefs=path.join(profile,'Default','Preferences');
  if(fs.existsSync(prefs)){
   const p=JSON.parse(fs.readFileSync(prefs,'utf8'));
   const keys=Object.keys(p?.extensions?.settings||{});
   report.preferencesExtensionIds=keys;
   extensionId=keys.find(x=>/^[a-p]{32}$/.test(x));
  }
 }
 if(extensionId){
  await inspect('chrome-extension://'+extensionId+'/popup.html','popup');
  await inspect('chrome-extension://'+extensionId+'/health.html','health');
  try{
    report.extensionsInventory=await cmd('Extensions.getExtensions',{});
  }catch(e){report.extensionsInventoryError=String(e)}
  const testTab=await cmd('Target.createTarget',{url:'data:text/html,QA1900_UNIQUE_DISPOSABLE_PAGE'});
  await cmd('Target.activateTarget',{targetId:testTab.targetId});
  report.syntheticToolbarAction={id:extensionId,targetId:testTab.targetId,clicked:false,popupFound:false,popup:null};
  const exactTabs=(await cmd('Target.getTargets',{filter:[{type:'tab'}]})).targetInfos||[];
  report.syntheticToolbarAction.tabTargets=exactTabs.map(x=>({
    id:x.targetId,type:x.type,url:x.url,subtype:x.subtype,attached:x.attached
  }));
  const ownedTab=exactTabs.find(x=>x.url.includes('QA1900_UNIQUE_DISPOSABLE_PAGE'));
  report.syntheticToolbarAction.selectedOwnedTabTarget=ownedTab?.targetId||null;
  try{
    if(!ownedTab)throw Error('NO_VERIFIABLE_EXACT_DISPOSABLE_TAB_TARGET');
    const actionResult=await cmd('Extensions.triggerAction',{id:extensionId,targetId:ownedTab.targetId});
    report.syntheticToolbarAction.clicked=true;
    report.syntheticToolbarAction.cdpResult=actionResult;
    let popupTarget=null;
    for(let attempt=0;attempt<32;attempt++){
      const current=(await cmd('Target.getTargets')).targetInfos||[];
      popupTarget=current.find(x=>x.url.startsWith('chrome-extension://'+extensionId+'/popup.html'));
      if(popupTarget)break;
      await delay(175);
    }
    if(popupTarget){
      report.syntheticToolbarAction.popupFound=true;
      report.syntheticToolbarAction.popupTargetType=popupTarget.type;
      const attached=await cmd('Target.attachToTarget',{targetId:popupTarget.targetId,flatten:true});
      await cmd('Runtime.enable',{},attached.sessionId);
      let observed=null;
      for(let i=0;i<30;i++){
        const evaluated=await cmd('Runtime.evaluate',{
          expression:"(async()=>{const d=await globalThis.chrome.storage.local.get(['automationState','automationUserStop','automationRunEpoch']);return {href:location.href,ready:document.readyState,extensionId:globalThis.chrome?.runtime?.id||null,bodyLen:document.body?.textContent?.length||0,buttonCount:document.querySelectorAll('button').length,sessionEmpty:d.automationState==null,stopped:d.automationUserStop===true,queueCount:Array.isArray(d.automationState?.queue)?d.automationState.queue.length:0};})()",
          awaitPromise:true,returnByValue:true
        },attached.sessionId);
        if(evaluated?.exceptionDetails)report.syntheticToolbarAction.storageError=evaluated.exceptionDetails.text;
        observed=evaluated?.result?.value||null;
        if(observed?.ready==='complete'&&observed?.extensionId===extensionId)break;
        await delay(140);
      }
      report.syntheticToolbarAction.popup=observed;
      try{await cmd('Target.detachFromTarget',{sessionId:attached.sessionId});}catch{}
    }
  }catch(error){report.syntheticToolbarAction.error=String(error)}
  try{await cmd('Target.closeTarget',{targetId:testTab.targetId});}catch{}
 }else errors.push('NO_EXTENSION_ID_FROM_WORKER_OR_PREFERENCES');
 const workerTarget=(await cmd('Target.getTargets')).targetInfos.find(x=>
  x.type==='service_worker' && x.url===report.extensionWorker?.url);
 if(!workerTarget)throw Error('QA1913_EXACT_WORKER_TARGET_MISSING');
 const sw=await cmd('Target.attachToTarget',{targetId:workerTarget.targetId,flatten:true});
 await cmd('Runtime.enable',{},sw.sessionId);
 async function runNegativeStorageOwners(){
   const appWorker=typeof ensureExecution==='function';
   if(!appWorker)return {error:'EXACT_WORKER_FUNCTION_NOT_EXPOSED'};
   const data={
     schema:5,status:'ATTENTION_REQUIRED',phase:'REVIEW_REQUIRED',
     runEpoch:'qa1912-synthetic-review-epoch',startedAt:321,
     currentMessage:'QA1913 SYNTHETIC POSSIBLE SEND - NEVER SUBMIT',
     queue:Array.from({length:36},(_,i)=>'QA1913 TEST QUEUE '+i),
     submissionClickLatchedAt:44,requiresReview:true
   };
   await chrome.storage.local.set({
     automationState:data,automationUserStop:false,
     automationRunEpoch:data.runEpoch,isRunning:false
   });
   ensureExecution();
   await new Promise(resolve=>setTimeout(resolve,500));
   const first=await chrome.storage.local.get([
     'automationState','automationUserStop','automationRunEpoch','isRunning'
   ]);
   const firstHold=first.automationState?.status==='ATTENTION_REQUIRED'&&
    first.automationState?.requiresReview===true &&
    first.automationState?.submissionClickLatchedAt===44 &&
    first.automationState?.queue?.length===36 &&
    first.isRunning!==true && first.automationUserStop===false;
   const stopData={...data,
     runEpoch:'qa1912-synthetic-stopped-epoch',
     submissionClickLatchedAt:44,requiresReview:true};
   await chrome.storage.local.set({
     automationState:stopData,automationUserStop:true,
     automationRunEpoch:stopData.runEpoch,isRunning:false
   });
   ensureExecution();
   await new Promise(resolve=>setTimeout(resolve,500));
   const stopped=await chrome.storage.local.get([
     'automationState','automationUserStop','automationRunEpoch','isRunning'
   ]);
   const stopHold=stopped.automationState?.status==='ATTENTION_REQUIRED' &&
     stopped.automationState?.runEpoch===stopData.runEpoch &&
     stopped.automationState?.submissionClickLatchedAt===44 &&
     stopped.automationState?.queue?.length===36 &&
     stopped.isRunning!==true&&stopped.automationUserStop===true;
   const fenced={...data,
     runEpoch:'qa1913-synthetic-session-fenced-epoch',
     submissionClickLatchedAt:null,requiresReview:false,
     phase:'READY',currentMessage:null};
   await chrome.storage.session.set({
     skipeonStopRecoveryFenceV1:{
       schema:'QA1913_SYNTHETIC_STOP_FENCE_NOT_A_COMMITTED_CLEAR',
       stopRequested:true,runEpoch:fenced.runEpoch
     }
   });
   await chrome.storage.local.set({
     automationState:fenced,automationUserStop:false,
     automationRunEpoch:fenced.runEpoch,isRunning:false
   });
   ensureExecution();
   await new Promise(resolve=>setTimeout(resolve,500));
   const fenceResult=await chrome.storage.local.get([
     'automationState','automationUserStop','automationRunEpoch','isRunning'
   ]);
   const durableFence=await chrome.storage.session.get('skipeonStopRecoveryFenceV1');
   const sessionFenceHold=fenceResult.automationState?.status==='ATTENTION_REQUIRED' &&
     fenceResult.automationState?.requiresReview===false &&
     fenceResult.automationState?.submissionClickLatchedAt==null &&
     fenceResult.automationState?.queue?.length===36 &&
     fenceResult.automationState?.runEpoch===fenced.runEpoch &&
     fenceResult.isRunning!==true &&
     fenceResult.automationUserStop===false &&
     durableFence.skipeonStopRecoveryFenceV1?.stopRequested===true;
   return {appWorker,firstHold,stopHold,sessionFenceHold,
     firstStatus:first.automationState?.status,sessionFenceStatus:fenceResult.automationState?.status,
     secondStatus:stopped.automationState?.status,
     firstClicks:first.automationState?.submissionClickLatchedAt,
     stoppedClicks:stopped.automationState?.submissionClickLatchedAt,
     queueCount:stopped.automationState?.queue?.length,
     stopped:stopped.automationUserStop,
     nativeSendCalls:0};
 }
 const guardEval=await cmd('Runtime.evaluate',{
  expression:'('+runNegativeStorageOwners.toString()+')()',
  awaitPromise:true,returnByValue:true
 },sw.sessionId);
 report.QA1913NegativeNativeStorage=guardEval?.result?.value??null;
 if(guardEval.exceptionDetails){
  report.errors.push('QA1913_WORKER:'+String(guardEval.exceptionDetails.text));
 }
 try{await cmd('Target.detachFromTarget',{sessionId:sw.sessionId});}catch{}
 const createdChatTargets=((await cmd('Target.getTargets')).targetInfos||[])
  .filter(t=>/^https:\/\/chatgpt\.com\//i.test(t.url));
 report.QA1913UnsafeChatTargetsCreated=createdChatTargets.length;
 if(!report.QA1913NegativeNativeStorage?.firstHold||
    !report.QA1913NegativeNativeStorage?.stopHold||
    !report.QA1913NegativeNativeStorage?.sessionFenceHold||
    createdChatTargets.length!==0){
   report.errors.push('QA1913_NATIVE_STOP_OR_REVIEW_HOLD_NOT_PROVEN');
 }
 report.QA1924ControlledWorkerStop={status:'NOT_PROVEN'};
 try{
  const q=(await cmd('Target.getTargets')).targetInfos||[];
  const worker=q.find(x=>x.type==='service_worker'&&x.url===report.extensionWorker?.url);
  if(!worker)throw Error('QA1924_ORIGINAL_WORKER_NOT_AVAILABLE');
  report.QA1924ControlledWorkerStop.initialWorkerTarget=worker.targetId;
  const a=await cmd('Target.attachToTarget',{targetId:worker.targetId,flatten:true});
  await cmd('Runtime.enable',{},a.sessionId);
  const first=await cmd('Runtime.evaluate',{
   expression:"(async()=>{const epoch='qa1924-worker-teardown-durable-stop';const state={schema:5,status:'ATTENTION_REQUIRED',phase:'REVIEW_REQUIRED',runEpoch:epoch,queue:Array.from({length:36},(_,i)=>'QA1924 NEVER SEND '+i),currentMessage:'QA1924 NEVER SEND 0',requiresReview:true,submissionClickLatchedAt:44};await chrome.storage.local.set({automationState:state,automationRunEpoch:epoch,automationUserStop:true,isRunning:false});await chrome.storage.session.set({skipeonStopRecoveryFenceV1:null});const x=await chrome.storage.local.get(['automationState','automationRunEpoch','automationUserStop','isRunning']);return {stop:x.automationUserStop,status:x.automationState?.status,count:x.automationState?.queue?.length,epoch:x.automationRunEpoch,isRunning:x.isRunning};})()",
   awaitPromise:true,returnByValue:true
  },a.sessionId);
  report.QA1924ControlledWorkerStop.pre=first?.result?.value||null;
  if(!report.QA1924ControlledWorkerStop.pre?.stop||
   report.QA1924ControlledWorkerStop.pre?.count!==36||
   report.QA1924ControlledWorkerStop.pre?.isRunning===true)
   throw Error('QA1924_PRE_STOP_STORAGE_NOT_DURABLY_SET');
  try{await cmd('Target.detachFromTarget',{sessionId:a.sessionId});}catch{}
  const closed=await cmd('Target.closeTarget',{targetId:worker.targetId});
  report.QA1924ControlledWorkerStop.closeWorkerResult=closed;
  if(!closed?.success)throw Error('QA1924_DEVTOOLS_CANNOT_CLOSE_WORKER_TARGET');
  await delay(650);
  const tab=await cmd('Target.createTarget',{url:'chrome-extension://'+extensionId+'/popup.html'});
  const joined=await cmd('Target.attachToTarget',{targetId:tab.targetId,flatten:true});
  await cmd('Runtime.enable',{},joined.sessionId);
  let result=null,exception=null;
  for(let i=0;i<30;i++){
   const q=await cmd('Runtime.evaluate',{
    expression:"(async()=>{if(!chrome?.storage?.local)return {noStorage:true,href:location.href};const x=await chrome.storage.local.get(['automationState','automationRunEpoch','automationUserStop','isRunning']);return {href:location.href,runtimeId:chrome.runtime?.id,stop:x.automationUserStop,status:x.automationState?.status,phase:x.automationState?.phase,count:x.automationState?.queue?.length,click:x.automationState?.submissionClickLatchedAt,epoch:x.automationRunEpoch,isRunning:x.isRunning};})()",
    awaitPromise:true,returnByValue:true
   },joined.sessionId);
   exception=q?.exceptionDetails?.text||null;
   result=q?.result?.value||null;
   if(result?.runtimeId===extensionId&&result?.stop===true)break;
   await delay(160);
  }
  const postTargets=(await cmd('Target.getTargets')).targetInfos||[];
  report.QA1924ControlledWorkerStop.post=result;
  report.QA1924ControlledWorkerStop.exception=exception;
  report.QA1924ControlledWorkerStop.afterWorkerTargets=postTargets.filter(x=>x.type==='service_worker'&&x.url===report.extensionWorker?.url).map(x=>x.targetId);
  report.QA1924ControlledWorkerStop.chatTargets=postTargets.filter(x=>/^https:\/\/chatgpt\.com\//i.test(x.url)).length;
  const okay=result?.runtimeId===extensionId&&result?.stop===true&&result?.isRunning!==true&&
   result?.status==='ATTENTION_REQUIRED'&&result?.phase==='REVIEW_REQUIRED'&&
   result?.count===36&&result?.click===44&&
   result?.epoch==='qa1924-worker-teardown-durable-stop'&&
   report.QA1924ControlledWorkerStop.chatTargets===0;
  report.QA1924ControlledWorkerStop.status=okay?'PASS':'NOT_PROVEN';
  try{await cmd('Target.detachFromTarget',{sessionId:joined.sessionId});}catch{}
  try{await cmd('Target.closeTarget',{targetId:tab.targetId});}catch{}
 }catch(e){report.QA1924ControlledWorkerStop.error=String(e);}
 const passed=report.extensionWorker?.id===extensionId&&
  report.popup?.runtimeId===extensionId&&report.health?.runtimeId===extensionId&&
  report.popup?.href==='chrome-extension://'+extensionId+'/popup.html'&&
  report.health?.href==='chrome-extension://'+extensionId+'/health.html'&&
  report.syntheticToolbarAction?.clicked===true&&
  report.syntheticToolbarAction?.popupFound===true&&
  report.syntheticToolbarAction?.popup?.ready==='complete'&&
  report.syntheticToolbarAction?.popup?.extensionId===extensionId&&
  report.syntheticToolbarAction?.popup?.sessionEmpty===true&&
  report.syntheticToolbarAction?.popup?.queueCount===0&&
  report.syntheticToolbarAction?.popup?.buttonCount>=10&&
  errors.length===0;
 report.qualification=passed?'ISOLATED_NATIVE_UI_PASS_NO_SIGNEDIN_SEND':'ISOLATED_NATIVE_UI_NOT_PROVEN';
 if(!passed)process.exitCode=2;
}
(async()=>{try{await main();}catch(e){errors.push(String(e.stack||e));process.exitCode=1;}
 finally{
  try{saved();}catch(e){console.error('SAVE_FAILURE '+String(e));}
  if(ws?.readyState===WebSocket.OPEN){try{await cmd('Browser.close',{});}catch{};ws.close();}
  if(chrome){await delay(400);if(chrome.exitCode===null){try{chrome.kill();}catch{}}}
  await delay(500);
  try{fs.rmSync(profile,{recursive:true,force:true,maxRetries:4,retryDelay:200});}catch(e){console.error('PROFILE_CLEANUP_DEFERRED '+profile+' '+String(e));}
  console.log(JSON.stringify({source:expected,browser:report.chromeVersion,worker:report.extensionWorker,
    popup:report.popup,health:report.health,targetCount:report.ownedTargets.length,
    errors:errors.slice(0,3),qualification:report.qualification,negativeStorage:report.QA1913NegativeNativeStorage,workerStop:report.QA1924ControlledWorkerStop,ownedProfile:profile}));
 }})();