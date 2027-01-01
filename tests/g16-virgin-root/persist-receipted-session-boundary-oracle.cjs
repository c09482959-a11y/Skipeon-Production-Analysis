'use strict';
const fs=require('node:fs'),crypto=require('node:crypto'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync(process.argv[2],'utf8');
const hash=crypto.createHash('sha256').update(source).digest('hex').toUpperCase();
const extract=(marker)=>{
 const start=source.indexOf(marker),end=source.indexOf('\n}',start);
 assert(start>=0 && end>start,marker);
 return source.slice(start,end+2);
};
const functions=[
 extract('function durableStateFingerprint('),
 extract('function sameDurableSerializedOwners('),
 extract('async function persistState(')
].join('\n');
const clone=structuredClone;
const tabReceiptKey='skipeon-tab-recreation-physical-receipt-v1';
const pending=()=>({
 runEpoch:'epoch-a',originalTabId:12,targetUrl:'https://chatgpt.com/',
 preparedAt:1001,receiptNonce:'11111111-1111-4111-8111-111111111111'
});
function setup(config={}){
 const original={
  status:'RUNNING',phase:'READY',runEpoch:'epoch-a',tabId:12,
  targetUrl:'https://chatgpt.com/',queue:['NEVER_TRANSMIT'],
  sendAttempt:0,tabRecreationPending:pending(),updatedAt:100
 };
 const candidate={...clone(original),tabId:80,tabRecreationPending:null,
  recoveryReason:'Automatically recreated the original ChatGPT target tab.'};
 const receipt={
  runEpoch:pending().runEpoch,reservationNonce:pending().receiptNonce,
  originalTabId:pending().originalTabId,targetUrl:pending().targetUrl,
  preparedAt:pending().preparedAt,createdTabId:80,windowId:1
 };
 const admission={
  schema:'SKIPEON_RECEIPTED_TAB_BINDING_V1',
  expectedOwnerFingerprint:null,
  receiptNonce:pending().receiptNonce,
  createdTabId:80,windowId:1
 };
 config.modifyCandidate?.(candidate);
 config.modifyReceipt?.(receipt);
 config.modifyAdmission?.(admission);
 const canonical={
  automationState:clone(original),automationUserStop:config.stop||false,
  automationRunEpoch:config.changeEpoch?'epoch-b':'epoch-a',
  isRunning:true,skipeonUpdateAdmissionFenceV1:null
 };
 config.modifyCanonical?.(canonical);
 let writes=0,sessionReads=0;
 const ctx={
  console,Date,
  AUTOMATION_STATE_KEY:'automationState',
  AUTOMATION_STOP_KEY:'automationUserStop',
  AUTOMATION_EPOCH_KEY:'automationRunEpoch',
  redundantMessageCacheRemoved:true,
  TRANSIENT_STATE_WRITE_INTERVAL_MS:1000,
  lastStateFingerprint:null,lastStateWrittenAt:0,lastPersistenceGate:'',
  updateFencePhase:()=> 'ACTIVE',
  serializedStorageMutation:async cb=>cb(),
  chrome:{storage:{
   local:{
    get:async()=>clone(canonical),
    set:async update=>{writes++;Object.assign(canonical,clone(update))},
    remove:async()=>{}
   },
   session:{
    get:async key=>{
     sessionReads++;
     if(key!==tabReceiptKey)throw Error('SESSION_KEY_UNEXPECTED');
     return {[key]:clone(receipt)};
    }
   }
  }}
 };
 vm.createContext(ctx);vm.runInContext(functions,ctx);
 admission.expectedOwnerFingerprint=config.wrongExpectedOwnerFingerprint?
  'forged-canonical-predecessor':ctx.durableStateFingerprint(original,true);
 return {
  candidate,canonical,ctx,counts:()=>({writes,sessionReads}),
  run:async()=>{
   const accepted=await ctx.persistState(candidate,true,false,admission);
   return {accepted,gate:ctx.lastPersistenceGate,...{writes,sessionReads},
    bound:canonical.automationState.tabId===80&&canonical.automationState.tabRecreationPending===null};
  }
 };
}
const cases=[
 {name:'matching exact session 7-field and predecessor binds',pass:true},
 {name:'session receipt nonce mismatch blocks',modifyReceipt:r=>{r.reservationNonce='22222222-2222-4222-8222-222222222222'}},
 {name:'session receipt created tab mismatch blocks',modifyReceipt:r=>{r.createdTabId=81}},
 {name:'session receipt window mismatch blocks',modifyReceipt:r=>{r.windowId=17}},
 {name:'receipt original tab identity mismatch blocks',modifyReceipt:r=>{r.originalTabId=999}},
 {name:'receipt run epoch mismatch blocks',modifyReceipt:r=>{r.runEpoch='epoch-b'}},
 {name:'receipt source target mismatch blocks',modifyReceipt:r=>{r.targetUrl='https://chatgpt.com/c/foreign'}},
 {name:'receipt prepared timestamp mismatch blocks',modifyReceipt:r=>{r.preparedAt=2000}},
 {name:'admission nonce mismatch blocks',modifyAdmission:a=>{a.receiptNonce='33333333-3333-4333-8333-333333333333'}},
 {name:'admission tab id mismatch blocks',modifyAdmission:a=>{a.createdTabId=81}},
 {name:'admission window mismatch blocks',modifyAdmission:a=>{a.windowId=18}},
 {name:'canonical queue changes before lock blocks',modifyCanonical:c=>{c.automationState.queue.push('changed owner')}},
 {name:'canonical Stop before lock blocks',stop:true},
 {name:'canonical epoch changed before lock blocks',changeEpoch:true},
 {name:'forged predecessor fingerprint blocks',wrongExpectedOwnerFingerprint:true},
 {name:'candidate altered future queue blocks',modifyCandidate:c=>{c.queue.push('unauthorized')}},
 {name:'candidate altered exact status blocks',modifyCandidate:c=>{c.status='STOPPED'}}
];
(async()=>{
 const rows=[];
 for(const c of cases){
  const s=setup(c);
  const result=await s.run();
  const expected=Boolean(c.pass);
  const passed=expected?
   result.accepted===true&&result.bound&&result.writes===1:
   result.accepted===false&&result.writes===0&&!result.bound;
  rows.push({name:c.name,passed,...result});
 }
 const out={schema:'skipeon-receipted-restart-persist-exact-seven-field-native-session-negatives-v1',
  sourceSHA256:hash,scope:'real persistState source with synthetic Chrome storage/session; no browser tab Create',
  passed:rows.filter(x=>x.passed).length,total:rows.length,rows,releaseAuthority:false};
 console.log(JSON.stringify(out,null,2));
 if(out.passed!==out.total)process.exitCode=3;
})().catch(e=>{console.error(e.stack);process.exitCode=2});