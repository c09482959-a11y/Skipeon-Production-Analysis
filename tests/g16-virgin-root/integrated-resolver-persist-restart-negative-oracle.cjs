'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const source=fs.readFileSync(process.argv[2],'utf8');
const sha=crypto.createHash('sha256').update(source).digest('hex').toUpperCase();
const extract=(marker)=>{
 const from=source.indexOf(marker),end=source.indexOf('\n}',from);
 assert(from>=0&&end>from,marker);
 return source.slice(from,end+2);
};
const units=[
 extract('function durableStateFingerprint('),
 extract('function sameDurableSerializedOwners('),
 extract('async function persistState('),
 extract('async function resolveTargetTab(')
].join('\n');
const clone=structuredClone;
const root='https://chatgpt.com/';
const tabReceiptKey='skipeon-tab-recreation-physical-receipt-v1';
const uuid='11111111-1111-4111-8111-111111111111';
function runCase(config={}){
 const state=config.restoredState??{
  status:'RUNNING',phase:'READY',runEpoch:'integration-A',tabId:12,
  targetUrl:root,queue:['NONTRANSMITTED_TEST_STRING'],
  sendAttempt:0,updatedAt:100,...(config.initial||{})
 };
 const canon=config.sharedCanon??{automationState:clone(state),automationRunEpoch:state.runEpoch,
  automationUserStop:false,isRunning:true,skipeonStopPriorityIntentV1:null,
  skipeonUpdateAdmissionFenceV1:null};
 const session=config.sharedSession??{skipeonStopRecoveryFenceV1:null};
 let nextTab=80;
 const counts=config.sharedCounts??{localWrites:0,sessionWrites:0,physicalCreates:0,physicalReads:0,locks:0};
 const ctx={
  console,Date,URL,state,
  AUTOMATION_STATE_KEY:'automationState',
  AUTOMATION_EPOCH_KEY:'automationRunEpoch',
  AUTOMATION_STOP_KEY:'automationUserStop',
  lastStateFingerprint:null,lastStateWrittenAt:0,lastPersistenceGate:'',
  redundantMessageCacheRemoved:true,
  TRANSIENT_STATE_WRITE_INTERVAL_MS:1000,
  updateFencePhase:()=> 'ACTIVE',
  serializedStorageMutation:async callback=>callback(),
  lastStateWrittenAt:0,
  lockedTabId:null,
  normalizeChatTargetUrl:x=>x,
  stableChatTabRoute:()=>true,
  reconcileObservedChatTarget:()=>true,
  findTargetChatTab:async()=>null,
  repairRecordedFirstSendTabBinding:async()=>false,
  independentlyConfirmClosedTab:async tabId=>{
   counts.physicalReads++;
   return tabId===12 || (config.failClosure?false:false);
  },
  recoveryOwnerFence:s=>{
   const snapshot=JSON.stringify(s);
   return ()=>JSON.stringify(s)===snapshot;
  },
  exactReadyPostwriteOwner:async (next,still)=>{
   return still() && !canon.automationUserStop &&
    canon.skipeonStopPriorityIntentV1===null &&
    session.skipeonStopRecoveryFenceV1===null &&
    canon.automationRunEpoch===next.runEpoch &&
    JSON.stringify(canon.automationState)===JSON.stringify(next);
  },
  readAutomationTabWithDeadline:async id=>{
   counts.physicalReads++;
   if(id===12)throw Error('No tab with id: 12');
   if(id===nextTab && counts.physicalCreates)return {
    id:nextTab,windowId:1,url:root,incognito:false,status:'complete'
   };
   throw Error('No tab with id: '+id);
  },
  crypto:{randomUUID:()=>uuid},
  chrome:{
   tabs:{
    get:async id=>{if(id===12)throw Error('No tab with id: 12');return null},
    query:async()=>[],
    create:async opts=>{
     counts.physicalCreates++;
     if(opts.url!==root || opts.active!==false)throw Error('UNAUTHORIZED_TARGET');
     if(config.failCreate)throw Error('CHROME_CREATE_ACK_UNKNOWN');
     return {id:nextTab,windowId:1,url:root,incognito:false,status:'complete'};
    }
   },
   storage:{
    local:{
     get:async()=>{
      if(config.stopBeforeRead)canon.automationUserStop=true;
      return clone(canon);
     },
     set:async payload=>{
      counts.localWrites++;
      Object.assign(canon,clone(payload));
      if(config.stopAfterReservation && canon.automationState.tabRecreationPending)
       canon.automationUserStop=true;
     },
     remove:async()=>{}
    },
    session:{
     get:async key=>key===tabReceiptKey?{[key]:clone(session[key]??null)}:
      key==='skipeonStopRecoveryFenceV1'?{skipeonStopRecoveryFenceV1:session.skipeonStopRecoveryFenceV1}:{},
     set:async payload=>{
      counts.sessionWrites++;
      if(config.failSessionReceipt)throw Error('SESSION_RECEIPT_WRITE_FAILED');
      Object.assign(session,clone(payload));
      if(config.failSessionReceiptAfterPersist && !session.__simulatedRestartCrash) {
       session.__simulatedRestartCrash=true;
       throw Error('SIMULATED_CRASH_AFTER_COMMITTED_SESSION_RECEIPT');
      }
     }
    }
   }
  },
  navigator:{locks:{request:async(name,opts,callback)=>{
   assert.equal(name,'skipeon-tab-recovery-v1');
   assert.equal(opts.mode,'exclusive');
   counts.locks++;
   return callback({name,mode:'exclusive'});
  }}}
 };
 vm.createContext(ctx);
 vm.runInContext(units,ctx);
 return {state,counts,canon,session,run:()=>ctx.resolveTargetTab(state),gate:()=>ctx.lastPersistenceGate};
}
(async()=>{
 const cases=[
  {name:'fresh unbound worker exact first reservation and physical binding',expectCreate:1,expectBound:true,expectWrites:2},
  {name:'prior Send never creates',initial:{sendAttempt:2,lastAttemptOutcome:{kind:'UNKNOWN_INJECTION_RESULT'}},expectCreate:0,expectBound:false,expectWrites:0},
  {name:'Stop before canonical read denies reservation',stopBeforeRead:true,expectCreate:0,expectBound:false,expectWrites:0},
  {name:'Stop after reservation prevents Create',stopAfterReservation:true,expectCreate:0,expectBound:false,expectWrites:1},
  {name:'Create returns ambiguous error holds one reservation',failCreate:true,expectCreate:1,expectBound:false,expectWrites:1},
  {name:'Failed receipt commit holds one reservation',failSessionReceipt:true,expectCreate:1,expectBound:false,expectWrites:1}
 ];
 const rows=[];
 for(const scenario of cases){
  const env=runCase(scenario);
  const first=await env.run();
  const bound=Boolean(first?.id===80&&env.state.tabId===80&&env.state.tabRecreationPending==null&&env.canon.automationState.tabId===80);
  const pending=Boolean(env.canon.automationState.tabRecreationPending);
  const pass=env.counts.physicalCreates===scenario.expectCreate&&bound===scenario.expectBound&&env.counts.localWrites===scenario.expectWrites;
  const firstCreates=env.counts.physicalCreates;
  if(scenario.failCreate||scenario.failSessionReceipt){
   await env.run();
   if(env.counts.physicalCreates!==firstCreates)throw Error('UNSAFE_SECOND_CREATE');
  }
  rows.push({name:scenario.name,pass,bound,pending,gate:env.gate(),
   sourceOwnerStatus:env.state.status,canonicalOwnerStatus:env.canon.automationState.status,...env.counts});
 }
 const crashed=runCase({failSessionReceiptAfterPersist:true});
 await crashed.run();
 const priorCreates=crashed.counts.physicalCreates;
 const savedPending=Boolean(crashed.canon.automationState.tabRecreationPending);
 const savedReceipt=Boolean(crashed.session[tabReceiptKey]);
 const resumed=runCase({
  restoredState:clone(crashed.canon.automationState),
  sharedCanon:crashed.canon,
  sharedSession:crashed.session,
  sharedCounts:crashed.counts
 });
 const actualRecovery=await resumed.run();
 const resumedBound=Boolean(actualRecovery?.id===80 &&
  resumed.state.tabId===80 && resumed.canon.automationState.tabId===80 &&
  resumed.canon.automationState.tabRecreationPending===null);
 const resumedPass=savedPending && savedReceipt && priorCreates===1 &&
  resumedBound && crashed.counts.physicalCreates===priorCreates &&
  crashed.counts.localWrites===2;
 rows.push({name:'crash after physical receipt, restart new worker, adopt exact tab without second Create',
  pass:resumedPass,bound:resumedBound,
  pending:Boolean(resumed.canon.automationState.tabRecreationPending),
  gate:resumed.gate(),...crashed.counts}); const negativeRestarts=[
  {name:'manual Stop before restart blocks receipted activation',
   mutate:env=>{env.canon.automationUserStop=true;}},
  {name:'replacement epoch before restart blocks receipted activation',
   mutate:env=>{env.canon.automationRunEpoch='newer-epoch';}},
  {name:'missing physical session receipt blocks activation',
   mutate:env=>{delete env.session[tabReceiptKey];}},
  {name:'wrong session nonce blocks activation',
   mutate:env=>{env.session[tabReceiptKey].reservationNonce='22222222-2222-4222-8222-222222222222';}},
  {name:'wrong physical window receipt blocks activation',
   mutate:env=>{env.session[tabReceiptKey].windowId=12345;}}
 ];
 for(const item of negativeRestarts){
  const crashedState=runCase({failSessionReceiptAfterPersist:true});
  await crashedState.run();
  const priorCreateCount=crashedState.counts.physicalCreates;
  const priorWriteCount=crashedState.counts.localWrites;
  if(priorCreateCount!==1||priorWriteCount!==1||
     !crashedState.canon.automationState.tabRecreationPending)
   throw Error('INVALID_CRASH_SEED');
  item.mutate(crashedState);
  const restoredState=runCase({
   restoredState:clone(crashedState.canon.automationState),
   sharedCanon:crashedState.canon,sharedSession:crashedState.session,
   sharedCounts:crashedState.counts
  });
  const resolved=await restoredState.run();
  const held=resolved===null &&
   crashedState.counts.physicalCreates===priorCreateCount &&
   crashedState.counts.localWrites===priorWriteCount &&
   crashedState.canon.automationState.tabId===12 &&
   Boolean(crashedState.canon.automationState.tabRecreationPending);
  rows.push({
   name:item.name,pass:held,bound:false,
   pending:Boolean(crashedState.canon.automationState.tabRecreationPending),
   gate:restoredState.gate(),...crashedState.counts
  });
 } const result={schema:'skipeon-integrated-exact-resolver-plus-exact-persistence-restart-v1',
  sourceSHA256:sha,scope:'source exact functions; simulated storage and Chrome physical actions; no authenticated Send',passed:rows.filter(x=>x.pass).length,total:rows.length,rows,releaseAuthority:false};
 console.log(JSON.stringify(result,null,2));
 if(result.passed!==result.total)process.exitCode=3;
})().catch(e=>{console.error(e.stack);process.exitCode=2});