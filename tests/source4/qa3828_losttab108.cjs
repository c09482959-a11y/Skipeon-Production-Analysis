'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const [filepath,mode]=process.argv.slice(2);assert(filepath&&['old','fixed'].includes(mode));
const buffer=fs.readFileSync(filepath),src=buffer.toString('utf8'),sha=crypto.createHash('sha256').update(buffer).digest('hex');
function extract(name){const i=src.indexOf('async function '+name+'('),j=src.indexOf('\n}\n',i);assert(i>=0&&j>i,name+'_EXACT_MISSING');return src.slice(i,j+3)}
const a=src.indexOf('function sameCanonicalPromptArray('),b=src.indexOf('async function commitPreparedSubmissionIntent(',a);
assert(a>=0&&b>a);
const realKeys=src.slice(src.indexOf('const AUTOMATION_STATE_KEY ='),src.indexOf('const AUTOMATION_ALARM'));
const realFingerprint=src.slice(src.indexOf('function durableStateFingerprint('),src.indexOf('// Normalize developer-visible failures'));
const realPostwrite=src.slice(src.indexOf('async function exactReadyPostwriteOwner('),src.indexOf('/** @param {SkipeonTabOwnerState & {',src.indexOf('async function exactReadyPostwriteOwner(')));
const exactComparator=src.slice(src.indexOf('function sameDurableSerializedOwners('),src.indexOf('\n}\n',src.indexOf('function sameDurableSerializedOwners('))+3);
const code=realKeys+'\n'+realFingerprint+'\n'+exactComparator+'\n'+src.slice(a,b)+'\n'+realPostwrite+'\n'+extract('commitSubmissionAcknowledgment')+'\n'+extract('recoverResponseTargetMismatch')+'\n'+extract('recoverDurableDispatchAfterTabLoss');
const mutations=['NONE','QUEUE_TAIL','QUEUE_REF','QUEUE_HEAD','SOURCE_TAIL','SOURCE_REF','REPEAT_TAIL','REPEAT_REF','REPEAT_MODE',
'CYCLE','EPOCH','TAB','TARGET','MESSAGE','LATCH','STOP','GENERATION','PHASE','ATTEMPT','SAFETY_HOLD','SAFETY_HOLD_INPLACE',
'ARCHIVED_TAIL','ARCHIVED_ITEM_INPLACE','ARCHIVED_REF','ADMISSION_COUNT','ADMISSION_SCHEMA','STOP_AFTER_FIRST_WRITE','STOP_DURING_SECOND_WRITE',
 'PHYSICAL_LOST_AFTER_FIRST_ACK','RECEIPT_ROTATED_AFTER_FIRST_ACK'];
async function trial(writer,persistence,change){
 let release,signal;const gate=new Promise(r=>signal=r),go=new Promise(r=>release=r);
 let writes=0,persists=0;
 let durableControl;
 const sessionStop={skipeonStopRecoveryFenceV1:null};
 const bound='https://chatgpt.com/',observed='https://chatgpt.com/c/owned-target';
 const data={
  status:'RUNNING',phase:writer==='MISMATCH'?'WAITING':'SUBMITTING',
  runEpoch:'epoch1',tabId:44,targetUrl:writer==='MISMATCH'?bound:observed,
  queue:['prompt','next','tail'],sourceSequence:['prompt','next','tail'],repeatSequence:['prompt','next','tail'],
  repeatContinuously:true,cyclesCompleted:2,currentMessage:'prompt',
  submissionClickLatchedAt:writer==='MISMATCH'?null:100,
  submittedUserTurnCommitted:writer==='MISMATCH',
  submittedUserTurnKey:writer==='MISMATCH'?'prior-turn':null,
  acknowledgementReviewHold:writer!=='MISMATCH',
  dispatchObservationToken:'durable-token',dispatchObservationIntentAt:190,
  sendAttempt:1,userTurnKeysBefore:['old-turn'],responseStartedAt:Date.now(),
  safetyHold:{kind:'NONE',runEpoch:'epoch1'},
  unresolvedSubmissions:[{id:'a'},{id:'b'},{id:'c'}],
  archivedFirstSendAdmissionSchema:1,archivedFirstSendCumulativeCount:2
 };
 const state=new Proxy(data,{set(o,k,v){writes++;o[k]=v;return true}});
 const proof={key:'new-proof-key',target:observed};
 let tabAvailable=true;
 const tab={id:45,url:observed,pendingUrl:null,incognito:false,status:'complete',windowId:7};
 const context=vm.createContext({
  Date,Math,Array,Object,Boolean,Number,String,Set,JSON,Promise,
  normalizeText:x=>String(x??'').trim(),normalizeChatTargetUrl:x=>x,
  normalizeSameOriginNavigationEvidence:x=>x,
  stableSameOriginNavigationTab:(t,id,u)=>!!t&&t.id===id&&t.url===u,
  readAutomationTabWithDeadline:async()=>({id:44,url:observed}),
  observeResponse:async()=>({href:observed,busy:false}),
  inspectConversation:async()=>writer==='MISMATCH'?
   ({href:observed,ok:true,userCount:1,userTurnKeys:['new-proof-key']}) :
   ({href:observed,ok:true,observerDocumentId:'document-v1',
    userTurnKeys:['new-proof-key'],userTurnStableKeys:['new-proof-key'],
    latestUserTurnKey:'new-proof-key',userExactTextVariants:['prompt'],userCount:1,busy:false}),
  findSubmissionEvidence:()=>({userTurnKey:'new-proof-key'}),
  reconcileObservedChatTarget:(next,url)=>{next.targetUrl=url;return true},
  readDurableDispatchEvidence:async()=>structuredClone(proof),
  independentlyConfirmClosedTab:async()=>true,
  withPageReadDeadline:async p=>p,
  exactRenderedUserTextMatches:()=>true,
  durableReceiptClippedView:()=>false,
  appendSendPipelineStages:()=>{},recordDevelopmentTurnEvent:()=>{},
  sleep:async()=>{},
  chrome:{tabs:{query:async()=>tabAvailable?[tab]:[]},
    storage:{local:{get:async()=>structuredClone(durableControl)},
             session:{get:async()=>structuredClone(sessionStop)}}},lockedTabId:null,
  persistState:async(next,force)=>{
    assert.equal(force,true);persists++;
    if(persistence==='SUCCESS')durableControl.automationState=structuredClone(next);
    if(writer==='LOST_TAB'&&persistence==='SUCCESS'&&
        ((change==='STOP_AFTER_FIRST_WRITE'&&persists===1)||
         (change==='STOP_DURING_SECOND_WRITE'&&persists===2)))
      sessionStop.skipeonStopRecoveryFenceV1={kind:'EMERGENCY_STOP',
        recordedAt:Date.now(),committed:true};
    if(writer==='LOST_TAB'&&persistence==='SUCCESS'&&persists===1){
      if(change==='PHYSICAL_LOST_AFTER_FIRST_ACK')tabAvailable=false;
      if(change==='RECEIPT_ROTATED_AFTER_FIRST_ACK')proof.key='successor-foreign-turn';
    }
    signal();await go;return persistence==='SUCCESS'},
  commitNextQueuedOccurrence:async()=>false
 });
 vm.runInContext('let isRunning=true;let controllerGeneration=7;\n'+code,context);
 durableControl={isRunning:true,automationUserStop:false,
   automationRunEpoch:data.runEpoch,automationState:structuredClone(data),
   skipeonStopPriorityIntentV1:null};
 const work=writer==='MISMATCH'?
  context.recoverResponseTargetMismatch(state,{href:observed,busy:false}):
  context.recoverDurableDispatchAfterTabLoss(state);
 await Promise.race([gate,new Promise((_,reject)=>setTimeout(()=>reject(new Error('NOT_AT_PERSIST '+writer)),3600))]);
 switch(change){
 case 'NONE':break;case 'QUEUE_TAIL':state.queue[2]='changed';break;
 case 'QUEUE_REF':state.queue=[...state.queue];break;
 case 'QUEUE_HEAD':state.queue[0]='new';break;
 case 'SOURCE_TAIL':state.sourceSequence[1]='changed';break;
 case 'SOURCE_REF':state.sourceSequence=[...state.sourceSequence];break;
 case 'REPEAT_TAIL':state.repeatSequence[1]='changed';break;
 case 'REPEAT_REF':state.repeatSequence=[...state.repeatSequence];break;
 case 'REPEAT_MODE':state.repeatContinuously=false;break;case 'CYCLE':state.cyclesCompleted++;break;
 case 'EPOCH':state.runEpoch='other';break;case 'TAB':state.tabId=66;break;
 case 'TARGET':state.targetUrl='https://chatgpt.com/c/changed';break;
 case 'MESSAGE':state.currentMessage='changed';break;case 'LATCH':state.submissionClickLatchedAt=200;break;
 case 'STOP':state.status='STOPPED';vm.runInContext('isRunning=false',context);break;
 case 'GENERATION':vm.runInContext('controllerGeneration++',context);break;
 case 'PHASE':state.phase='RECOVERING';break;case 'ATTEMPT':state.sendAttempt++;break;
 case 'SAFETY_HOLD':state.safetyHold={kind:'NEW'};break;
 case 'SAFETY_HOLD_INPLACE':state.safetyHold.kind='NEW';break;
 case 'ARCHIVED_TAIL':state.unresolvedSubmissions[2]={id:'changed'};break;
 case 'ARCHIVED_ITEM_INPLACE':state.unresolvedSubmissions[1].id='changed';break;
 case 'ARCHIVED_REF':state.unresolvedSubmissions=[...state.unresolvedSubmissions];break;
 case 'ADMISSION_COUNT':state.archivedFirstSendCumulativeCount++;break;
 case 'ADMISSION_SCHEMA':state.archivedFirstSendAdmissionSchema++;break;
 case 'STOP_AFTER_FIRST_WRITE':break;case 'STOP_DURING_SECOND_WRITE':break;
 case 'PHYSICAL_LOST_AFTER_FIRST_ACK':break;
 case 'RECEIPT_ROTATED_AFTER_FIRST_ACK':break;
 default:throw Error('INVALID_MUTATION');
 }
 const initial=writes;release();const result=await work,unsafe=writes>initial;
 const pass=change==='NONE'?
    (persistence==='SUCCESS'?(writer==='MISMATCH'?result==='PROMOTED':result===true)&&unsafe:
      (writer==='MISMATCH'?result===null:result===false)&&!unsafe):
    mode==='old'?true:!unsafe&&(writer==='MISMATCH'?result===null:result===false);
 return {writer,persistence,change,postAwaitWrites:unsafe,returned:result,persists,pass};
}
(async()=>{
 const rows=[];for(const writer of ['MISMATCH','LOST_TAB'])for(const persistence of ['SUCCESS','FAILURE'])
 for(const change of mutations){
   if((change.startsWith('STOP_')||change.endsWith('_AFTER_FIRST_ACK')) &&
       (writer!=='LOST_TAB'||persistence!=='SUCCESS'))continue;
   rows.push(await trial(writer,persistence,change));
 }
 const failed=rows.filter(x=>!x.pass),unsafe=rows.filter(x=>x.change!=='NONE'&&x.postAwaitWrites);
 const out={schema:'skipeon-run3828-response-target-mismatch-and-lost-tab-durable-owner-v1',
 sourceSHA256:sha,mode,total:rows.length,passed:rows.length-failed.length,failed:failed.length,
 unsafeWrites:unsafe.length,unsafeByWriter:Object.fromEntries(['MISMATCH','LOST_TAB'].map(w=>[w,unsafe.filter(x=>x.writer===w).length])),
 changedOwnerCasesDenied:rows.filter(x=>x.change!=='NONE'&&!x.postAwaitWrites).length,
 unchangedOwnerControls:rows.filter(x=>x.change==='NONE'&&x.pass).length,
 chromeActions:0,physicalSends:0,rows};
 console.log(JSON.stringify(out));if(failed.length)process.exitCode=3;
})().catch(e=>{console.error(e.stack||String(e));process.exitCode=4});
