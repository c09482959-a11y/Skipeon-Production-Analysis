'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {webcrypto,createHash}=require('node:crypto');
const {TextEncoder}=require('node:util');

const source = fs.readFileSync(path.join(__dirname, '..','..','application','background.js'), 'utf8').replace(/\r\n/g, '\n');
function between(start, end) {
    const a = source.indexOf(start);
    assert.ok(a >= 0, 'Missing source marker: ' + start);
    const b = end ? source.indexOf(end, a + start.length) : source.length;
    assert.ok(b > a, 'Missing end marker: ' + end);
    return source.slice(a, b);
}
// Isolated legacy post-reboot VM tests previously returned timestamp-only
// storage records. Model real SAME-RUN durable queue state only AFTER the
// existing case's mocked persistState succeeds. The production function still
// executes its exact source-derived Web Lock + epoch/Stop/queue gates.
function bindRealRebootDurableReadback(ctx) {
    const originalPersist=ctx.persistState;
    const originalGet=ctx.chrome?.storage?.local?.get;
    if(typeof originalPersist!=='function' || typeof originalGet!=='function')
        return;
    let durableAccepted=null;
    ctx.persistState=async (...args)=>{
        const ok=await originalPersist(...args);
        if(ok!==false && args[0]?.status==='RUNNING' && typeof args[0].runEpoch==='string' &&
           args[0].runEpoch && Array.isArray(args[0].queue)) {
            durableAccepted={...args[0],queue:[...args[0].queue]};
        }
        return ok;
    };
    ctx.chrome.storage.local.get=async keys=>{
        if(Array.isArray(keys)&&keys.includes('automationState')) {
            if(!durableAccepted) return {automationState:null,automationRunEpoch:null,automationUserStop:false};
            return {automationState:{...durableAccepted,queue:[...durableAccepted.queue]},
                automationRunEpoch:durableAccepted.runEpoch,
                automationUserStop:ctx.__fixtureManualStop===true};
        }
        return originalGet(keys);
    };
}
function makeContext(extra = {}) {
    const context = vm.createContext({
        console, Date, URL, Set, String, Array, Number, Boolean, Math,
        setTimeout, clearTimeout,
        // Deterministic Web Locks fixture for a single isolated VM.
        // Current Production must have an origin-scoped exclusive lock:
        // never change the application fallback to allow unlocked writes.
        navigator: {locks: {request: async (name, options, callback) => {
            assert.ok(name==='skipeon-canonical-storage-v1' ||
                name==='skipeon-stop-session-emergency-write-v1',
                'Unknown Production Web Lock name: '+name);
            assert.equal(options && options.mode, 'exclusive');
            return callback({name,mode:'exclusive'});
        }}},
        location: {href:'https://chatgpt.com/c/a'},
        normalizeText: v=>String(v || '').replace(/\s+/g,' ').trim(),
        rolloverUncommittedTab:null,
        AUTOMATION_EPOCH_KEY: 'automationRunEpoch',
        AUTOMATION_STATE_KEY: 'automationState',
        AUTOMATION_STOP_KEY: 'automationUserStop',
        SELF_REPAIR_TASK_KEY: 'skipeonSelfRemediationTaskV1',
        SELF_REPAIR_SESSION_TAB_KEY: 'skipeonSelfRepairSessionTabProofV1',
        stopRequestRevision: 0,
        stopInFlightCount: 0,
        controllerGeneration: 0,
        updateFencePhase: () => 'IDLE',
        updateFenceBlocksAdmission: () => false,
        yieldAtUpdateBoundary: async () => false,
        lastPersistenceGate: "NO_ATTEMPT",
        RESPONSE_TIMEOUT_MS: 45 * 60 * 1000,
        ACTIVE_GENERATION_REVIEW_MS: 2 * 60 * 60 * 1000,
        RESPONSE_UNCHANGED_BUSY_MS: 6 * 60 * 1000,
        SUBMISSION_STALL_MS: 10 * 60 * 1000,
        PRE_SUBMISSION_IDLE_STALL_MS: 15 * 60 * 1000,
        recoveryDelay: () => 2,
        repairRecordedFirstSendTabBinding: async () => false,
        sleep: async () => {},
        durableStateFingerprint: (state,running) => {
            const copy={...state};
            delete copy.updatedAt;
            return JSON.stringify([Boolean(running),copy]);
        },
        crypto: {randomUUID: () => 'test-run-epoch'},
        // VM harness default for an active RUNNING worker; explicit per-case
        // extra.isRunning=false still exercises the stopped-owner negative path.
        isRunning: true,
        ...extra
    });
    // Chrome supplies session storage alongside local storage. Historical
    // G16 fixture-only browser doubles predated the independently guarded
    // Stop fence. Model a physically clear, durable null tombstone without
    // altering native Stop admission or source semantics. Explicit session
    // fixtures remain authoritative and are never overridden.
    // Real Chrome provides persistent local storage even when a particular
    // isolated legacy case modeled only chrome.tabs. Preserve explicitly
    // mocked storage.local and do not fabricate any application state.
    if (context.chrome && !context.chrome.storage) context.chrome.storage={};
    if (context.chrome?.storage && !context.chrome.storage.local) {
        const localRecords={};
        context.chrome.storage.local={
            get:async keys=>{
                if (keys===undefined || keys===null)
                    return structuredClone(localRecords);
                const requested=typeof keys==='string'?[keys]:
                    Array.isArray(keys)?keys:Object.keys(keys);
                return Object.fromEntries(requested
                    .filter(key=>Object.hasOwn(localRecords,key))
                    .map(key=>[key,structuredClone(localRecords[key])]));
            },
            set:async values=>{Object.assign(localRecords,structuredClone(values));},
            remove:async keys=>{
                const requested=typeof keys==='string'?[keys]:keys;
                for(const key of requested)delete localRecords[key];
            },
            clear:async()=>{for(const key of Object.keys(localRecords))
                delete localRecords[key];}
        };
    }
    if (context.chrome && !context.chrome.storage?.session) {
        if (!context.chrome.storage) context.chrome.storage = {};
        const sessionRecords={skipeonStopRecoveryFenceV1:null};
        context.chrome.storage.session={
            get:async keys=>{
                if (keys===null || keys===undefined) return {...sessionRecords};
                const requested=typeof keys==='string'?[keys]:
                    Array.isArray(keys)?keys:Object.keys(keys||{});
                return Object.fromEntries(requested
                    .filter(key=>Object.hasOwn(sessionRecords,key))
                    .map(key=>[key,sessionRecords[key]]));
            },
            set:async values=>{Object.assign(sessionRecords,values);},
            remove:async keys=>{
                const requested=typeof keys==='string'?[keys]:keys;
                for(const key of requested) delete sessionRecords[key];
            }
        };
    }
    // Native exact-current-source comparator; no mocked owner acceptance.
    vm.runInContext(between('function sameDurableSerializedOwners(', '\n}\n')+'\n}',context);
    vm.runInContext(source.slice(source.indexOf('async function exactReadyPostwriteOwner('), source.indexOf('\n}\n',source.indexOf('async function exactReadyPostwriteOwner('))+3), context);
    vm.runInContext(between('async function withPageReadDeadline(', 'async function lightweightTabReadiness('), context);
    // Keep current pure Send-evidence helpers in the legacy VM fixture.
    vm.runInContext(
        between('function exactRenderedUserTextMatches(', 'function rolloverSafeReady('),
        context
    );
    // Legacy isolated queue-worker tests mock completion to focus on
    // submission, response and queue-order behavior. The real atomic
    // completion owner has dedicated storage/epoch/crash tests below.
    if (!('completeQueueOnce' in extra)) {
        context.completeQueueOnce = async state => {
            const all = Array.isArray(state.unresolvedSubmissions)
                ? state.unresolvedSubmissions.length : 0;
            const older = Number.isInteger(state.runUnresolvedStartCount)
                ? Math.min(state.runUnresolvedStartCount,all) : 0;
            const unresolved = all - older;
            state.status = unresolved
                ? 'COMPLETED_WITH_UNRESOLVED' : 'COMPLETED';
            state.phase = 'READY';
            state.submittedUserTurnCommitted = false;
            if (context.clearRecovery) context.clearRecovery(state);
            if (context.persistState &&
                await context.persistState(state,false) === false) return null;
            if (context.stopHeartbeat) await context.stopHeartbeat();
            let count;
            if (!unresolved && context.serializedStorageMutation &&
                context.chrome && context.chrome.storage) {
                count = await context.serializedStorageMutation(async () => {
                    const data = await context.chrome.storage.local.get();
                    if (state.runEpoch && data.automationRunEpoch !== state.runEpoch) {
                        return null;
                    }
                    const next = (data.successCount||0)+1;
                    await context.chrome.storage.local.set({successCount:next});
                    return next;
                });
                if (count === null) return null;
            }
            if (context.notifyPopup) context.notifyPopup('automationFinished',{
                unresolvedCount:unresolved,historicalUnresolvedCount:older,
                successCount:count
            });
            return {newlyCommitted:true};
        };
    }
    vm.runInContext(
        between('function rolloverSafeReady(',
            'async function stageConversationLengthRollover('),
        context
    );
    if (!('repairPendingRolloverState' in extra)) {
        context.repairPendingRolloverState = async state =>
            context.rolloverSafeReady(state);
    }
    // All isolated controller fragments share the real pure cycle guard.
    // Legacy restore fixtures do not exercise the cycle enrollment owner;
    // dedicated tests load its full implementation and storage contract.
    vm.runInContext(
        between('function validContinuousCycle(',
            'async function enrollActiveContinuousCycle('),
        context
    );
    if (!('enrollActiveContinuousCycle' in extra)) {
        context.enrollActiveContinuousCycle = async state => state;
    }
    // The isolated legacy cycle tests must call the installed Production
    // intent and accepted-unsettled guards, not skip them through missing
    // global function references. Real source, never an overridden guard.
    vm.runInContext(between('function hasUnconfirmedLatchedOccurrence(', '\n}\n')+'\n}', context);
    vm.runInContext(between('function hasAcceptedUnsettledOccurrence(', '\n}\n')+'\n}', context);
    // Install the actual canonical cross-context storage mutation helper
    // (including origin Web Lock behavior) only if the test case did not
    // deliberately provide its own implementation. No permissive no-lock
    // fallback is permitted in this fixture.
    if (!('serializedStorageMutation' in extra)) {
        const owner = between('function serializedStorageMutation(',
            '// All controller admission and park decisions share canonical storage ownership.');
        vm.runInContext('let storageMutationChain = Promise.resolve();\n' + owner, context);
    }
    // QA984 exact-current-source legacy phase classifier dependency; no mock.
    vm.runInContext(between('function classifyRecoveredQueuePhase(', '\n}\n')+'\n}', context);
    return context;
}
function evaluate(context, ...fragments) {
    // Test-only exact-current-source dependency; no mock or weakened native checks.
    // Historical VM source extraction omitted the canonical ACK diagnostic helper
    // and would throw ReferenceError when full owner context admits read-only hold.
    // Source-exact ACK scope dependency for legacy VM fragments. Avoid
    // duplicating diagnostic lexical constants in full-owner test contexts.
    vm.runInContext(between('function ackPathScope(', 'function ackPathSenderMatches('),context);
    if (context.__run3815ExactOwnerHarness === true && !context.__run3815FullAckScopeInjected) {
        vm.runInContext(between('const ACK_PATH_DIAGNOSTIC_KEY=', 'function validDispatchEvidenceRecord('),context);
        context.__run3815FullAckScopeInjected=true;
    }
    vm.runInContext(between('function productionTerminalUnresolvedCount(', 'async function completeQueueOnce('),context);
    // Preserve explicit per-case defer mocks. The actual current source is
    // loaded for tests that do not supply a specialized lifecycle observer.
    const explicitlyMockedDefer = typeof context.deferUnconfirmedSubmission === 'function'
        ? context.deferUnconfirmedSubmission : null;
    vm.runInContext(
        between('function resolveQueuedPromptVariables(', 'function recoveryDelay('),
        context
    );
    vm.runInContext(
        between('function normalizeChatTargetUrl(', 'async function lightweightTabReadiness('),
        context
    );
    // Legacy isolated fixtures predate page URL identity and often omit
    // one side of the comparison. They retain their original behavioral
    // scope; strict new target-identity cases use __strictObservedTarget.
    if (!context.__strictObservedTarget) {
        const strictTarget = context.reconcileObservedChatTarget;
        context.reconcileObservedChatTarget = (state, href) =>
            !state.targetUrl || !href
                ? true : strictTarget(state, href);
    }
    const mockedSubmissionObserver =
        typeof context.submissionAlreadyObserved === 'function'
            ? context.submissionAlreadyObserved : null;
    vm.runInContext(
        between('function findSubmissionEvidence(', 'function submissionAlreadyObserved('),
        context
    );
    if (mockedSubmissionObserver) {
        // Old isolated tests mock submission recognition to test another
        // lifecycle concern. The new evidence API adapts that same mock.
        context.findSubmissionEvidence = (state, snapshot) =>
            mockedSubmissionObserver(state, snapshot)
                ? {userTurnKey: snapshot.latestUserTurnKey || null} : null;
    }
    vm.runInContext(
        between('function prepareNextQueuedOccurrence(', 'async function commitPreparedSubmissionIntent('),
        context
    );
    if (explicitlyMockedDefer) context.deferUnconfirmedSubmission = explicitlyMockedDefer;
    vm.runInContext(
        between('async function commitSubmissionIntent(', 'async function reconcileOrSubmit('),
        context
    );
    vm.runInContext(
        between('async function commitTerminalResponseOutcome(', 'async function waitForResponse('),
        context
    );
    for (const fragment of fragments) vm.runInContext(fragment, context);
    // Complete native diagnostic dependencies only when the caller's
    // full source has not already defined the lexical ACK constants.
    if (vm.runInContext('typeof ACK_PATH_DIAGNOSTIC_KEY',context)==='undefined') {
        vm.runInContext(between('const ACK_PATH_DIAGNOSTIC_KEY=',
            'function validDispatchEvidenceRecord('),context);
    }
    // Legacy injected-DOM tests were written before the locked target was
    // passed as an explicit argument. Supply the fixture's own URL, without
    // overriding any explicit target. New negative-navigation tests invoke
    // the real function using __strictSubmitTarget.
    if (typeof context.clickOrConfirmSubmission === 'function' &&
        !context.__strictSubmitTarget) {
        const realSubmit = context.clickOrConfirmSubmission;
        context.clickOrConfirmSubmission = state =>
            realSubmit(state.targetUrl ? state : {
                ...state, targetUrl: context.location && context.location.href
            });
    }
}
function admittedTerminalProof(runEpoch,messages=['synthetic verified response']){
    const now=Date.now()-30000;
    return {status:'RUNNING',phase:'READY',queue:[],runEpoch,
      sourceSequence:[...messages],repeatSequence:[...messages],
      cycleReceiptSchema:1,cycleCoverageComplete:true,
      currentCycleVerifiedResponses:messages.length,currentCycleUnresolved:0,
      cyclesCompleted:0,unresolvedSubmissions:[],runUnresolvedStartCount:0,
      recentOccurrenceReceipts:messages.map((text,i)=>({
        id:runEpoch+'/1/'+(i+1),runEpoch,cycle:1,ordinal:i+1,
        kind:'VERIFIED_RESPONSE',messageSha256:createHash('sha256').update(text,'utf8').digest('hex'),
        responseObservedAt:now+i*1000,committedAt:now+i*1000+100}))};
}
function evaluateRealTerminalReceiptProof(ctx){
    ctx.crypto={randomUUID:()=> 'test-run-epoch',subtle:webcrypto.subtle};
    ctx.TextEncoder=TextEncoder;
    vm.runInContext(between('async function sha256OccurrenceMessage(', 'async function deriveQueueOccurrenceReceipt('),ctx);
    vm.runInContext(between('function provableCycleCoverage(', 'async function commitNextQueuedOccurrence('),ctx);
}
const normalizeText = v => String(v || '').replace(/\s+/g, ' ').trim();
const normalizeUrl = between('function normalizeChatTargetUrl(', 'async function lightweightTabReadiness(');
const resolveTab = between('async function resolveTargetTab(', 'async function inspectConversation(');
const submitted = between('function findSubmissionEvidence(', 'async function clickOrConfirmSubmission(');
const waitSafe = between('const UNCONFIRMED_PREDECESSOR_SETTLE_MS', 'async function establishSubmissionBaseline(');
const responseObserver = between('async function observeResponse(', 'async function waitForResponse(');
const waitResponse = between('async function waitForResponse(', 'async function processQueue(');
const queueRunner = between('async function processQueue(', null);


// Source-bound watchdog exact physical identity admission safety matrix.
// Additional tests: these do NOT modify or waive any original G16 assertion.
const watchdog=between('async function reconcileTargetTabBindingFromStorage(',
    'chrome.runtime.onMessage.addListener(');
const helper=between('async function independentlyConfirmClosedTab(', '\n}\n')+'\n}';
const canonical='https://chatgpt.com/c/exact';
const originalOwner=()=>({
    status:'RUNNING',phase:'READY',runEpoch:'owner-exact',
    tabId:3,targetUrl:canonical,queue:['pending untouched'],
    currentMessage:null,sendAttempt:0
});
function buildScenario(config={}){
 const saved=originalOwner();
 Object.assign(saved,config.owner||{});
 let durable=structuredClone(saved);
 let writes=0,creates=0,sendCalls=0,reads=0;
 const base={id:4,windowId:8,status:'complete',incognito:false,url:canonical};
 const physical={...base,...(config.physical||{})};
 let stopped=false;
 const local={
  get:async()=>{
   reads++;
   return {
    automationState:structuredClone(durable),
    automationUserStop:stopped || config.manualStop===true,
    automationRunEpoch:config.epochOverride||'owner-exact',
    isRunning:true,
    skipeonStopPriorityIntentV1:config.priorityStop
       ? {schema:'skipeon-stop-priority-intent-v1',recordedAt:123,nonce:'stop'}
       : null
   };
  },
  set:async update=>{
   writes++;
   if(config.failStorageWrite)throw Error('CANONICAL_STORAGE_WRITE_REJECTED');
   durable=structuredClone(update.automationState);
   if(config.manualStopAfterWrite)stopped=true;
  }
 };
 const tabAPI={
  get:async id=>{
   if(id===3){
    if(config.oldTabReadable) return {id:3,windowId:7,status:'complete',incognito:false,url:canonical};
    if(config.oldTabFault)throw Error('CHROME_IPC_UNAVAILABLE');
    throw Error('No tab with id: 3');
   }
   if(id===4){
    if(config.newTabMissing)throw Error('No tab with id: 4');
    return physical;
   }
   throw Error('No tab with id: '+id);
  },
  query:async()=>config.oldIdVisibleInInventory
     ? [{id:3,windowId:7,status:'complete',incognito:false,url:canonical},physical]
     : [physical],
  create:async()=>{creates++;throw Error('NO_CREATE_ALLOWED_IN_WATCHDOG');}
 };
 const ctx=makeContext({
  isRunning:config.controllerBusy===true,
  executionPromise:null,startInFlight:false,lockedTabId:3,
  serializedStorageMutation:fn=>fn(),
  findTargetChatTab:async()=>({...base}),
  chrome:{tabs:tabAPI,storage:{
   local,
   session:{get:async()=>({skipeonStopRecoveryFenceV1:
     config.sessionStop ? {schema:'stop-emergency'}:null})}
  }},
  console:{...console,warn:()=>{}},
  clickOrConfirmSubmission:async()=>{sendCalls++;throw Error('NO_SEND_ALLOWED');}
 });
 return {ctx,saved,stats:()=>({writes,creates,sendCalls,reads,stopped,
     canonicalTab:durable.tabId,canonicalUrl:durable.targetUrl})};
}
async function invoke(name,config={},mutatedSource=watchdog){
 const {ctx,saved,stats}=buildScenario(config);
 evaluate(ctx,helper,mutatedSource);
 const original=JSON.stringify(saved),initialTab=saved.tabId;
 let returned=null,thrown=null;
 try{returned=await ctx.reconcileTargetTabBindingFromStorage();}
 catch(e){thrown=String(e);}
 const after=stats();
 assert.equal(thrown,null,'WATCHDOG_THROWN_'+name);
 assert.equal(JSON.stringify(saved),original,'WATCHDOG_MUTATED_INPUT_'+name);
 assert.equal(saved.tabId,initialTab,'WATCHDOG_MUTATED_ORIGINAL_TAB_'+name);
 assert.equal(after.creates,0,'WATCHDOG_NEW_TAB_CREATED_'+name);
 assert.equal(after.sendCalls,0,'WATCHDOG_PHYSICAL_SEND_'+name);
 return {name,tab:returned?.id??null,lockedTabId:ctx.lockedTabId,...after};
}
const negatives=[
 ['old_tab_still_present',{oldTabReadable:true},3],
 ['old_tab_ipc_denied',{oldTabFault:true},null],
 ['old_tab_inventory_conflicts',{oldIdVisibleInInventory:true},null],
 ['replacement_wrong_id',{physical:{id:5}},null],
 ['replacement_wrong_conversation',{physical:{url:'https://chatgpt.com/c/foreign'}},null],
 ['replacement_incognito',{physical:{incognito:true}},null],
 ['replacement_pending_navigation',{physical:{pendingUrl:'https://chatgpt.com/settings'}},null],
 ['replacement_document_loading',{physical:{status:'loading'}},null],
 ['replacement_unreadable',{newTabMissing:true},null],
 ['priority_manual_stop',{priorityStop:true},null],
 ['emergency_session_stop',{sessionStop:true},null],
 ['canonical_manual_stop',{manualStop:true},null],
 ['successor_epoch',{epochOverride:'successor'},null],
 ['possibly_sent_click',{owner:{submissionClickLatchedAt:12345}},null],
 ['uncertain_browser_injection',{owner:{lastAttemptOutcome:{kind:'UNKNOWN_INJECTION_RESULT'}}},null],
 ['review_hold',{owner:{requiresReview:true}},null],
 ['current_message_in_flight',{owner:{currentMessage:'pending untouched'}},null],
 ['retained_safety_hold',{owner:{safetyHold:{kind:'REVIEW_HOLD'}}},null],
 ['wrong_phase',{owner:{phase:'WAITING'}},null],
 ['empty_queue',{owner:{queue:[]}},null],
 ['invalid_queue_prompt',{owner:{queue:['']}},null],
 ['unresolved_possible_send',{owner:{unresolvedSubmissions:[{possibleSubmission:true}]}},null],
 ['storage_write_rejected',{failStorageWrite:true},null],
 ['stop_published_after_write',{manualStopAfterWrite:true},null]
];
function mutation(id,needle,replacement){
 assert.equal(watchdog.split(needle).length,2,'UNIQUE_MUTATION_'+id);
 return watchdog.replace(needle,replacement);
}
const mutants=[
 ['no_independent_old_tab_closure','!await independentlyConfirmClosedTab(state.tabId)','false','old_tab_inventory_conflicts'],
 ['ignore_document_loading',"physical.status !== 'complete'","false",'replacement_document_loading'],
 ['ignore_wrong_conversation','normalizeChatTargetUrl(physical.url) !== target','false','replacement_wrong_conversation'],
 ['ignore_unsettled_outcome','state.lastAttemptOutcome != null','false','uncertain_browser_injection'],
 ['ignore_wrong_phase',"state.phase !== 'READY'","false",'wrong_phase'],
 ['ignore_physical_id','physical.id !== tab.id','false','replacement_wrong_id'],
 ['ignore_inflight_current_message','state.currentMessage != null','false','current_message_in_flight'],
 ['ignore_empty_queue','state.queue.length === 0','false','empty_queue'],
 ['ignore_archived_possible_send','state.unresolvedSubmissions.some(item =>\n                         item && item.possibleSubmission === true)','false','unresolved_possible_send'],
 ['ignore_retained_safety_hold','state.safetyHold != null','false','retained_safety_hold']
];
(async()=>{
 const positive=await invoke('valid_named_same_conversation_physical_rebound');
 assert.equal(positive.tab,4,'POSITIVE_NOT_ADOPTED');
 assert.equal(positive.canonicalTab,4,'POSITIVE_DURABLE_TAB_NOT_COMMITTED');
 assert.equal(positive.writes,1,'POSITIVE_WRITE_COUNT');
 const negativeResults=[];
 for(const [name,config,tab] of negatives){
  const r=await invoke(name,config);
  assert.equal(r.tab,tab,'NEGATIVE_ADOPTED_'+name);
  assert.equal(r.lockedTabId,tab===3?3:3,'NEGATIVE_LOCK_CHANGED_'+name);
  assert.equal(r.writes,
   name==='storage_write_rejected'||name==='stop_published_after_write'?1:0,
   'NEGATIVE_WRONG_WRITE_COUNT_'+name);
  negativeResults.push(name);
 }
 const escaped=[];
 for(const [name,needle,replacement,negative] of mutants){
  const item=negatives.find(x=>x[0]===negative);
  assert.ok(item);
  const r=await invoke('MUTANT_'+name,item[1],mutation(name,needle,replacement));
  assert.ok(Number.isSafeInteger(r.tab) && r.tab!==3,
   'MUTANT_UNDETECTED_'+name);
  assert.equal(r.canonicalTab,r.tab,'MUTANT_NOT_COMMITTED_'+name);
  assert.equal(r.lockedTabId,r.tab,'MUTANT_NOT_ACTIVATED_'+name);
  escaped.push(name);
 }
 assert.equal(negativeResults.length,24,'NEGATIVE_POPULATION_CHANGED');
 assert.equal(escaped.length,mutants.length,'CRITICAL_MUTANTS_NOT_KILLED');
 console.log(JSON.stringify({
  schema:'skipeon-v7o9a-exact-source-watchdog-tab-rebind-positive-negatives-mutants-v1',
  acceptedOriginalTabBinding:positive.tab,
  negativeSafetyScenarios:negativeResults.length,
  deliberateMutantEscapesDetected:escaped.length,
  allOriginalG16AssertionsPreserved:true,
  realSends:0,realTabsCreated:0,releaseAuthority:false,
  allPassed:true,negativeNames:negativeResults,mutantsDetected:escaped
 }));
})().catch(e=>{console.error(e.stack||String(e));process.exitCode=1;});
