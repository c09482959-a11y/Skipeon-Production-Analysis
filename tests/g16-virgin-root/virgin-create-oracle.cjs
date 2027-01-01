'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const src=fs.readFileSync(process.argv[2],'utf8');
const begin=src.indexOf('async function resolveTargetTab('),end=src.indexOf('\n}',begin);
assert(begin>=0 && end>begin);
const unit=src.slice(begin,end+2);
const uuid='11111111-1111-4111-8111-111111111111';
const receiptKey='skipeon-tab-recreation-physical-receipt-v1';
const root='https://chatgpt.com/';
function scenario(config={}){
 const state={status:'RUNNING',phase:'READY',runEpoch:'fresh',tabId:12,targetUrl:root,queue:['pending'],sendAttempt:0,...(config.extra||{})};
 const initial=JSON.stringify(state);
 const canon={owner:structuredClone(state),stop:false,stopFence:null,sessionReceipt:null,created:null};
 const counts={writes:0,create:0,sessionWrites:0,closure:0,postwrite:0};
 let trace=[];
 const ctx={
   console,URL,
   state,
   AUTOMATION_STATE_KEY:'automationState',
   AUTOMATION_STOP_KEY:'automationUserStop',
   AUTOMATION_EPOCH_KEY:'automationRunEpoch',
   lockedTabId:null,
   normalizeChatTargetUrl:v=>v,
   durableStateFingerprint:s=>JSON.stringify(s),
   sameDurableSerializedOwners:(a,b)=>a===b,
   stableChatTabRoute:()=>true,
   reconcileObservedChatTarget:()=>true,
   recoveryOwnerFence:s=>{const snap=JSON.stringify(s);return ()=>JSON.stringify(s)===snap},
   repairRecordedFirstSendTabBinding:async()=>false,
   independentlyConfirmClosedTab:async id=>{counts.closure++;return id===12 && !config.closedFail},
   persistState:async next=>{
      counts.writes++;trace.push('persist:'+counts.writes);
      if(config.failPersist || config.stopBeforeWrite){canon.stop=Boolean(config.stopBeforeWrite);return false;}
      canon.owner=structuredClone(next);
      if(config.stopAfterReservation && next.tabRecreationPending)canon.stop=true;
      return true;
   },
   exactReadyPostwriteOwner:async (next,stillOwned)=>{
      counts.postwrite++;trace.push('postwrite:'+counts.postwrite);
      return Boolean(stillOwned() && !canon.stop && canon.stopFence===null && JSON.stringify(canon.owner)===JSON.stringify(next));
   },
   findTargetChatTab:async()=>null,
   readAutomationTabWithDeadline:async id=>{
      if(id===12)throw Error('No tab with id: 12');
      if(id===80 && canon.created)return {...canon.created};
      throw Error('No tab with id: '+id);
   },
   chrome:{
     tabs:{
       get:async()=>{throw Error('No tab with id: 12')},
       query:async()=>[],
       create:async spec=>{
          counts.create++;trace.push('create:'+JSON.stringify(spec));
          if(config.throwCreate)throw Error('UNKNOWN_CHROME_CREATE_OUTCOME');
          canon.created=config.invalidCreated?{id:80,url:spec.url}:{id:80,windowId:1,url:spec.url,incognito:false,status:'complete'};
          if(config.stopAfterCreate)canon.stop=true;
          return {...canon.created};
       }
     },
     storage:{
       local:{get:async ()=>({
         automationState:structuredClone(canon.owner),
         automationRunEpoch:canon.owner.runEpoch,
         automationUserStop:canon.stop,
         skipeonStopPriorityIntentV1:null,
         isRunning:true
       })},
       session:{
         get:async key=>key===receiptKey?{[receiptKey]:canon.sessionReceipt}:
              key==='skipeonStopRecoveryFenceV1'?{skipeonStopRecoveryFenceV1:canon.stopFence}:{},
         set:async record=>{
           counts.sessionWrites++;trace.push('session:set');
           if(config.failSessionSet)throw Error('SESSION_WRITE_FAILED');
           canon.sessionReceipt=record[receiptKey];
         }
       }
     }
   },
   crypto:{randomUUID:()=>uuid},
   navigator:{locks:{request:async(name,opts,callback)=>callback({name,mode:'exclusive'})}}
 };
 vm.createContext(ctx);
 vm.runInContext(unit,ctx);
 return {state,initial,canon,counts,trace,run:()=>ctx.resolveTargetTab(state)};
}
const tests=[
 ['virgin root creates once and binds',{},{bound:true}],
 ['repeatable saved attempt blocked',{extra:{sendAttempt:2}},{created:0,writes:0}],
 ['submitted intent blocked',{extra:{lastAttemptOutcome:{kind:'SUBMISSION_INTENT_PENDING'}}},{created:0,writes:0}],
 ['click latch blocked',{extra:{submissionClickLatchedAt:100}},{created:0,writes:0}],
 ['unresolved receipt blocked',{extra:{unresolvedSubmissions:[{possibleSubmission:true}]}},{created:0,writes:0}],
 ['accepted user turn blocked',{extra:{submittedUserTurnCommitted:true}},{created:0,writes:0}],
 ['archived provisional blocked',{extra:{archivalProvisionalIntent:{schema:'ARCHIVE_SOURCE_PROVISIONAL_V1'}}},{created:0,writes:0}],
 ['preSend stage blocked',{extra:{preSendStage:{kind:'INTENT_COMMITTED'}}},{created:0,writes:0}],
 ['wrong existing conversation blocked',{extra:{targetUrl:'https://chatgpt.com/c/existing'}},{created:0,writes:0}],
 ['no replacement without physical absence',{closedFail:true},{created:0,writes:0}],
 ['refused reservation write blocks create',{failPersist:true},{created:0}],
 ['Stop after reservation blocks create',{stopAfterReservation:true},{created:0}],
 ['Stop after Create holds receipt',{stopAfterCreate:true},{created:1,held:true}],
 ['Create exception is nonreplayable',{throwCreate:true},{created:1,held:true}],
 ['session set failure is nonreplayable',{failSessionSet:true},{created:1,held:true}],
 ['unknown created tab is nonreplayable',{invalidCreated:true},{created:1,held:true}],
 ['stale prior session receipt blocked',{staleReceipt:true},{created:0,writes:0}],
 ['phase SUBMITTING cannot recreate',{extra:{phase:'SUBMITTING'}},{created:0,writes:0}],
 ['existing saved tab reservation never creates twice',{extra:{tabRecreationPending:{runEpoch:'fresh',originalTabId:12,receiptNonce:'11111111-1111-4111-8111-111111111111',targetUrl:root,preparedAt:100}}},{created:0,writes:0}],
 ['empty own diagnostic lists are permitted',{extra:{unresolvedSubmissions:[],recentOccurrenceReceipts:[],sendPipelineHistory:[],archivedObservationReceipts:[],productionRetiredDiagnostics:[]}},{bound:true}],
 ['historical accepted occurrence is blocked',{extra:{recentOccurrenceReceipts:[{kind:'ACKNOWLEDGED'}]}},{created:0,writes:0}],
 ['historical Send pipeline is blocked',{extra:{sendPipelineHistory:[{kind:'INTENT_COMMITTED'}]}},{created:0,writes:0}],
 ['historical Send count is blocked',{extra:{archivedFirstSendCumulativeCount:1}},{created:0,writes:0}],
 ['archived observation list is blocked',{extra:{archivedObservationReceipts:[{kind:'ACK'}]}},{created:0,writes:0}],
 ['historical resolved diagnostics are blocked',{extra:{productionRetiredDiagnostics:[{kind:'RETIRED_TAB_DIAGNOSTICS'}]}},{created:0,writes:0}],
 ['injection outcome is blocked',{extra:{lastAttemptOutcome:{kind:'UNKNOWN_INJECTION_RESULT'}}},{created:0,writes:0}],
 ['incomplete queue slot is blocked',{extra:{queue:[,'pending']}},{created:0,writes:0}], ['no queued occurrence',{extra:{queue:[]}},{created:0,writes:0}],
 ['safety hold blocked',{extra:{safetyHold:{kind:'UNCERTAIN_SEND'}}},{created:0,writes:0}],
 ['response busy blocked',{extra:{responseBusySeen:true}},{created:0,writes:0}],
 ['nonzero dispatch intent blocked',{extra:{dispatchObservationIntentAt:200}},{created:0,writes:0}]
];
(async()=>{
 const rows=[];
 for(const [name,config,expect] of tests){
   const env=scenario(config);
   if(config.staleReceipt)env.canon.sessionReceipt={old:true};
   const result=await env.run();
   const bound=result&&result.id===80&&env.state.tabId===80&&env.counts.create===1&&env.counts.sessionWrites===1&&env.counts.writes===2&&env.state.tabRecreationPending===null;
   let passed=expect.bound?bound:
     env.counts.create===expect.created && (expect.writes===undefined||env.counts.writes===expect.writes) &&
     (!expect.held||(env.state.tabRecreationPending?.receiptNonce===uuid &&
       env.state.tabId===12 && env.canon.owner.tabRecreationPending?.receiptNonce===uuid));
   if(expect.held){
     await env.run();
     passed=passed && env.counts.create===1;
   }
   rows.push({name,passed,bound:!!bound,creates:env.counts.create,writes:env.counts.writes,sessionWrites:env.counts.sessionWrites,
      pending:Boolean(env.state.tabRecreationPending), trace:passed?undefined:env.trace});
 }
 const outcome={schema:'skipeon-g16-first-reservation-synthetic-controlled-browser-negative-oracle',sourceSHA256:crypto.createHash('sha256').update(src).digest('hex').toUpperCase(),scope:'actual resolver function; simulated Chrome/storage/Web Locks, not authenticated Live or an actual Chrome extension',rows,passed:rows.filter(x=>x.passed).length,total:rows.length,releaseAuthority:false};
 console.log(JSON.stringify(outcome,null,2));
 if(outcome.passed!==outcome.total)process.exitCode=2;
})().catch(err=>{console.error(err);process.exitCode=1});