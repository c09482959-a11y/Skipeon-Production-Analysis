import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import puppeteer from 'puppeteer-core';
const app=resolve('application');
const manifest=JSON.parse(readFileSync(resolve(app,'SHA256.json'),'utf8'));
assert.equal(manifest.files['popup.js'],'29246841FDC3A637AD61EF559D791AC94AA79714AEEBCEE819E72B4EDD7AEA21');
assert.equal(createHash('sha256').update(readFileSync(resolve(app,'popup.js'))).digest('hex').toUpperCase(),manifest.files['popup.js']);
assert.ok(process.env.CHROME_BIN);
let browser;
const outcome=[];
try{
 browser=await puppeteer.launch({headless:true,executablePath:process.env.CHROME_BIN,
  args:['--no-first-run','--disable-default-apps',
   '--disable-extensions-except='+app,'--load-extension='+app]});
 const version=await browser.version();
 assert.match(version,/159\.0\.8154\.107/);
 let worker=null,extensionId=null;
 for(let attempt=0;attempt<3;attempt++){
  const target=await browser.waitForTarget(t=>t.type()==='service_worker'&&
   t.url().startsWith('chrome-extension://'),{timeout:45000});
  extensionId=new URL(target.url()).hostname;
  try{worker=await target.worker();if(worker)break;}
  catch(e){if(!String(e).includes('No target with given id found')||attempt===2)throw e;}
  await new Promise(ok=>setTimeout(ok,350));
 }
 assert.ok(worker);
 const fixtures=[
  {name:'corrupt-selected-good-fallback',
   sequences:{bad:[13],good:['prompt safe']},selectedSequence:'bad',
   messages:[13],expected:['good'],text:'prompt safe'},
  {name:'all-corrupt-no-editor-preview',
   sequences:{bad:[13],notText:['x',false]},selectedSequence:'bad',
   messages:[13],expected:[],text:null}
 ];
 for(const spec of fixtures){
  await worker.evaluate(async()=>{await chrome.storage.local.clear();});
  await worker.evaluate(async(data)=>{
   await chrome.storage.local.set({
    sequences:data.sequences,selectedSequence:data.selectedSequence,
    messages:data.messages,isRunning:false,automationUserStop:false,
    automationState:{status:'STOPPED',phase:'STOPPED',queue:[]}
   });
  },spec);
  const popup=await browser.newPage();
  const errors=[];
  popup.on('pageerror',e=>errors.push(String(e)));
  const response=await popup.goto('chrome-extension://'+extensionId+'/popup.html',{waitUntil:'load'});
  assert.equal(response.status(),200);
  await popup.waitForFunction(()=>{
   const list=document.getElementById('sequence-dropdown');
   const prompt=document.getElementById('messages-list');
   return !!list&&!!prompt;
  },{timeout:15000});
  await new Promise(ok=>setTimeout(ok,550));
  const observed=await popup.evaluate(async()=>{
   const menu=document.getElementById('sequence-dropdown');
   const prompt=document.getElementById('messages-list');
   const storage=await chrome.storage.local.get(['messages','sequences','automationState']);
   return {
    names:Array.from(menu.options).filter(x=>!x.disabled).map(x=>x.value),
    displayed:prompt.textContent,
    storedBad:storage.sequences?.bad,
    runtimeId:chrome.runtime.id,
    backgroundStatus:storage.automationState?.status
   };
  });
  assert.deepEqual(observed.names,spec.expected,spec.name+' dropdown');
  assert.deepEqual(observed.storedBad,[13],spec.name+' raw bad sequence preserved');
  assert.equal(observed.runtimeId,extensionId);
  assert.equal(observed.backgroundStatus,'STOPPED');
  if(spec.text){
   assert.ok(observed.displayed.includes(spec.text),spec.name+' safe visible');
   assert.ok(!observed.displayed.includes('13:'),spec.name+' malformed number not visible');
  }else{
   assert.ok(!observed.displayed.includes('13'),spec.name+' no malformed number displayed');
  }
  assert.deepEqual(errors,[]);
  outcome.push({name:spec.name,pass:true,validVisible:!!spec.text,
   malformedStoredSequencePreserved:true,actualMV3:true,pageErrors:errors.length});
  await popup.close();
 }
 console.log('QA1630_REAL_CHROME_CORRUPTED_STORAGE '+JSON.stringify({
  sourceSHA256:manifest.files['popup.js'],Chrome:version,
  passing:outcome.length,total:outcome.length,failed:0,
  scenarios:outcome,authenticatedPhysicalSends:0,release:'BLOCKED'}));
}finally{await browser?.close();}
