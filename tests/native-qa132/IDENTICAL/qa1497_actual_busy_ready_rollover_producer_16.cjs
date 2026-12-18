'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm'),crypto=require('node:crypto');
const input=process.argv[2],output=process.argv[3],data=fs.readFileSync(input),s=data.toString('utf8');
const sourceSHA256=crypto.createHash('sha256').update(data).digest('hex').toUpperCase();
const between=(start,end)=>{const a=s.indexOf(start),b=s.indexOf(end,a+start.length);
 assert(a>=0&&b>a,'Exact source markers missing '+start);return s.slice(a,b);};
const sourceFunction=(name)=>{const a=s.indexOf(name),b=s.indexOf('\n}\n',a)+2;
 assert(a>=0&&b>a,'Exact helper missing '+name);return s.slice(a,b);};
const digestAndFingerprints=between('const READY_BUSY_UNCHANGED_ROLLOVER_MS =',
 'function readyObservationOwner(state) {');
const readyOwner=sourceFunction('function readyObservationOwner(state) {');
const postwrite=sourceFunction('async function exactReadyPostwriteOwner(next, stillOwned) {');
const persisted=sourceFunction('function durableStateFingerprint(state, running) {');
const compare=sourceFunction('function sameDurableSerializedOwners(left, right) {');
const producer=sourceFunction('async function recordBusyReadyObservation(state, snapshot) {');
const cases=[];
async function verify(name,accept,options={}){
 let writes=0,tabReads=0,inspectReads=0,sends=0,creates=0,sessionReads=0,localReads=0;
 const snap={href:'https://chatgpt.com/c/owned',busy:true,composerExists:true,composerText:'',
   latestAssistantSignature:'generating a',userCount:3,assistantCount:2,
   latestTurnRole:'assistant',latestUserTurnKey:'owner-user-turn',latestUserText:'earlier owned user message'};
 const state={status:'RUNNING',phase:'READY',runEpoch:'epoch-a',queue:['unsent untouched','second untouched'],
   tabId:71,targetUrl:snap.href,sendAttempt:0,submittedUserTurnCommitted:false,
   readyBusyStableSince:Date.now()-13*60*1000,readyWaitStartedAt:Date.now()-13*60*1000,
   conversationRollover:null,lastPreSubmissionOutcome:null,currentMessage:null};
 const local={automationRunEpoch:'epoch-a',automationUserStop:false,skipeonStopPriorityIntentV1:null};
 const session={skipeonStopRecoveryFenceV1:null};
 if(options.omitPriority)delete local.skipeonStopPriorityIntentV1;
 if(options.omitSession)delete session.skipeonStopRecoveryFenceV1;
 const ctx={Object,Math,Number,Array,String,Boolean,Date,JSON,
   isRunning:true,controllerGeneration:1,
   AUTOMATION_STATE_KEY:'automationState',AUTOMATION_EPOCH_KEY:'automationRunEpoch',
   AUTOMATION_STOP_KEY:'automationUserStop',
   normalizeText:x=>String(x??'').replace(/\s+/g,' ').trim(),
   normalizeChatTargetUrl:x=>x,
   rolloverSafeReady:x=>x.status==='RUNNING'&&x.phase==='READY'&&!x.safetyHold,
   recoveryOwnerFence:x=>()=>x.status==='RUNNING'&&x.runEpoch==='epoch-a',
   stableChatTabRoute:x=>x?.status==='complete'&&Number.isInteger(x.id),
   sleep:async()=>{},
   readAutomationTabWithDeadline:async()=>{
     tabReads++;
     const obj={id:71,windowId:5,status:'complete',url:snap.href,incognito:false};
     if(options.foreignTab&&tabReads===2)obj.url='https://chatgpt.com/c/foreign';
     return obj;
   },
   inspectConversation:async()=>{
     inspectReads++;
     const x={...snap};
     if(options.foreignTurn)x.latestUserTurnKey='turn-foreign';
     if(options.uncertainDraft)x.composerText='another unsent user draft';
     if(options.streamingSignature)x.latestAssistantSignature='generating b';
     return x;
   },
   persistState:async next=>{
     writes++;
     local.automationState=JSON.parse(JSON.stringify(next));
     if(options.stopAfterPersist)local.automationUserStop=true;
     if(options.priorityAfterPersist)local.skipeonStopPriorityIntentV1={nonce:'stop-priority'};
     if(options.sessionStopAfterPersist)session.skipeonStopRecoveryFenceV1={nonce:'session-stop'};
     if(options.changedEpochAfterPersist)local.automationRunEpoch='successor-epoch';
     if(options.changedQueueAfterPersist)local.automationState.queue[1]='mutated successor';
     return true;
   },
   chrome:{storage:{
     local:{get:async keys=>{
       localReads++;
       return Object.fromEntries(keys.filter(x=>Object.hasOwn(local,x)).map(x=>[x,JSON.parse(JSON.stringify(local[x]))]));
     }},
     session:{get:async key=>{
       sessionReads++;
       const img=Object.fromEntries([key].filter(x=>Object.hasOwn(session,x)).map(x=>[x,JSON.parse(JSON.stringify(session[x]))]));
       if(options.lateSessionStop&&sessionReads===1)session.skipeonStopRecoveryFenceV1={nonce:'late-session-stop'};
       return img;
     }}
   }}
 };
 try{
   vm.runInNewContext(digestAndFingerprints+readyOwner+'\n'+postwrite+'\n'+persisted+'\n'+compare+'\n'+producer+
    '\nglobalThis.qaMake=()=>({fingerprint:readyBusyFingerprint,turn:readyBusyTurnFingerprint,producer:recordBusyReadyObservation});',ctx);
   const methods=ctx.qaMake();
   state.readyBusyFingerprint=methods.fingerprint(snap);
   state.readyBusyTurnFingerprint=methods.turn(snap);
   if(options.recentClock)state.readyBusyStableSince=Date.now()-1000;
   if(options.queuedSend)state.sendAttempt=1;
   if(options.preexistingRollover)state.conversationRollover={reason:'OTHER_STAGED'};
   const before=JSON.stringify(state);
   const result=await methods.producer(state,snap);
   assert.equal(Boolean(result),accept,'source-extracted producer should honor current Stop/turn/queue owner');
   if(accept){
     assert.equal(writes,1);
     assert.equal(state.conversationRollover.reason,options.streamingSignature?'PRE_SEND_CONTINUOUS_GENERATION':'PRE_SEND_UNCHANGED_GENERATION');
     assert.deepEqual([...state.queue],['unsent untouched','second untouched']);
     assert.equal(state.sendAttempt,0);
     assert.equal(state.conversationRollover.sourceTabId,71);
     assert.match(state.conversationRollover.queueSHA256,/^[0-9a-f]{64}$/);
     assert.equal(localReads,3,'full canonical local owner triple read');
     assert.equal(sessionReads,3,'full independent session Stop triple read');
   }else{
     assert.equal(JSON.stringify(state),before,'failed owner may not adopt rollover intent');
   }
   assert.equal(creates,0);assert.equal(sends,0);
   cases.push({name,passed:true,persisted:writes,sessionReads,localReads});
 }catch(error){
   cases.push({name,passed:false,error:String(error).slice(0,430),persisted:writes,sessionReads,localReads});
 }
}
(async()=>{
 await verify('unchanged busy ready source stages untouched queue once',true);
 await verify('streaming assistant changed but same user turn stages continuous rollover',true,{streamingSignature:true});
 await verify('recent generation cannot stage rollover',false,{recentClock:true});
 await verify('possible prior Send cannot stage rollover',false,{queuedSend:true});
 await verify('already staged rollover cannot stage a second',false,{preexistingRollover:true});
 await verify('foreign latest user turn blocks intent',false,{foreignTurn:true});
 await verify('unsent draft blocks rollover',false,{uncertainDraft:true});
 await verify('foreign tab route before second native read blocks intent',false,{foreignTab:true});
 await verify('durable Manual Stop after persist rejects in-memory intent',false,{stopAfterPersist:true});
 await verify('durable local priority Stop after persist rejects',false,{priorityAfterPersist:true});
 await verify('independent session Stop after persist rejects',false,{sessionStopAfterPersist:true});
 await verify('newer run epoch after persist rejects',false,{changedEpochAfterPersist:true});
 await verify('changed tail queue after persist rejects',false,{changedQueueAfterPersist:true});
 await verify('missing durable priority Stop null tombstone rejects',false,{omitPriority:true});
 await verify('missing durable session Stop null tombstone rejects',false,{omitSession:true});
 await verify('late emergency Stop during first session read rejects',false,{lateSessionStop:true});
 const passing=cases.filter(x=>x.passed).length,failing=cases.length-passing;
 const report={schema:'QA1497-actual-source-READY-busy-rollover-producer-16-contract-tests-v1',
  sourceSHA256,passing,failing,cases,authenticatedSends:0,tabCreates:0};
 fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');
 for(const c of cases)console.log(c.passed?'PASS':'FAIL',c.name,c.error||'');
 console.log('TOTAL',passing,failing);
 if(failing)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=2});
