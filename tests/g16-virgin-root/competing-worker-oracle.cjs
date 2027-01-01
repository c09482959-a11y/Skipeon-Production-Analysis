'use strict';
const fs=require('node:fs'),crypto=require('node:crypto'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync(process.argv[2],'utf8');
const begin=source.indexOf('async function resolveTargetTab(');
const end=source.indexOf('\n}',begin);
assert(begin>=0&&end>begin,'actual source extraction');
const resolver=source.slice(begin,end+2);
const hash=crypto.createHash('sha256').update(source).digest('hex').toUpperCase();
const receiptKey='skipeon-tab-recreation-physical-receipt-v1';
const root='https://chatgpt.com/';
const uuid='11111111-1111-4111-8111-111111111111';
const clone=x=>structuredClone(x);
function lab(cfg={}){
 const initial={status:'RUNNING',phase:'READY',runEpoch:'epoch-A',tabId:12,targetUrl:root,queue:['next prompt'],sendAttempt:0};
 const canonical={state:clone(initial),stop:false,emergencyStop:null,priorityStop:null,created:null,receipt:null};
 const metrics={create:0,persist:0,sessionWrites:0,locks:0,maxParallelLocks:0,parallelLocks:0,closure:0,reads:0,workerRuns:0,trace:[]};
 let lockChain=Promise.resolve();let sequence=0;let faultApplied=false;
 const mark=(phase)=>metrics.trace.push(phase);
 function worker(label,override){
   const state=clone(override??initial);
   const ctx={
     console,URL,
     AUTOMATION_STATE_KEY:'automationState',
     AUTOMATION_STOP_KEY:'automationUserStop',
     AUTOMATION_EPOCH_KEY:'automationRunEpoch',
     lockedTabId:null,
     normalizeChatTargetUrl:v=>v,
     durableStateFingerprint:s=>JSON.stringify(s),
     sameDurableSerializedOwners:(a,b)=>a===b,
     stableChatTabRoute:()=>true,
     reconcileObservedChatTarget:()=>true,
     recoveryOwnerFence:s=>{const x=JSON.stringify(s);return ()=>x===JSON.stringify(s)},
     repairRecordedFirstSendTabBinding:async()=>false,
     findTargetChatTab:async()=>null,
     independentlyConfirmClosedTab:async id=>{metrics.closure++;await Promise.resolve();return id===12;},
     exactReadyPostwriteOwner:async (next,still)=>{
       metrics.reads++;await Promise.resolve();
       return Boolean(still()&&!canonical.stop&&canonical.priorityStop===null&&canonical.emergencyStop===null&&JSON.stringify(next)===JSON.stringify(canonical.state));
     },
     persistState:async next=>{
       metrics.persist++;
       if(canonical.stop||canonical.priorityStop!==null||canonical.emergencyStop!==null||
          next.runEpoch!==canonical.state.runEpoch||next.status!=='RUNNING')return false;
       const prior=canonical.state;
       // A separate serialized canonical writer enforces monotonic tab
       // reservation. The original owner may be READY or already pending.
       const samePendingOwner=prior.tabId===next.tabId&&prior.targetUrl===next.targetUrl&&
          (prior.tabRecreationPending==null||JSON.stringify(prior.tabRecreationPending)===JSON.stringify(next.tabRecreationPending));
       const authorizedBinding=Boolean(prior.tabRecreationPending&&canonical.receipt&&
          canonical.created&&prior.tabId===prior.tabRecreationPending.originalTabId&&
          next.tabId===canonical.created.id&&
          next.tabRecreationPending===null&&
          canonical.receipt.createdTabId===next.tabId&&
          canonical.receipt.reservationNonce===prior.tabRecreationPending.receiptNonce&&
          next.runEpoch===prior.runEpoch&&next.targetUrl===prior.targetUrl);
       const sameOwner=samePendingOwner||authorizedBinding;
       if(!sameOwner)return false;
       canonical.state=clone(next);
       mark('PERSIST:'+label+':'+metrics.persist);
       if(cfg.fault==='crashAfterReservation'&&!faultApplied&&next.tabRecreationPending){
          faultApplied=true;throw Error('SIMULATED_CRASH_AFTER_CANONICAL_RESERVATION');
       }
       if(cfg.fault==='stopAfterReservation'&&!faultApplied&&next.tabRecreationPending){
          faultApplied=true;canonical.stop=true;
       }
       if(cfg.fault==='epochAfterReservation'&&!faultApplied&&next.tabRecreationPending){
          faultApplied=true;canonical.state.runEpoch='epoch-B';
       }
       return true;
     },
     readAutomationTabWithDeadline:async id=>{
       await Promise.resolve();
       if(canonical.created&&id===canonical.created.id)return clone(canonical.created);
       throw Error('No tab with id: '+id);
     },
     chrome:{
       tabs:{
         get:async()=>{throw Error('No tab with id: 12')},
         query:async()=>[],
         create:async spec=>{
           metrics.create++;
           mark('CREATE:'+label+':'+metrics.create);
           canonical.created={id:80,windowId:1,url:spec.url,incognito:false,status:'complete'};
           if(cfg.fault==='crashAfterPhysicalCreate'&&!faultApplied){
             faultApplied=true;throw Error('UNKNOWN_CHROME_CREATE_ACK');
           }
           if(cfg.fault==='stopDuringCreate'&&!faultApplied){faultApplied=true;canonical.stop=true;}
           await Promise.resolve();
           return clone(canonical.created);
         }
       },
       storage:{
         local:{
           get:async ()=>{
             metrics.reads++;
             await Promise.resolve();
             return {automationState:clone(canonical.state),automationRunEpoch:canonical.state.runEpoch,
               automationUserStop:canonical.stop,skipeonStopPriorityIntentV1:canonical.priorityStop,isRunning:!canonical.stop};
           }
         },
         session:{
           get:async key=>{
             await Promise.resolve();
             if(key===receiptKey)return {[receiptKey]:clone(canonical.receipt)};
             if(key==='skipeonStopRecoveryFenceV1')return {skipeonStopRecoveryFenceV1:canonical.emergencyStop};
             return {};
           },
           set:async data=>{
             metrics.sessionWrites++;
             canonical.receipt=clone(data[receiptKey]);
             mark('RECEIPT:'+label);
             if(cfg.fault==='crashAfterSessionReceipt'&&!faultApplied){
               faultApplied=true;throw Error('SIMULATED_CRASH_AFTER_RECEIPT');
             }
           }
         }
       }
     },
     crypto:{randomUUID:()=>uuid},
     navigator:{locks:{request:(name,options,fn)=>{
       const serial=lockChain.then(async()=>{
         metrics.locks++;metrics.parallelLocks++;
         metrics.maxParallelLocks=Math.max(metrics.parallelLocks,metrics.maxParallelLocks);
         assert.equal(name,'skipeon-tab-recovery-v1');
         assert.equal(options.mode,'exclusive');
         try{return await fn({name,mode:'exclusive'});}
         finally{metrics.parallelLocks--;}
       });
       lockChain=serial.catch(()=>{});
       return serial;
     }}}
   };
   vm.createContext(ctx);
   vm.runInContext(resolver,ctx);
   return {state,run:async()=>{metrics.workerRuns++;return ctx.resolveTargetTab(state)}};
 }
 return {canonical,metrics,worker};
}
const cases=[
  {name:'two simultaneous workers one Create', workers:2, expectCreate:1,expectBound:true},
  {name:'four simultaneous workers one Create', workers:4, expectCreate:1,expectBound:true},
  {name:'eight simultaneous workers one Create', workers:8, expectCreate:1,expectBound:true},
  {name:'crash after durable reservation no Create on restart',workers:1,fault:'crashAfterReservation',expectCreate:0,restart:true,expectPending:true},
  {name:'unknown physical Create outcome never repeats',workers:1,fault:'crashAfterPhysicalCreate',expectCreate:1,restart:true,expectPending:true},
  {name:'crash after physical session receipt adopts exact tab on restart',workers:1,fault:'crashAfterSessionReceipt',expectCreate:1,restart:true,expectBound:true},
  {name:'Stop after reservation denies Create',workers:1,fault:'stopAfterReservation',expectCreate:0,restart:true,expectPending:true},
  {name:'Stop during physical Create prevents binding',workers:1,fault:'stopDuringCreate',expectCreate:1,restart:true,expectPending:true},
  {name:'replacement epoch after reservation denies Create',workers:1,fault:'epochAfterReservation',expectCreate:0,restart:true,expectPending:true}
];
(async()=>{
 const rows=[];
 for(const c of cases){
   const env=lab(c);
   const workers=Array.from({length:c.workers},(_,i)=>env.worker('w'+i));
   const first=await Promise.allSettled(workers.map(w=>w.run()));
   if(c.restart){
     const restart=env.worker('restarted',clone(env.canonical.state));
     await restart.run();
   }
   const creates=env.metrics.create;
   const bound=Boolean(env.canonical.state.tabId===80&&env.canonical.state.tabRecreationPending==null);
   const pending=Boolean(env.canonical.state.tabRecreationPending&&env.canonical.state.tabId===12);
   const pass=creates===c.expectCreate && env.metrics.maxParallelLocks===1&&
     (c.expectBound===undefined||bound===c.expectBound)&&
     (c.expectPending===undefined||pending===c.expectPending);
   rows.push({name:c.name,pass,creates,bound,pending,workers:c.workers,
      lockEntries:env.metrics.locks,maxParallelLocks:env.metrics.maxParallelLocks,
      persist:env.metrics.persist,sessionWrites:env.metrics.sessionWrites,
      trace:pass?undefined:env.metrics.trace,firstRejected:first.filter(x=>x.status==='rejected').length});
 }
 const out={schema:'skipeon-real-resolver-shared-canonical-cross-worker-lock-and-crash-oracle-v1',
   testedSourceSHA256:hash,
   scope:'Native resolver extracted from exact source; shared simulated canonical local/session storage, exclusive Web Lock, deterministic faults; no real browser tabs or Send',
   rows,passed:rows.filter(r=>r.pass).length,total:rows.length,releaseAuthority:false};
 console.log(JSON.stringify(out,null,2));
 if(out.passed!==out.total)process.exitCode=3;
})().catch(e=>{console.error(e.stack);process.exitCode=2});