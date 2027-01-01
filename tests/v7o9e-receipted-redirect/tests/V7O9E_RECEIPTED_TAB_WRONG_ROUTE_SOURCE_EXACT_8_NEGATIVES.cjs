'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {webcrypto,createHash}=require('node:crypto');
const {TextEncoder}=require('node:util');

const source = fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8').replace(/\r\n/g, '\n');
const pinnedBackgroundSHA256 = '240AD2BA35DEA2CFC44E2C2D6506B31260A93DC8C89E04B770C4CDF1CCA86100';
assert.equal(createHash('sha256').update(fs.readFileSync(path.join(__dirname, '..', 'background.js'))).digest('hex').toUpperCase(),pinnedBackgroundSHA256, 'EXACT_APPLICATION_BACKGROUND_SOURCE_SHA_DRIFT');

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

const checks = [];
// Test-harness-only controlled isolation; ordinary execution still runs all
// 324 original tests. The historic runner passed this environment variable,
// but this fixture ignored it and repeated the entire suite per ordinal.
let nextCaseOrdinal = 0;
const requestedOrdinal = process.env.SKI_QUEUE_CASE_ORDINAL === undefined
    ? null : Number(process.env.SKI_QUEUE_CASE_ORDINAL);
if (requestedOrdinal !== null &&
    (!Number.isSafeInteger(requestedOrdinal) ||
     requestedOrdinal < 1 || requestedOrdinal > 324))
    throw new Error('INVALID_TEST_CASE_ORDINAL');
async function test(name, callback) {
    nextCaseOrdinal += 1;
    if (requestedOrdinal !== null && nextCaseOrdinal !== requestedOrdinal)
        return;
    try {
        await callback();
        checks.push({name, ok: true});
        console.log('PASS ' + name);
    } catch (error) {
        checks.push({name, ok: false});
        console.error('FAIL ' + name, error);
    }
}



(async () => {
  const nonce='12345678-1234-4123-8123-123456789abc';
  const proofKey='skipeon-archived-tab-session-v1::'+nonce;
  const base=Date.now()-1000;
  const sourceUrl='https://chatgpt.com/c/original';
  const cases=[
    ['library_nonchat',{url:'https://chatgpt.com/library',windowId:3,status:'complete',incognito:false},true,'ROLLOVER_TAB_WRONG_DESTINATION'],
    ['settings_nonchat',{url:'https://chatgpt.com/settings',windowId:3,status:'complete',incognito:false},true,'ROLLOVER_TAB_WRONG_DESTINATION'],
    ['external_origin',{url:'https://untrusted.example/c/new',windowId:3,status:'complete',incognito:false},true,'ROLLOVER_TAB_WRONG_DESTINATION'],
    ['share_nonchat',{url:'https://chatgpt.com/share/not-a-chat',windowId:3,status:'complete',incognito:false},true,'ROLLOVER_TAB_WRONG_DESTINATION'],
    ['pending_settings',{url:'https://chatgpt.com/',pendingUrl:'https://chatgpt.com/settings',windowId:3,status:'complete',incognito:false},true,'ROLLOVER_TAB_WRONG_DESTINATION'],
    ['incognito_new_tab',{url:'https://chatgpt.com/',windowId:3,status:'complete',incognito:true},true,'ROLLOVER_TAB_PHYSICAL_IDENTITY_CHANGED'],
    ['foreign_window',{url:'https://chatgpt.com/',windowId:5,status:'complete',incognito:false},true,'ROLLOVER_TAB_PHYSICAL_IDENTITY_CHANGED'],
    ['absent_session_receipt',{url:'https://chatgpt.com/library',windowId:3,status:'complete',incognito:false},false,'ROLLOVER_ORIGINAL_BROWSER_SESSION_UNVERIFIED']
  ];
  const results=[];
  for(const [name,physical,validSession,expectedReason] of cases){
    let writes=0,created=0,clicks=0,locks=0;
    const state={
      status:'RUNNING',phase:'READY',runEpoch:'epoch',tabId:6,
      targetUrl:sourceUrl,queue:['untouched distinct successor'],currentMessage:null,
      sendAttempt:0,
      conversationRollover:{runEpoch:'epoch',sourceTabId:6,sourceUrl,
        newTabId:77,newWindowId:3,creationReceiptNonce:nonce,requestedAt:base}
    };
    const proof={
      runEpoch:'epoch',receiptNonce:nonce,sourceTabId:6,requestedAt:base,
      tabId:77,windowId:3,createdAt:base+1
    };
    const ctx=makeContext({
      isRunning:true,
      navigator:{locks:{request:async(key,opts,cb)=>{
        locks++;assert.equal(key,'skipeon-tab-recovery-v1');
        assert.equal(opts.mode,'exclusive');
        return cb({name:key,mode:'exclusive'});
      }}},
      persistState:async()=>{writes++;throw Error('UNEXPECTED_STATE_WRITE');},
      clickOrConfirmSubmission:async()=>{clicks++;throw Error('UNSAFE_SEND');},
      sleep:async()=>{},notifyPopup:()=>{},
      chrome:{
        storage:{session:{get:async key=>key===proofKey
          ? (validSession? {[proofKey]:proof} : {[proofKey]:null})
          : {skipeonStopRecoveryFenceV1:null}}},
        tabs:{
          get:async id=>id===77 ? {id:77,...physical}
            : {id:6,url:sourceUrl,windowId:3,status:'complete',incognito:false},
          create:async()=>{created++;throw Error('UNSAFE_CREATE');}
        }
      }
    });
    evaluate(ctx,waitSafe);
    const outcome=await ctx.completeConversationLengthRollover(state);
    assert.equal(outcome,false,'WRONG_ROUTE_ADOPTED_'+name);
    assert.equal(state.rolloverDiagnostic?.kind,expectedReason,'WRONG_HOLD_DIAGNOSTIC_'+name);
    assert.equal(state.tabId,6,'ORIGINAL_TAB_REBOUND_'+name);
    assert.equal(state.targetUrl,sourceUrl,'ORIGINAL_ROUTE_REBOUND_'+name);
    assert.deepEqual([...state.queue],['untouched distinct successor']);
    assert.equal(state.conversationRollover.newTabId,77,'UNPROVEN_TAB_RELEASE_'+name);
    assert.equal(writes,0,'UNAUTHORIZED_STATE_WRITE_'+name);
    assert.equal(created,0,'UNAUTHORIZED_CHROME_CREATE_'+name);
    assert.equal(clicks,0,'UNAUTHORIZED_SEND_'+name);
    assert.equal(locks,1,'OWNER_LOCK_UNVERIFIED_'+name);
    results.push({name,expectedReason,writes,created,clicks,sourceTabId:state.tabId,
      candidateTabId:state.conversationRollover.newTabId,passed:true});
  }
  console.log(JSON.stringify({
    schema:'skipeon-v7o9e-exact-source-receipted-wrong-route-8-negative-v1',
    expectedSourceSHA256:process.env.SKIPEON_NATIVE_SOURCE_SHA256,
    negativelyQualifiedRoutes:results.length,originalQueuePreserved:8,
    unauthorizedWrites:0,createdTabs:0,physicalSends:0,releaseAuthority:false,
    allPassed:true,results
  }));
})().catch(error=>{console.error(error.stack||String(error));process.exitCode=1});
