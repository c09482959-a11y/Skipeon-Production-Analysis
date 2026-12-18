'use strict';
// QA1539 exact-source offscreen watchdog A/B differential. All Chrome, Workers,
// clocks and storage are fresh, controlled fakes: NO signed-in user profile.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),vm=require('node:vm');
const {execFileSync}=require('node:child_process');
const oldFile=process.argv[2],newFile=process.argv[3];
assert(oldFile&&newFile);
const hash=b=>crypto.createHash('sha256').update(b).digest('hex').toUpperCase();
// The immutable source is the exact commit blob; Windows may rewrite only
// checkout line endings even for a byte-pinned test fixture.
const sourceRoot=path.resolve(__dirname,'..','..');
const a=execFileSync('git',['show','HEAD:tests/native-offscreen/QA1539_BASELINE_OFFSCREEN.js'],{cwd:sourceRoot,windowsHide:true});
const checkout=fs.readFileSync(oldFile);
assert.equal(checkout.toString('utf8').replace(/\r\n/g,'\n'),a.toString('utf8'),
  'CHECKED_OUT_BASELINE_DIFFERS_BEYOND_CRLF_FROM_AUTHORITATIVE_GIT_BLOB');
const b=fs.readFileSync(newFile);
assert.equal(hash(a),'59110AC68B7750D9BB272E52F8D830652FC7500E70E77E42EAE2CD4D872F1691');
assert.equal(hash(b),'938A8BBFE752F8865C5FF329C35CEE6B44D6E57DB1BD5A8161FBCC269514AB19');
const sourceA=a.toString('utf8'),sourceB=b.toString('utf8');
const scenarios=[
 {name:'default-off',mode:'default',initialOn:false},
 {name:'initial-true-preference',mode:'default',initialOn:true},
 {name:'initial-nonboolean-preference',mode:'default',initialOn:'true'},
 {name:'duplicate-worker-document-bootstrap',mode:'duplicate',initialOn:false},
 {name:'preexisting-offscreen-runtime-sentinel',mode:'preexisting',initialOn:true},
 {name:'diagnostic-option-enables',mode:'toggle-on',initialOn:false},
 {name:'diagnostic-option-disables',mode:'toggle-off',initialOn:true},
 {name:'diagnostic-option-replaces-timer',mode:'toggle-reset',initialOn:true},
 {name:'diagnostic-option-ignores-other-key',mode:'other-key',initialOn:false},
 {name:'diagnostic-stale-async-read',mode:'stale-read',initialOn:true,deferred:true},
 {name:'worker-heartbeat-message',mode:'worker-tick',initialOn:false},
 {name:'worker-error-stop-and-retire',mode:'worker-error',initialOn:false},
 {name:'silent-worker-recovery',mode:'silent-recovery',initialOn:false},
 {name:'stale-worker-tick-after-replacement',mode:'stale-tick',initialOn:false},
 {name:'stale-worker-error-after-replacement',mode:'stale-error',initialOn:false},
 {name:'worker-constructor-failure-recovers',mode:'constructor-failure',initialOn:false,throwFirst:true},
 {name:'throwing-worker-termination-does-not-restore',mode:'termination-failure',initialOn:false,throwTerminate:true},
 {name:'diagnostic-heartbeat-interval-tick',mode:'diagnostic-tick',initialOn:true},
 {name:'recovered-worker-current-tick',mode:'recovered-tick',initialOn:false}
];
async function evaluate(js,sc){
 const events=[],timers=new Map(),workers=[],listeners=[];
 let epoch=100000, nextTimer=1,nextWorker=0,resolveDeferred;
 const get=()=>{
   events.push(['preference-read']);
   return sc.deferred?new Promise(resolve=>{resolveDeferred=resolve;}):
     Promise.resolve({skipeonDetailedDiagnostics:sc.initialOn});
 };
 const chrome={
  runtime:{sendMessage:obj=>{events.push(['send',obj.action,obj.reason||null,obj.at||null]);return Promise.resolve({ok:true});}},
  storage:{
   local:{get},
   onChanged:{addListener:f=>{listeners.push(f);events.push(['listener-registered'])}}
  }
 };
 class MockWorker {
  constructor(file){
   const index=++nextWorker;
   events.push(['worker-construct',index,file]);
   if(sc.throwFirst&&index===1) throw Error('WORKER_CONSTRUCTOR_INJECTED');
   this.id=index;this.onmessage=null;this.onerror=null;workers.push(this);
  }
  terminate(){
   events.push(['worker-terminate',this.id]);
   if(sc.throwTerminate)throw Error('TERMINATION_INJECTED');
  }
 }
 const setInterval=(f,ms)=>{
   const id=nextTimer++;
   timers.set(id,{f,ms});
   events.push(['interval-set',id,ms]);
   return id;
 };
 const clearInterval=id=>{events.push(['interval-clear',id]);timers.delete(id)};
 const context=vm.createContext({chrome,Worker:MockWorker,
   Date:{now:()=>epoch},setInterval,clearInterval});
 const flush=async()=>{for(let i=0;i<5;i++)await Promise.resolve()};
 const change=(key,value,area='local')=>{
   events.push(['change',key,value,area]);
   for(const f of listeners)f({[key]:{newValue:value}},area);
 };
 const fire=ms=>{
   const t=[...timers.values()].find(t=>t.ms===ms);
   assert(t,'Missing interval for '+ms+' '+sc.name);
   t.f();
 };
 if(sc.mode==='preexisting')context.__CHATGPT_QUEUE_OFFSCREEN_WATCHDOG__=true;
 vm.runInContext(js,context,{filename:sc.name+'.js'});
 if(sc.mode==='stale-read'){
   change('skipeonDetailedDiagnostics',false);
   resolveDeferred({skipeonDetailedDiagnostics:sc.initialOn});
 }else if(sc.deferred)resolveDeferred({skipeonDetailedDiagnostics:sc.initialOn});
 await flush();
 switch(sc.mode){
  case 'duplicate':vm.runInContext(js,context);await flush();break;
  case 'toggle-on':change('skipeonDetailedDiagnostics',true);await flush();break;
  case 'toggle-off':change('skipeonDetailedDiagnostics',false);await flush();break;
  case 'toggle-reset':change('skipeonDetailedDiagnostics',true);await flush();break;
  case 'other-key':change('unrelated',true);await flush();break;
  case 'worker-tick':
   assert(workers[0]);workers[0].onmessage();await flush();break;
  case 'worker-error':
   assert(workers[0]);workers[0].onerror();await flush();break;
  case 'silent-recovery':case 'stale-tick':case 'stale-error':case 'recovered-tick':
   epoch+=60000;fire(30000);
   if(sc.mode==='stale-tick')workers[0].onmessage();
   if(sc.mode==='stale-error')workers[0].onerror();
   if(sc.mode==='recovered-tick')workers[1].onmessage();
   await flush();break;
  case 'constructor-failure':epoch+=60000;fire(30000);await flush();break;
  case 'termination-failure':epoch+=60000;fire(30000);await flush();break;
  case 'diagnostic-tick':fire(5000);await flush();break;
  default:break;
 }
 assert.equal(context.__CHATGPT_QUEUE_OFFSCREEN_WATCHDOG__,true,sc.name);
 return {events,activeTimerDurations:[...timers.values()].map(x=>x.ms).sort(),
   workerConstructed:nextWorker,workerInstances:workers.length,
   offscreenFlag:context.__CHATGPT_QUEUE_OFFSCREEN_WATCHDOG__};
}
(async()=>{
 const receipts=[];
 for(const s of scenarios){
  const x=await evaluate(sourceA,s),y=await evaluate(sourceB,s);
  assert.deepEqual(y,x,'QA1539_OFFSCREEN_DIFFERENTIAL_CHANGED_'+s.name);
  receipts.push({case:s.name,pass:true,events:x.events.length,
    workerCount:x.workerInstances,activeTimers:x.activeTimerDurations});
 }
 assert.equal(receipts.length,19);
 const output={schema:'QA1539-original-vs-JSDoc-owned-offscreen-watchdog-event-differential-v1',
  utc:new Date().toISOString(),baselineSHA256:hash(a),candidateSHA256:hash(b),
  total:receipts.length,passed:receipts.length,differences:0,
  exactWorkerAndDiagnosticEventSequenceEquivalence:true,
  actualUserBrowserUsed:false,authenticatedSends:0,productionModified:false,
  release:'BLOCKED',cases:receipts};
 // Host-owned test log is standard output; no filesystem mutation in GitHub checkouts.
 console.log('QA1539_OFFSCREEN_AB_19_CASES',JSON.stringify({total:output.total,passed:output.passed,
   differences:0,baselineSHA256:hash(a),candidateSHA256:hash(b),release:'BLOCKED'}));
})().catch(error=>{console.error(error.stack);process.exitCode=1});
