'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {webcrypto,createHash}=require('node:crypto');
const {TextEncoder}=require('node:util');

const source = fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8').replace(/\r\n/g, '\n');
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
    await test('New chat URL promotion preserves the same locked tab', async () => {
        let tabUrl = 'https://chatgpt.com/c/a-real-conversation-id';
        const context = makeContext({
            chrome: { tabs: { get: async id => ({id, url: tabUrl}) } },
            lockedTabId: null,
            persistState: async () => {},
            findTargetChatTab: async () => null
        });
        evaluate(context, normalizeUrl, resolveTab);
        const state = {tabId: 33, targetUrl: 'https://chatgpt.com/',
            status:'RUNNING', runEpoch:'test-owner-epoch',
            queue:['queued prompt'], sourceSequence:['queued prompt'],
            repeatSequence:['queued prompt'], repeatContinuously:false,
            cyclesCompleted:0, currentMessage:'queued prompt',
            safetyHold:null, unresolvedSubmissions:[],
            archivedFirstSendCumulativeCount:0, archivedFirstSendAdmissionSchema:1,
            sendAttempt:1, phase:'WAITING', submittedUserTurnCommitted:true};
        const result = await context.resolveTargetTab(state);
        assert.equal(result.id, 33);
        assert.equal(state.targetUrl, 'https://chatgpt.com/',
            'physical tab stays observable but its unverified identity is not adopted');
        assert.equal(context.reconcileObservedChatTarget(state,tabUrl,true),true);
        assert.equal(state.targetUrl, tabUrl);
        tabUrl = 'https://chatgpt.com/c/unrelated';
        assert.equal(await context.resolveTargetTab(state), null);
    });

    await test('Turn-count exact-text fallback confirms a real submission', async () => {
        const context = makeContext({normalizeText});
        evaluate(context, submitted);
        const state = {currentMessage: 'Last prompt', userTurnKeysBefore: [],
            userCountBefore: 3, maxUserTurnOrdinalBefore: null};
        const snapshot = {userCount: 4, userTexts: ['one','two','three','Last prompt'],
            userTurnKeys: [null,null,null,null], userTurnOrdinals: [null,null,null,null]};
        assert.equal(context.submissionAlreadyObserved(state, snapshot), true);
        snapshot.userTexts[3] = 'A different prompt';
        assert.equal(context.submissionAlreadyObserved(state, snapshot), false);
    });

    await test('Mixed keyed baseline recognizes a newly appended unkeyed user turn only with intact baseline', async () => {
        const context = makeContext({normalizeText});
        evaluate(context, submitted);
        const state = {
            currentMessage:'Latest command', userTurnKeysBefore:['baseline-key-1'],
            userCountBefore:1, maxUserTurnOrdinalBefore:null
        };
        const snapshot = {
            userCount:2, userTexts:['Prior command','Latest command'],
            userTurnKeys:['baseline-key-1',null], userTurnOrdinals:[null,null]
        };
        assert.equal(context.submissionAlreadyObserved(state,snapshot),true);
        assert.equal(context.findSubmissionEvidence(state,snapshot).userTurnKey,null);
        assert.equal(state.submittedUserTurnCommitted,undefined,
            'read-only observation must not mutate persistent state');
        snapshot.userTurnKeys[0]='unrelated-baseline';
        assert.equal(context.submissionAlreadyObserved(state,snapshot),false,
            'an identity-changed baseline must not authorize the fallback');
        snapshot.userTurnKeys[0]='baseline-key-1';
        snapshot.userTexts[1]='Different command';
        assert.equal(context.submissionAlreadyObserved(state,snapshot),false,
            'the new turn must contain the exact queued text');
    });

    await test('Injected pre-click observer recognizes appended unkeyed turn without a second Send', async () => {
        const turn=(text,key)=>({
            innerText:text,textContent:text,parentElement:null,
            closest:selector=>selector==='[data-turn-key]' && key
                ? {getAttribute:()=>key}:null,
            querySelector:()=>null,querySelectorAll:()=>[]
        });
        const turns=[turn('Prior command','baseline-key-1'),
                     turn('Latest command',null)];
        let clicks=0;
        const context=makeContext({
            chrome:{scripting:{executeScript:async({func,args})=>[
                {result:await func(...args)}
            ]}},
            location:{href:'https://chatgpt.com/c/a'},
            document:{
                querySelector:()=>null,body:{querySelectorAll:()=>[]},
                querySelectorAll:selector=>
                    selector==='[data-message-author-role="user"]'?turns:[]
            }
        });
        evaluate(context,submitted,
            between('async function clickOrConfirmSubmission(',
                    'function validContinuousCycle('));
        const outcome=await context.clickOrConfirmSubmission({
            tabId:33, currentMessage:'Latest command',
            userCountBefore:1,userTurnKeysBefore:['baseline-key-1'],
            maxUserTurnOrdinalBefore:null,automaticSendRecoveries:0,
            targetUrl:'https://chatgpt.com/c/a',runEpoch:'test-run-epoch'
        });
        assert.equal(outcome.submitted,true);
        assert.equal(outcome.clicked,false);
        assert.equal(outcome.userCount,2);
        assert.equal(clicks,0);
    });

    await test('Queue advance clears prior Send evidence before admitting the next untouched prompt', async () => {
        let durableWrites=0;
        const context=makeContext({
            persistState:async()=>{durableWrites++;return true;},
            notifyPopup:()=>{},
            clearRecovery:state=>{state.recoveryReason=null;state.recoveryAttempt=0;}
        });
        evaluate(context);
        // Exact-current-source VERIFIED_RESPONSE requires a physical
        // committed user-turn key, timestamp, epoch, tab and ordered
        // occurrence identity. Never waive a missing terminal proof.
        context.crypto={...context.crypto,subtle:webcrypto.subtle};
        context.TextEncoder=TextEncoder;
        const responseStartedAt=Date.now()-1000;
        const state={
            status:'RUNNING',phase:'WAITING',runEpoch:'test-run-epoch',
            tabId:33,targetUrl:'https://chatgpt.com/c/a',
            responseStartedAt,
            sourceSequence:['First','Second'],
            repeatSequence:['First','Second'],cyclesCompleted:0,
            cycleReceiptSchema:1,currentCycleVerifiedResponses:0,
            currentCycleUnresolved:0,unresolvedSubmissions:[],
            recentOccurrenceReceipts:[],
            queue:['First','Second'],currentMessage:'First',sendAttempt:4,
            lastAttemptOutcome:{
                kind:'RESPONSE',runEpoch:'test-run-epoch',
                sourceTabId:33,targetUrl:'https://chatgpt.com/c/a',
                responseStartedAt,observedAt:Date.now()-200,
                sendAttempt:4,submittedUserTurnKey:'turn-first'
            },
            lastPreSubmissionOutcome:{kind:'PRE_SEND_IDLE'},
            submittedUserTurnCommitted:true,
            submittedUserTurnKey:'turn-first',
            submissionClickLatchedAt:null,
            userTurnKeysBefore:['prior-physical-turn'],
            userCountBefore:1,submittedUserCount:2
        };
        // The very same canonical writer must reject every malformed
        // terminal proof before any durable queue write. No bypass, mock
        // acceptance, or weakening of the positive response obligation.
        for(const [label,corrupt] of [
            ['other turn',o=>{o.submittedUserTurnKey='foreign-turn';}],
            ['wrong tab',o=>{o.sourceTabId=99;}],
            ['wrong epoch',o=>{o.runEpoch='stale-run';}],
            ['foreign URL',o=>{o.targetUrl='https://chatgpt.com/c/foreign';}],
            ['future time',o=>{o.observedAt=Date.now()+10000;}],
            ['wrong attempt',o=>{o.sendAttempt=3;}]
        ]) {
            const untrusted={...state,queue:[...state.queue],
                lastAttemptOutcome:{...state.lastAttemptOutcome}};
            corrupt(untrusted.lastAttemptOutcome);
            assert.equal(await context.commitNextQueuedOccurrence(untrusted),false,
                'Unbound response must not consume queue: '+label);
            assert.deepEqual(untrusted.queue,['First','Second']);
            assert.equal(untrusted.currentMessage,'First');
            assert.equal(untrusted.phase,'WAITING');
        }
        assert.equal(durableWrites,0,'No negative may reach the durable writer');
        assert.equal(await context.commitNextQueuedOccurrence(state),true);
        assert.equal(durableWrites,1,'Exact positive response commits once');
        assert.equal(state.queue[0],'Second');
        assert.equal(state.phase,'READY');
        assert.equal(state.currentMessage,null);
        assert.equal(state.sendAttempt,0,
            'a prior prompt attempt is not evidence that the next prompt was sent');
        assert.equal(state.lastAttemptOutcome,null,
            'previous RESPONSE must not contaminate recovery of the next READY prompt');
        assert.equal(state.lastPreSubmissionOutcome,null);
    });

    await test('Committed count without a user turn key archives unresolved and never replays', async () => {
        let resubmitCalls = 0, completionNotifications = 0;
        const context = makeContext({
            isRunning: true,
            waitForResponse: async state => {
                state.lastAttemptOutcome = {kind: 'RESPONSE'};
            },
            reconcileOrSubmit: async () => {resubmitCalls++;},
            resolveTargetTab: async () => ({id: 33}),
            persistState: async () => true,
            serializedStorageMutation: fn => fn(),
            stopHeartbeat: async () => {},
            notifyPopup: event => {if(event === 'automationFinished') completionNotifications++;},
            clearRecovery: state => {state.recoveryReason = null;},
            sleep: async () => {},
            chrome: {storage: {local: {get: async () => ({reviewStatus:'never', successCount: 0}),
                                    set: async () => {}}}}
        });
        evaluate(context, queueRunner);
        const state = {status:'RUNNING',phase:'WAITING',schema:4,
            queue:['Last prompt'],currentMessage:'Last prompt',
            userCountBefore:3,submittedUserCount:4,submittedUserTurnKey:null};
        await context.processQueue(state);
        // A mere count without attributable physical turn identity is not
        // successful delivery. The safe modern owner archives uncertainty
        // exactly once, avoids retrying Send and finishes noncontinuously.
        assert.equal(state.status, 'COMPLETED_WITH_UNRESOLVED');
        assert.equal(state.queue.length,0);
        assert.equal(state.unresolvedSubmissions.length,1);
        assert.equal(state.unresolvedSubmissions[0].possibleSubmission,true);
        assert.equal(state.unresolvedSubmissions[0].replayAllowed,false);
        assert.equal(resubmitCalls,0);
        assert.equal(completionNotifications,1);
    });

    await test('Idle completed response without action buttons eventually advances', async () => {
        let clock = 1000, inspections = 0;
        class FakeDate extends Date {static now() {return clock;}}
        const context = makeContext({
            Date: FakeDate, isRunning: true,
            resolveTargetTab: async () => ({id: 33}),
            observeResponse: async () => {inspections++; return {
                ownedTurnExists:true, ownedTurnIsLatest:true,
                hasContent:true, postResponseAction:false,
                signature:'complete-response', busy:false, errorText:null,
                href:'https://chatgpt.com/c/a-real-conversation-id'
            };},
            persistState: async () => true,
            clearRecovery: () => {},
            enterRecovery: async () => {throw Error('Unexpected recovery');},
            sleep: async ms => {clock += ms;},
            waitForProductionDomChange: async (_state,ms) => {clock += ms;}
        });
        // Load the actual canonical owner dependencies for terminal outcome
        // persistence. Original isolated response fixture omitted them.
        // This supplement adds only source and complete owned-state inputs;
        // production code and every assertion remain untouched.
        vm.runInContext(between('function sameCanonicalPromptArray(',
            'async function commitPreparedSubmissionIntent('),context);
        evaluate(context, waitResponse);
        // The real waitResponse fragment also defines the DOM wake helper;
        // replace that fixture-owned timer only after source evaluation.
        context.waitForProductionDomChange=async (_state,ms)=>{clock+=ms;};
        const state = {status:'RUNNING',phase:'WAITING',responseStartedAt:1000,
            runEpoch:'response-owner-vm',tabId:33,
            targetUrl:'https://chatgpt.com/c/a-real-conversation-id',
            queue:['exact owned prompt','next'],currentMessage:'exact owned prompt',
            sourceSequence:['exact owned prompt','next'],
            repeatSequence:['exact owned prompt','next'],
            repeatContinuously:true,cyclesCompleted:1,sendAttempt:1,
            submittedUserTurnCommitted:true,submittedUserTurnKey:'user-turn-k',
            submissionClickLatchedAt:1234,
            unresolvedSubmissions:[],archivedFirstSendCumulativeCount:0,
            archivedFirstSendAdmissionSchema:1};
        await context.waitForResponse(state);
        assert.equal(state.lastAttemptOutcome.kind,'RESPONSE');
        assert.ok(clock >= 61000);
        assert.ok(inspections > 10);
    });

    await test('Idle prior response without buttons eventually allows next submission', async () => {
        let clock = 1000,localControl=null;
        class FakeDate extends Date {static now(){return clock;}}
        const context=makeContext({
            Date:FakeDate,isRunning:true,
            resolveTargetTab: async () => ({id:33}),
            inspectConversation: async () => ({
                busy:false,conversationHasTurns:true,errorText:null,
                latestAssistantHasContent:true,
                latestAssistantPostResponseAction:false,
                latestAssistantSignature:'done',href:'https://chatgpt.com/c/a'
            }),
            persistState:async next=>{localControl.automationState=JSON.parse(JSON.stringify(next));return true;},
            chrome:{storage:{
               local:{get:async()=>JSON.parse(JSON.stringify(localControl))},
               session:{get:async()=>({skipeonStopRecoveryFenceV1:null})}
            }},
            clearRecovery:()=>{},
            sleep:async ms => {clock+=ms;}
        });
        evaluate(context, waitSafe);
        const state={status:'RUNNING',phase:'READY',runEpoch:'owner',tabId:33,targetUrl:'https://chatgpt.com/c/a',queue:['last'],sendAttempt:0,currentMessage:null};
        localControl={automationState:JSON.parse(JSON.stringify(state)),
            automationRunEpoch:state.runEpoch,automationUserStop:false,
            skipeonStopPriorityIntentV1:null,isRunning:true};
        const window=await context.waitForSafeSubmissionWindow(state);
        assert.equal(window.kind,'ASSISTANT');
        assert.ok(clock >= 61000);
    });

    await test('Regenerate action is not a ChatGPT error, with semantic-role turns', async () => {
        const visible = {width:100,height:20};
        const regenerate = {
            innerText:'Regenerate',textContent:'Regenerate',parentElement:null,
            getAttribute: name => name === 'aria-label' ? 'Regenerate' : '',
            getBoundingClientRect: () => visible
        };
        const turn = {
            innerText:'ChatGPT said: Finished successfully',
            textContent:'ChatGPT said: Finished successfully',
            innerHTML:'<p>Finished successfully</p>',parentElement:null,
            getBoundingClientRect: () => visible,
            querySelectorAll: selector => selector === 'button' ? [regenerate] : [],
            querySelector: () => null
        };
        const main={querySelectorAll: selector => selector === 'button' ? [regenerate] : []};
        const document={
            body:main,
            querySelector: selector => selector === 'main' ? main : null,
            querySelectorAll: selector => selector === '[data-message-author-role="assistant"]'
                ? [turn] : []
        };
        const window={getComputedStyle:()=>({display:'block',visibility:'visible',opacity:'1'})};
        const context=makeContext({
            document,window,location:{href:'https://chatgpt.com/c/a'},
            chrome:{scripting:{executeScript:async ({func,args})=> [{result:await func(...args)}]}}
        });
        evaluate(context,responseObserver);
        const result=await context.observeResponse({tabId:33,assistantCountBefore:0});
        assert.equal(result.ownedTurnExists,true);
        assert.equal(result.postResponseAction,true);
        assert.equal(result.errorText,null);
    });

    await test('54K-character blocked composer resyncs native editor and clicks semantic Submit', async () => {
        const message='X'.repeat(54352);
        const dims={width:100,height:20,top:100};
        let submitted=false, clicks=0, nativeCalls=0, selected=false;
        const input={
            tagName:'DIV',innerText:message,textContent:message,
            parentElement:null,
            focus:()=>{},dispatchEvent:()=>{},
            getBoundingClientRect:()=>dims,
            closest:selector=>selector==='form'?form:null
        };
        const send={
            disabled:false,innerText:'',textContent:'',
            getBoundingClientRect:()=>dims,
            getAttribute:name => name==='data-testid'?'composer-submit-button'
                :name==='type'?'submit':null,
            click:()=>{clicks++;submitted=true;}
        };
        const form={contains:node=>node===send,querySelectorAll:()=>[send]};
        const userTurn={
            innerText:'You said: '+message,
            textContent:'You said: '+message,
            querySelectorAll:()=>[],
            querySelector:()=>null,
            closest:()=>null
        };
        const main={querySelectorAll:selector=>selector==='button'?[send]:[]};
        const document={
            body:main,
            querySelector:selector=>selector==='main'?main:null,
            querySelectorAll:selector=>{
                if(selector==='[data-message-author-role="user"]') {
                    return submitted?[userTurn]:[];
                }
                if(selector==='form div[contenteditable="true"]') return [input];
                if(selector.startsWith('button[data-testid=')) return [send];
                return [];
            },
            createRange:()=>({
                selectNodeContents:()=>{selected=true;},
                collapse:()=>{}
            }),
            execCommand:(_action,_show,chunk)=>{
                assert.ok(chunk.length<=2048);
                nativeCalls++;
                input.innerText=selected?chunk:input.innerText+chunk;
                selected=false;
                return true;
            }
        };
        const window={
            getComputedStyle:()=>({display:'block',visibility:'visible',opacity:'1'}),
            getSelection:()=>({removeAllRanges:()=>{},addRange:()=>{}})
        };
        class SyntheticEvent {constructor(type,options){this.type=type;this.options=options;}}
        const context=makeContext({
            document,window,location:{href:'https://chatgpt.com/c/a'},
            InputEvent:SyntheticEvent,Event:SyntheticEvent,
            chrome:{
                scripting:{executeScript:async ({func,args})=>[{result:await func(...args)}]},
                storage:{local:{get:async()=>({automationUserStop:false})}}
            }
        });
        evaluate(context,between('async function clickOrConfirmSubmission(', 'async function reconcileOrSubmit('));
        const result=await context.clickOrConfirmSubmission({
            tabId:33,currentMessage:message,
            userCountBefore:0,userTurnKeysBefore:[],
            maxUserTurnOrdinalBefore:null,
            recoveryReason:'Send control is temporarily unavailable.'
        });
        assert.equal(result.submitted,true);
        assert.equal(clicks,1);
        assert.equal(nativeCalls,Math.ceil(54352/2048));
        assert.equal(document.execCommand!==undefined,true);
        // The already-acknowledged Stop latch must veto a later second click.
        submitted=false;
        clicks=0;
        context.chrome.storage.local.get=async()=>({automationUserStop:true});
        const stopped=await context.clickOrConfirmSubmission({
            tabId:33,currentMessage:message,
            userCountBefore:0,userTurnKeysBefore:[],
            maxUserTurnOrdinalBefore:null,
            recoveryReason:'Send control is temporarily unavailable.'
        });
        assert.equal(stopped.submitted,false);
        assert.equal(stopped.clicked,false);
        assert.equal(clicks,0);

        context.chrome.storage.local.get=async()=>({
            automationUserStop:false,automationRunEpoch:'new-run'
        });
        const stale=await context.clickOrConfirmSubmission({
            tabId:33,currentMessage:message,
            userCountBefore:0,userTurnKeysBefore:[],
            maxUserTurnOrdinalBefore:null,
            runEpoch:'obsolete-run',
            recoveryReason:'Send control is temporarily unavailable.'
        });
        assert.equal(stale.submitted,false);
        assert.equal(stale.clicked,false);
        assert.equal(clicks,0);
    });

    await test('Durable pre-click write occurs before any injected send attempt', async () => {
        const timeline=[];
        let durableCurrent=null;
        const context=makeContext({
            isRunning:true, normalizeText,
            resolveTargetTab:async()=>({id:33}),
            inspectConversation:async()=>({
                href:'https://chatgpt.com/c/a',
                userCount:2,userTurnKeys:['old-key-1','old-key-2'],
                userTexts:['one','two'],userTurnOrdinals:[],
                busy:false,composerText:''
            }),
            submissionAlreadyObserved:()=>false,
            clickOrConfirmSubmission:async (state,options)=>{
                if (options.prepareOnly===true) return {
                    prepared:true,submitted:false,clicked:false,uncertain:false,
                    preSendStage:'COMPOSER_VERIFIED',
                    diagnosticStages:['TEXT_VERIFIED','COMPOSER_VERIFIED']
                };
                assert.equal(options.verifiedOnly,true);
                timeline.push(['click',state.submissionClickLatchedAt]);
                return {submitted:true,userCount:3,userTurnKey:'new-key'};
            },
            persistState:async state=>{
                timeline.push(['persist',state.submissionClickLatchedAt]);
                durableCurrent=structuredClone(state);
                return true;
            },
            chrome:{storage:{
                local:{get:async()=>({
                    isRunning:true,automationUserStop:false,automationRunEpoch:'owner',
                    automationState:structuredClone(durableCurrent),
                    skipeonStopPriorityIntentV1:null
                })},
                session:{get:async()=>({skipeonStopRecoveryFenceV1:null})}
            }},
            clearRecovery:()=>{},
            notifyPopup:()=>{},
            enterRecovery:async()=>{throw Error('Unexpected recovery');},
            sleep:async()=>{}
        });
        evaluate(context,between('async function reconcileOrSubmit(', 'async function observeResponse('));
        // Extract source-listed physical Send pipeline stages and actual
        // stage receipt writer, not a fixture-owned permissive replacement.
        vm.runInContext(between('const SEND_PIPELINE_STAGE_ALLOWLIST',
            'function recordDevelopmentPageTrace('),context);
        // Extract the actual source-owned two-phase durable intent writer.
        vm.runInContext(between('async function commitPreparedSubmissionIntent(',
            'async function commitSubmissionIntent('),context);
        // Restore the explicitly mocked page boundary after the exact
        // runtime fragment is extracted. The native persistence/owner
        // logic itself remains real and unsuppressed.
        context.clickOrConfirmSubmission=async (s,options)=>{
            if(options.prepareOnly===true)return {
                prepared:true,submitted:false,clicked:false,uncertain:false,
                preSendStage:'COMPOSER_VERIFIED',
                diagnosticStages:['TEXT_VERIFIED','COMPOSER_VERIFIED']
            };
            assert.equal(options.verifiedOnly,true);
            timeline.push(['click',s.submissionClickLatchedAt]);
            return {submitted:true,userCount:3,userTurnKey:'new-key'};
        };
        const state={status:'RUNNING',phase:'SUBMITTING',tabId:33,
            runEpoch:'owner',targetUrl:'https://chatgpt.com/c/a',
            sendAttempt:1,
            queue:['last message'],currentMessage:'last message',
            sourceSequence:['last message'],repeatSequence:['last message'],
            userTurnKeysBefore:['old-key-1','old-key-2'],userCountBefore:2};
        const before=structuredClone(state);
        durableCurrent=structuredClone(state);
        await context.reconcileOrSubmit(state);
        const clickAt=timeline.findIndex(x=>x[0]==='click');
        const intentAt=timeline.findIndex(x=>x[0]==='persist' && x[1]>0);
        assert.ok(intentAt>=0 && intentAt<clickAt);
        assert.equal(state.phase,'WAITING');
        assert.equal(state.submittedUserTurnCommitted,true);

        // Durability must precede an irreversible Send. Refusing the
        // prepared-intent write cannot be interpreted as a pre-click
        // completion and MUST NEVER enter the verified Send boundary.
        const beforeDeniedClicks=timeline.filter(x=>x[0]==='click').length;
        const uncommitted=structuredClone(before);
        const predenialQueue=JSON.stringify(uncommitted.queue);
        context.persistState=async()=>false;
        durableCurrent=structuredClone(uncommitted);
        await context.reconcileOrSubmit(uncommitted);
        assert.equal(timeline.filter(x=>x[0]==='click').length,beforeDeniedClicks);
        assert.equal(JSON.stringify(uncommitted.queue),predenialQueue);
        assert.equal(uncommitted.submittedUserTurnCommitted,undefined);
        assert.equal(uncommitted.submissionClickLatchedAt,undefined);
        assert.notEqual(uncommitted.phase,'WAITING');

        // A physically clicked turn with invalid ownership cannot become
        // a durable user-turn acknowledgement, even if the page claims
        // submitted:true. The original click latch stays armed for review.
        const invalidUserTurnKeys=['fallback-turn-3','old-key-1',''];
        for(const badKey of invalidUserTurnKeys){
            const uncertain=structuredClone(before);
            durableCurrent=structuredClone(uncertain);
            context.persistState=async candidate=>{durableCurrent=structuredClone(candidate);return true;};
            context.clickOrConfirmSubmission=async (s,options)=>{
                if(options.prepareOnly===true)return {
                    prepared:true,submitted:false,clicked:false,uncertain:false,
                    preSendStage:'COMPOSER_VERIFIED',
                    diagnosticStages:['TEXT_VERIFIED','COMPOSER_VERIFIED']
                };
                assert.equal(options.verifiedOnly,true);
                return {submitted:true,userCount:3,userTurnKey:badKey};
            };
            await context.reconcileOrSubmit(uncertain);
            assert.equal(uncertain.phase,'SUBMITTING',
                'unattributed click cannot receive WAITING credit');
            assert.equal(uncertain.submittedUserTurnCommitted,undefined);
            assert.ok(uncertain.submissionClickLatchedAt);
            assert.deepEqual([...uncertain.queue],['last message']);
        }

    });

    await test('Direct duplicate start cannot overwrite a running durable queue',async()=>{
        const ctx=makeContext({
            executionPromise:null,isRunning:false,restoreInFlight:false,startInFlight:false,
            AUTOMATION_STATE_KEY:'automationState',
            AUTOMATION_STOP_KEY:'automationUserStop',
            normalizeChatTargetUrl:v=>v,
            serializedStorageMutation:fn=>fn(),
            chrome:{
                tabs:{get:async()=>({id:33,url:'https://chatgpt.com/c/a'})},
                storage:{local:{
                    get:async()=>({isRunning:true,automationUserStop:false,
                        automationState:{status:'RUNNING',queue:['last']}}),
                    set:async()=>{throw Error('Should not overwrite active run');}
                }}
            }
        });
        evaluate(ctx,between('async function startSequence(', 'async function stopSequence('));
        await assert.rejects(ctx.startSequence({tabId:33,messages:['other']}));
    });

    await test('Large running queue is not stored twice and idle polls are coalesced', async () => {
        const records=[], removed=[];
        // Storage readback must return the last accepted durable state.
        // A fixture returning an empty store cannot qualify coalescing.
        const durable={automationUserStop:false};
        let clock=10000;
        class FakeDate extends Date {static now(){return clock;}}
        const context=makeContext({
            Date:FakeDate,
            storageMutationChain:Promise.resolve(),
            lastStateFingerprint:null,lastStateWrittenAt:0,
            redundantMessageCacheRemoved:false,
            TRANSIENT_STATE_WRITE_INTERVAL_MS:5000,
            AUTOMATION_STATE_KEY:'automationState',
            AUTOMATION_STOP_KEY:'automationUserStop',
            chrome:{storage:{local:{
                get:async()=>durable,
                set:async value=>{
                    records.push(value);
                    Object.assign(durable,JSON.parse(JSON.stringify(value)));
                },
                remove:async value=>{removed.push(value);}
            }}}
        });
        evaluate(context,
            between('function serializedStorageMutation(', 'function durableStateFingerprint('),
            between('function durableStateFingerprint(', 'let offscreenCreating ='));
        const state={status:'RUNNING',phase:'SUBMITTING',queue:['X'.repeat(54352)],
            currentMessage:'X'.repeat(54352),lastProgressAt:10000};
        await context.persistState(state,true);
        await context.persistState(state,true);
        clock+=1000;
        await context.persistState(state,true);
        assert.equal(records.length,1);
        assert.equal(Object.hasOwn(records[0],'messages'),false);
        assert.deepEqual(removed,['messages']);
        clock+=5000;
        await context.persistState(state,true);
        assert.equal(records.length,2);
        await context.persistState({...state,status:'STOPPED'},false);
        assert.equal(records.at(-1).isRunning,false);
        assert.equal(records.at(-1).messages.length,1);
    });

    await test('Virtualized DOM can observe response after the last acknowledged user turn', async () => {
        const makeTurn=(role,contents)=>{
            const node={
                parentElement:null,innerText:contents,textContent:contents,innerHTML:contents,
                getAttribute:attr=>attr==='data-message-author-role'?role:null,
                closest:()=>null,querySelector:()=>null,
                querySelectorAll:()=>[]
            };
            return node;
        };
        const latestUser=makeTurn('user','Follow-up');
        const latestAssistant=makeTurn('assistant','ChatGPT said: Completed follow-up');
        const roles=[latestUser,latestAssistant];
        const doc={
            body:{querySelectorAll:()=>[]},
            querySelector:s=>s==='main'?{querySelectorAll:()=>[]}:null,
            querySelectorAll:s=>{
                if(s==='[data-message-author-role]')return roles;
                if(s==='[data-message-author-role="assistant"]')return [latestAssistant];
                return [];
            }
        };
        const context=makeContext({
            document:doc,location:{href:'https://chatgpt.com/c/a'},
            window:{getComputedStyle:()=>({display:'block',visibility:'visible',opacity:'1'})},
            chrome:{scripting:{executeScript:async ({func,args})=>[{result:await func(...args)}]}}
        });
        evaluate(context,responseObserver);
        const outcome=await context.observeResponse({
            tabId:33,assistantCountBefore:75,
            currentMessage:'Follow-up',submittedUserTurnCommitted:true
        });
        assert.equal(outcome.ownedTurnExists,true);
        assert.equal(outcome.hasContent,true);
    });

    await test('An ambiguous in-flight click remains latched across recovery', async () => {
        let duplicateClicks=0,sleeps=0;
        const context=makeContext({
            __run3815ExactOwnerHarness:true,
            isRunning:true,normalizeText,
            resolveTargetTab:async()=>({id:33}),
            inspectConversation:async()=>({
                userCount:5,userTurnKeys:[],userTurnOrdinals:[],
                userTexts:['one','two','three','four','five'],
                busy:false,composerText:'',errorText:null
            }),
            submissionAlreadyObserved:()=>false,
            clickOrConfirmSubmission:async()=>{duplicateClicks++;return {clicked:true};},
            persistState:async()=>true,
            clearRecovery:()=>{},
            notifyPopup:()=>{},
            enterRecovery:async()=>{throw Error('Unexpected recovery');},
            sleep:async()=>{
                sleeps++;
                state.status='STOPPED';
            }
        });
        evaluate(context,between('async function reconcileOrSubmit(', 'async function observeResponse('));
        const state={status:'RUNNING',phase:'SUBMITTING',tabId:33,
            currentMessage:'last',userCountBefore:5,userTurnKeysBefore:[],
            submissionClickLatchedAt:Date.now()-10000,
            // Test-only: the full canonical owner must exist for source-derived
            // post-persist recovery logic. No application guard is weakened.
            runEpoch:'test-exact-review-owner',queue:['last'],
            sourceSequence:['last'],repeatSequence:['last'],
            targetUrl:'https://chatgpt.com/c/a',sendAttempt:1,
            cyclesCompleted:0,repeatContinuously:false};
        await context.reconcileOrSubmit(state);
        assert.equal(duplicateClicks,0);
        assert.equal(sleeps,1);
        assert.ok(state.submissionClickLatchedAt);
    });

    await test('Durable user stop latch prevents queued state resurrection', async () => {
        const stored=[];
        const context=makeContext({
            storageMutationChain:Promise.resolve(),lastStateFingerprint:null,
            lastStateWrittenAt:0,redundantMessageCacheRemoved:false,
            TRANSIENT_STATE_WRITE_INTERVAL_MS:5000,
            AUTOMATION_STATE_KEY:'automationState',
            AUTOMATION_STOP_KEY:'automationUserStop',
            chrome:{storage:{local:{
                get:async()=>({automationUserStop:true}),
                set:async value=>stored.push(value),
                remove:async()=>{}
            }}}
        });
        evaluate(context,
            between('function serializedStorageMutation(', 'function durableStateFingerprint('),
            between('function durableStateFingerprint(', 'let offscreenCreating ='));
        const state={status:'RUNNING',phase:'WAITING',queue:['remaining']};
        const running=await context.persistState(state,true);
        assert.equal(running,false);
        assert.equal(state.status,'STOPPED');
        assert.equal(stored.length,0,
            'late in-memory worker must not overwrite the durable Stop snapshot');
    });

    await test('Bare Retry UI button is not classified as a terminal chat error', async () => {
        const visible={width:100,height:20};
        const button={
            innerText:'Retry',textContent:'Retry',parentElement:null,
            getAttribute:name=>name==='aria-label'?'Retry':'',
            getBoundingClientRect:()=>visible
        };
        const turn={
            parentElement:null,innerText:'ChatGPT said: Final response',
            textContent:'ChatGPT said: Final response',innerHTML:'response',
            querySelectorAll:selector=>selector==='button'?[button]:[],
            querySelector:()=>null
        };
        const main={querySelectorAll:selector=>selector==='button'?[button]:[]};
        const context=makeContext({
            document:{
                body:main,querySelector:s=>s==='main'?main:null,
                querySelectorAll:s=>s==='[data-message-author-role="assistant"]'?[turn]:[]
            },
            location:{href:'https://chatgpt.com/c/a'},
            window:{getComputedStyle:()=>({display:'block',visibility:'visible',opacity:'1'})},
            chrome:{scripting:{executeScript:async({func,args})=>[{result:await func(...args)}]}}
        });
        evaluate(context,responseObserver);
        const result=await context.observeResponse({tabId:33,assistantCountBefore:0});
        assert.equal(result.errorText,null);
    });

    await test('Fallback conversation-turn identity survives DOM virtualization', async () => {
        const fallbackNode={
            getAttribute:name=>name==='data-content-search-turn-key'
                ? 'fallback-turn-432' : null
        };
        const user={
            innerText:'Last prompt',textContent:'Last prompt',parentElement:null,
            closest:()=>null,
            querySelector:selector=>selector==='[data-content-search-turn-key]'
                ? fallbackNode:null,
            querySelectorAll:()=>[]
        };
        const assistant={innerText:'ChatGPT said: Complete reply',
            textContent:'ChatGPT said: Complete reply',parentElement:null,
            querySelector:()=>null,querySelectorAll:()=>[]};
        const headings=[{innerText:'You said:',parentElement:user},
            {innerText:'ChatGPT said:',parentElement:assistant}];
        const main={querySelectorAll:s=>s==='h4'?headings:[]};
        const context=makeContext({
            document:{
                body:main,querySelector:selector=>selector==='main'?main:null,
                querySelectorAll:selector=>selector==='[data-message-author-role="user"]'
                    ? [user]:(selector==='h4'?headings:[])
            },
            location:{href:'https://chatgpt.com/c/a'},
            window:{getComputedStyle:()=>({display:'block',visibility:'visible',opacity:'1'})},
            chrome:{scripting:{executeScript:async({func,args})=>[{result:await func(...args)}]}}
        });
        evaluate(context,between('async function inspectConversation(', 'async function waitForSafeSubmissionWindow('));
        const snapshot=await context.inspectConversation(33,'Last prompt');
        assert.equal(snapshot.userTurnKeys[0],'fallback-turn-432');
        assert.equal(snapshot.userTurnOrdinals[0],432);
        assert.equal(snapshot.latestTurnRole,'assistant');
        assert.equal(snapshot.latestAssistantHasContent,true);
        const submitContext=makeContext({normalizeText});
        evaluate(submitContext,submitted);
        const state={currentMessage:'Last prompt',
            userTurnKeysBefore:['fallback-turn-431'],
            maxUserTurnOrdinalBefore:431,userCountBefore:1};
        // A positional fallback turn can help track an older rendered page,
        // but it is never a stable physical identity or delivery proof.
        assert.equal(submitContext.submissionAlreadyObserved(state,snapshot),false);
        assert.equal(submitContext.findSubmissionEvidence(state,snapshot),null);
        // Independent positive proof still works with an intact, unique,
        // ordered native keyed baseline and the exact new prompt bytes.
        const keyedBefore={
            currentMessage:'Last prompt',userCountBefore:1,
            userTurnKeysBefore:['native-turn-431'],
            maxUserTurnOrdinalBefore:431
        };
        const keyedAfter={
            userCount:2,
            userTexts:['Prior prompt','Last prompt'],
            userTurnKeys:['native-turn-431','native-turn-432'],
            userTurnOrdinals:[431,432],
            userTurnStableKeys:['native-turn-431','native-turn-432'],
            latestUserTurnKey:'native-turn-432',
            userExactTextVariants:[['Prior prompt'],['Last prompt']]
        };
        assert.equal(submitContext.submissionAlreadyObserved(keyedBefore,keyedAfter),true);
        assert.equal(
            submitContext.findSubmissionEvidence(keyedBefore,keyedAfter).userTurnKey,
            'native-turn-432'
        );
        assert.equal(submitContext.submissionAlreadyObserved(keyedBefore,{
            ...keyedAfter,userTurnKeys:['old-foreign','native-turn-432']
        }),false,'a virtualized/replaced prior native identity cannot acknowledge');
        assert.equal(state.submittedUserTurnKey,undefined,
            'observation must not mutate durable turn identity before verifying chat');
    });

    await test('Simultaneous Starts are serialized before their first awaited operation', async () => {
        let release;
        const pending=new Promise(resolve=>{release=resolve;});
        const context=makeContext({
            executionPromise:null,isRunning:false,restoreInFlight:false,startInFlight:false,
            stopInFlightCount:0,
            normalizeChatTargetUrl:v=>v,
            serializedStorageMutation:async()=>{throw Error('audit-controlled start failure');},
            chrome:{tabs:{get:async()=>{await pending;return {id:33,url:'https://chatgpt.com/c/a'};}}}
        });
        evaluate(context,between('async function startSequence(', 'async function stopSequence('));
        const a=context.startSequence({tabId:33,messages:['first']});
        await assert.rejects(
            context.startSequence({tabId:33,messages:['second']}),
            /already running/
        );
        release();
        await assert.rejects(a,/audit-controlled start failure/);
        assert.equal(context.startInFlight,false);
    });

    await test('Obsolete run cannot overwrite successor even with a late COMPLETED write', async () => {
        const writes=[];
        const context=makeContext({
            storageMutationChain:Promise.resolve(),lastStateFingerprint:null,
            lastStateWrittenAt:0,redundantMessageCacheRemoved:false,
            TRANSIENT_STATE_WRITE_INTERVAL_MS:5000,
            AUTOMATION_STATE_KEY:'automationState',
            AUTOMATION_STOP_KEY:'automationUserStop',
            chrome:{storage:{local:{
                get:async()=>({automationUserStop:false,automationRunEpoch:'new-run'}),
                set:async v=>writes.push(v),
                remove:async()=>{}
            }}}
        });
        evaluate(context,
            between('function serializedStorageMutation(', 'function durableStateFingerprint('),
            between('function durableStateFingerprint(', 'let offscreenCreating ='));
        const state={status:'COMPLETED',phase:'READY',runEpoch:'old-run',queue:[]};
        const accepted=await context.persistState(state,false);
        assert.equal(accepted,false);
        assert.equal(writes.length,0);
    });

    await test('Late completion cannot publish success for a superseded run', async () => {
        let finished=0, bookkeeping=0;
        const context=makeContext({
            isRunning:true,
            persistState:async state=>{state.status='STOPPED';return false;},
            stopHeartbeat:async()=>{bookkeeping++;},
            serializedStorageMutation:async()=>{bookkeeping++;},
            notifyPopup:action=>{if(action==='automationFinished')finished++;},
            clearRecovery:()=>{}
        });
        evaluate(context,queueRunner);
        await context.processQueue({
            status:'RUNNING',phase:'READY',runEpoch:'old-run',queue:[]
        });
        assert.equal(finished,0);
        assert.equal(bookkeeping,0);
    });


    await test('No-action 60-second safe window can establish submission baseline', async () => {
        const snapshot={
            busy:false,latestAssistantSignature:'done',latestAssistantHasContent:true,
            latestAssistantPostResponseAction:false,assistantCount:8,
            userCount:5,userTurnKeys:[],userTurnOrdinals:[],errorText:null,href:'https://chatgpt.com/c/a'
        };
        let saved=null;
        const ctx=makeContext({
            inspectConversation:async()=>snapshot,
            adoptSubmissionIdentityBaseline:state=>{state.submittedUserTurnKey=null;},
            clearRecovery:()=>{},
            persistState:async next=>{saved={...next,queue:[...next.queue]};return true}
        });
        evaluate(ctx,between('async function establishSubmissionBaseline(', 'function adoptSubmissionIdentityBaseline('));
        // Exact postwrite mirror: only after the test's accepted persist.
        ctx.chrome={storage:{
            local:{get:async()=>({isRunning:true,automationUserStop:false,
                automationRunEpoch:'E1',automationState:saved,
                skipeonStopPriorityIntentV1:null})},
            session:{get:async()=>({skipeonStopRecoveryFenceV1:null})}
        }};
        // Source-exact functions: no simplified owner comparator or fingerprint.
        vm.runInContext(source.slice(
            source.indexOf('function durableStateFingerprint('),
            source.indexOf('\n}\n',source.indexOf('function durableStateFingerprint('))+3),ctx);
        vm.runInContext(source.slice(
            source.indexOf('function sameDurableSerializedOwners('),
            source.indexOf('\n}\n',source.indexOf('function sameDurableSerializedOwners('))+3),ctx);
        const state={queue:['last'],status:'RUNNING',runEpoch:'E1',targetUrl:'https://chatgpt.com/c/a',sendAttempt:0,tabId:33};
        const accepted=await ctx.establishSubmissionBaseline(state,{
            kind:'ASSISTANT',signature:'ASSISTANT::done',stableForMs:60000
        });
        assert.equal(accepted,true);
        assert.equal(state.phase,'SUBMITTING');
        assert.equal(state.sendAttempt,1);
        const state2={queue:['last'],status:'RUNNING',runEpoch:'E1',targetUrl:'https://chatgpt.com/c/a',sendAttempt:0,tabId:33};
        const tooEarly=await ctx.establishSubmissionBaseline(state2,{
            kind:'ASSISTANT',signature:'ASSISTANT::done',stableForMs:12000
        });
        assert.equal(tooEarly,false);
    });

    await test('Active response never deletes the matching composer draft', async () => {
        let deleted=false;
        const rect={width:100,height:20,top:50,left:50};
        const input={tagName:'DIV',innerText:'last message',textContent:'last message',
            focus:()=>{},dispatchEvent:()=>{},replaceChildren:()=>{deleted=true;},
            closest:()=>null,getBoundingClientRect:()=>rect};
        const stop={getBoundingClientRect:()=>rect};
        const main={querySelectorAll:s=>s==='button[data-testid="stop-button"]'?[stop]:[]};
        const document={
            body:main,querySelector:s=>s==='main'?main:null,
            querySelectorAll:s=>{
                if(s==='form div[contenteditable="true"]')return [input];
                return [];
            }
        };
        const context=makeContext({
            document,location:{href:'https://chatgpt.com/c/a'},
            window:{getComputedStyle:()=>({display:'block',visibility:'visible',opacity:'1'})},
            chrome:{scripting:{executeScript:async({func,args})=>[{result:await func(...args)}]}}
        });
        evaluate(context,between('async function clickOrConfirmSubmission(', 'async function reconcileOrSubmit('));
        const out=await context.clickOrConfirmSubmission({
            tabId:33,currentMessage:'last message',userCountBefore:0,userTurnKeysBefore:[]
        });
        assert.equal(out.clicked,false);
        assert.equal(input.innerText,'last message');
        assert.equal(deleted,false);
    });

    await test('New run state and epoch are committed in the same storage transaction', async () => {
        const writes=[];
        const localStore={isRunning:false,automationUserStop:true};
        let launched=false;
        const ctx=makeContext({
            executionPromise:null,isRunning:false,restoreInFlight:false,startInFlight:false,
            normalizeChatTargetUrl:v=>v,
            serializedStorageMutation:fn=>fn(),
            durableStateFingerprint:()=> 'fingerprint',
            lastStateFingerprint:null,lastStateWrittenAt:0,
            redundantMessageCacheRemoved:false,
            AUTOMATION_STATE_KEY:'automationState',
            AUTOMATION_STOP_KEY:'automationUserStop',
            AUTOMATION_EPOCH_KEY:'automationRunEpoch',
            startHeartbeat:async()=>{},
            awaitPostRebootQuiescence:async()=>{},
            runState:()=>{launched=true;},
            chrome:{
                tabs:{get:async()=>({id:33,url:'https://chatgpt.com/c/valid'})},
                storage:{local:{
                    get:async()=>({...localStore}),
                    set:async v=>{Object.assign(localStore,v);writes.push(v);}
                }}
            }
        });
        evaluate(ctx,between('async function startSequence(', 'async function stopSequence('));
        await ctx.startSequence({tabId:33,messages:['a','b']});
        assert.equal(writes.length,1);
        assert.equal(writes[0].automationState.runEpoch,writes[0].automationRunEpoch);
        assert.equal(writes[0].automationState.status,'RUNNING');
        assert.equal(writes[0].automationState.queue.length,2);
        assert.equal(writes[0].isRunning,true);
        assert.equal(writes[0].automationUserStop,false);
        // Start acknowledges durable commitment before async launch readiness.
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(launched,true);
    });


    await test('Crash after durable RESPONSE skips a second response wait', async () => {
        let observed=0,finished=0;
        const ctx=makeContext({
            isRunning:true,
            waitForResponse:async()=>{observed++;},
            clearRecovery:()=>{},
            persistState:async()=>true,
            serializedStorageMutation:fn=>fn(),
            stopHeartbeat:async()=>{},
            notifyPopup:action=>{if(action==='automationFinished')finished++;},
            chrome:{storage:{local:{
                get:async()=>({automationRunEpoch:'run-1',reviewStatus:'never',successCount:0}),
                set:async()=>{}
            }}}
        });
        ctx.TextEncoder=TextEncoder;
        ctx.crypto={subtle:webcrypto.subtle,randomUUID:()=> 'test-run-epoch'};
        evaluate(ctx,queueRunner);
        const responseStartedAt=Date.now()-5000;
        const s={
            status:'RUNNING',phase:'WAITING',runEpoch:'run-1',schema:5,
            tabId:33,targetUrl:'https://chatgpt.com/c/a',
            responseStartedAt,sendAttempt:1,submittedUserTurnKey:'physical-user-key-1',
            userTurnKeysBefore:[],
            queue:['already completed'],currentMessage:'already completed',
            repeatSequence:['already completed'],sourceSequence:['already completed'],
            cyclesCompleted:0,cycleReceiptSchema:1,currentCycleVerifiedResponses:0,
            currentCycleUnresolved:0,repeatContinuously:false,
            submittedUserTurnCommitted:true,
            lastAttemptOutcome:{kind:'RESPONSE',signature:'verified',
                runEpoch:'run-1',sourceTabId:33,targetUrl:'https://chatgpt.com/c/a',
                responseStartedAt,observedAt:Date.now()-1000,sendAttempt:1,
                submittedUserTurnKey:'physical-user-key-1'}
        };
        assert.equal(ctx.terminalOutcomeMatchesOccurrence(s,s.lastAttemptOutcome),true);
        // A restored terminal marker must not credit any foreign physical Send.
        const forgedSnapshots=[
            {...s,sendAttempt:0},
            {...s,submittedUserTurnKey:'fallback-turn-forged'},
            {...s,userTurnKeysBefore:['physical-user-key-1']},
            {...s,runEpoch:'foreign-epoch'},
            {...s,tabId:91},
            {...s,targetUrl:'https://chatgpt.com/c/foreign'},
            {...s,responseStartedAt:s.responseStartedAt+100},
            {...s,lastAttemptOutcome:{...s.lastAttemptOutcome,submittedUserTurnKey:'foreign-key'}},
            {...s,lastAttemptOutcome:{...s.lastAttemptOutcome,observedAt:Date.now()+30000}},
            {...s,lastAttemptOutcome:{...s.lastAttemptOutcome,kind:'ERROR'}}
        ];
        for (const forged of forgedSnapshots)
            assert.equal(ctx.terminalOutcomeMatchesOccurrence(forged,forged.lastAttemptOutcome),false);
        await ctx.processQueue(s);
        assert.equal(observed,0);
        assert.equal(s.queue.length,0);
        assert.equal(s.status,'COMPLETED');
        assert.equal(s.submittedUserTurnCommitted,false);
        assert.equal(finished,1);
    });

    await test('New item cannot inherit previous item completion evidence', async () => {
        const snap={busy:false,userCount:2,userTurnKeys:[],userTurnOrdinals:[],
            assistantCount:2,latestAssistantSignature:'done',
            latestAssistantHasContent:true,
            latestAssistantPostResponseAction:true,errorText:null,
            href:'https://chatgpt.com/c/a'};
        let saved=null;
        const ctx=makeContext({
            inspectConversation:async()=>snap,
            adoptSubmissionIdentityBaseline:()=>{},
            clearRecovery:()=>{},
            persistState:async next=>{saved={...next,queue:[...next.queue]};return true}
        });
        evaluate(ctx,between('async function establishSubmissionBaseline(', 'function adoptSubmissionIdentityBaseline('));
        // Faithful durable local/session proof and exact source comparators.
        ctx.chrome={storage:{
            local:{get:async()=>({isRunning:true,automationUserStop:false,
                automationRunEpoch:'E1',automationState:saved,
                skipeonStopPriorityIntentV1:null})},
            session:{get:async()=>({skipeonStopRecoveryFenceV1:null})}
        }};
        vm.runInContext(source.slice(
            source.indexOf('function durableStateFingerprint('),
            source.indexOf('\n}\n',source.indexOf('function durableStateFingerprint('))+3),ctx);
        vm.runInContext(source.slice(
            source.indexOf('function sameDurableSerializedOwners('),
            source.indexOf('\n}\n',source.indexOf('function sameDurableSerializedOwners('))+3),ctx);
        const s={status:'RUNNING',runEpoch:'E1',targetUrl:'https://chatgpt.com/c/a',queue:['next'],sendAttempt:1,
            lastAttemptOutcome:{kind:'RESPONSE',signature:'prior'}};
        const ok=await ctx.establishSubmissionBaseline(s,{
            kind:'ASSISTANT',signature:'ASSISTANT::done'
        });
        assert.equal(ok,true);
        assert.equal(s.lastAttemptOutcome,null);
        assert.equal(s.currentMessage,'next');
    });

    await test('Stop during delayed Start aborts without changing persisted queue', async () => {
        let release;
        const pending=new Promise(done=>{release=done;});
        const writes=[];
        const ctx=makeContext({
            executionPromise:null,isRunning:false,restoreInFlight:false,startInFlight:false,
            normalizeChatTargetUrl:v=>v,
            serializedStorageMutation:fn=>fn(),
            chrome:{
                tabs:{get:async()=>{await pending;return {id:33,url:'https://chatgpt.com/c/a'};}},
                storage:{local:{get:async()=>({isRunning:false}),set:async v=>writes.push(v)}}
            }
        });
        evaluate(ctx,between('async function startSequence(', 'async function stopSequence('));
        const underway=ctx.startSequence({tabId:33,messages:['new']});
        ctx.stopRequestRevision=1;
        release();
        await assert.rejects(underway,/cancelled by a concurrent Stop/);
        assert.equal(writes.length,0);
    });


    await test('Unacknowledged blank-composer click is durably deferred and cannot loop',async()=>{
        let clicks=0,inspects=0,writes=0;
        const ctx=makeContext({
            isRunning:true,normalizeText,
            resolveTargetTab:async()=>({id:33}),
            inspectConversation:async()=>{inspects++;return {
                userCount:5,userTurnKeys:[],userTurnOrdinals:[],
                userTexts:['a','b','c','d','e'],
                busy:false,composerText:'',errorText:null
            };},
            submissionAlreadyObserved:()=>false,
            clickOrConfirmSubmission:async()=>{clicks++;return {submitted:true};},
            persistState:async()=>{writes++;return true;},
            notifyPopup:()=>{},
            sleep:async()=>{}
        });
        evaluate(ctx,between('async function deferUnconfirmedSubmission(', 'async function reconcileOrSubmit('),
            between('async function reconcileOrSubmit(', 'async function observeResponse('));
        const state={status:'RUNNING',phase:'SUBMITTING',tabId:33,
            userCountBefore:5,userTurnKeysBefore:[],
            queue:['last','next'],currentMessage:'last',
            submissionClickLatchedAt:Date.now()-70000};
        await ctx.reconcileOrSubmit(state);
        assert.equal(clicks,0);
        assert.ok(inspects>=2);
        assert.equal(state.status,'RUNNING');
        assert.equal(state.queue.length,1);
        assert.equal(state.queue[0],'next');
        assert.equal(state.unresolvedSubmissions.length,1);
        assert.equal(state.unresolvedSubmissions[0].message,'last');
        assert.equal(state.unresolvedSubmissions[0].replayAllowed,false);
        assert.equal(state.phase,'READY');
        assert.ok(writes>0);
    });

    await test('Confirmed terminal ChatGPT error is recorded as unresolved without replay',async()=>{
        let deferred=0;
        const ctx=makeContext({
            isRunning:true,
            waitForResponse:async(s)=>{s.lastAttemptOutcome={
                kind:'ERROR',text:'Task failed',runEpoch:s.runEpoch,
                sourceTabId:s.tabId,targetUrl:s.targetUrl,
                responseStartedAt:s.responseStartedAt,observedAt:Date.now()-1000,
                sendAttempt:s.sendAttempt,submittedUserTurnKey:s.submittedUserTurnKey
            };},
            deferUnconfirmedSubmission:async(s,k)=>{
                deferred++;s.unresolvedSubmissions=[{message:s.queue[0],kind:k}];
                s.queue.shift();s.status='STOPPED';return true;
            }
        });
        evaluate(ctx,queueRunner);
        const responseStartedAt=Date.now()-5000;
        const s={status:'RUNNING',phase:'WAITING',
            runEpoch:'run-error',tabId:33,targetUrl:'https://chatgpt.com/c/a',
            responseStartedAt,sendAttempt:1,submittedUserTurnKey:'physical-error-turn',
            userTurnKeysBefore:[],currentMessage:'may have side effects',
            queue:['may have side effects','next'],submittedUserTurnCommitted:true};
        const exactErrorProof={
            kind:'ERROR',runEpoch:s.runEpoch,sourceTabId:s.tabId,
            targetUrl:s.targetUrl,responseStartedAt:s.responseStartedAt,
            observedAt:Date.now()-1000,sendAttempt:s.sendAttempt,
            submittedUserTurnKey:s.submittedUserTurnKey
        };
        assert.equal(ctx.terminalOutcomeMatchesOccurrence(s,exactErrorProof,'ERROR'),true);
        const foreignErrors=[
            {...s,tabId:99},
            {...s,runEpoch:'foreign-run'},
            {...s,targetUrl:'https://chatgpt.com/c/foreign'},
            {...s,sendAttempt:0},
            {...s,submittedUserTurnKey:'fallback-turn-lying'},
            {...s,userTurnKeysBefore:['physical-error-turn']},
            {...s,responseStartedAt:s.responseStartedAt+100},
            {...s,submittedUserTurnKey:'another-turn'},
            {...s,lastAttemptOutcome:exactErrorProof,
                submittedUserTurnKey:'physical-error-turn',sendAttempt:2}
        ];
        for (const foreign of foreignErrors)
            assert.equal(ctx.terminalOutcomeMatchesOccurrence(foreign,exactErrorProof,'ERROR'),false);
        assert.equal(ctx.terminalOutcomeMatchesOccurrence(s,{
            ...exactErrorProof,observedAt:Date.now()+30000},'ERROR'),false);
        await ctx.processQueue(s);
        assert.equal(deferred,1);
        assert.equal(s.queue[0],'next');
        assert.equal(s.unresolvedSubmissions[0].kind,'SUBMITTED_TURN_TERMINAL_ERROR');
    });

    await test('Idle response deadline archives only the committed prompt without stopping or replaying', async () => {
        let observations=0,archived=0,clicks=0;
        class FakeDate extends Date{static now(){return 50*60*1000;}}
        const ctx=makeContext({
            Date:FakeDate,isRunning:true,
            resolveTargetTab:async()=>({id:33}),
            observeResponse:async()=>{observations++;return {
                busy:false,ownedTurnExists:false,ownedTurnIsLatest:false,
                hasContent:false,signature:'',errorText:null,
                foreignUserTurn:false,href:'https://chatgpt.com/c/a'
            };},
            reconcileObservedChatTarget:()=>true,
            // Exercise the real canonical queue-advance implementation.
            notifyPopup:()=>{},
            persistState:async(state)=>{
                if(state.phase==='READY' && state.queue[0]==='next') archived++;
                return true;
            },
            requireManualReview:async()=>{throw Error('Must not stop or request review');},
            clickOrConfirmSubmission:async()=>{clicks++;},
            enterRecovery:async()=>{throw Error('Unexpected recovery');},
            sleep:async()=>{}
        });
        evaluate(ctx,waitResponse);
        const state={status:'RUNNING',phase:'WAITING',tabId:33,
            queue:['committed','next'],currentMessage:'committed',
            responseStartedAt:1000};
        await ctx.waitForResponse(state);
        assert.equal(observations,2);
        assert.equal(archived,1);
        assert.equal(clicks,0);
        assert.equal(state.status,'RUNNING');
        assert.equal(state.phase,'READY');
        assert.equal(state.queue[0],'next');
        assert.equal(state.unresolvedSubmissions[0].message,'committed');
    });

    await test('An old error banner cannot override a completed new assistant response', async () => {
        let now=100000, observations=0,terminals=0,kind=null;
        class Clock extends Date{static now(){return now;}}
        const old='Message delivery timed out. Please try again.';
        const ctx=makeContext({
            Date:Clock,isRunning:true,
            resolveTargetTab:async()=>({id:33}),
            observeResponse:async()=>{observations++;return {
                busy:false,foreignUserTurn:false,ownedTurnExists:true,
                ownedTurnIsLatest:true,hasContent:true,
                signature:'new-answer',postResponseAction:true,
                errorText:old,href:'https://chatgpt.com/c/a'
            };},
            reconcileObservedChatTarget:()=>true,
            persistState:async candidate=>{
                if(candidate.lastAttemptOutcome?.kind==='RESPONSE'){
                    terminals++;kind='RESPONSE';
                }
                return true;
            },
            clearRecovery:()=>{},
            sleep:async()=>{now+=6000;if(now>200000)throw Error('Timeout loop');}
        });
        evaluate(ctx,waitResponse);
        const state={status:'RUNNING',phase:'WAITING',tabId:33,
            queue:['answered','next'],currentMessage:'answered',
            responseStartedAt:99000,errorTextBefore:old,
            responseBusySeen:true};
        await ctx.waitForResponse(state);
        assert.equal(terminals,1,'observations='+observations+' now='+now+' worker='+ctx.isRunning+' recovery='+state.recoveryReason);
        assert.equal(kind,'RESPONSE');
        assert.ok(observations>=3);
        assert.deepEqual([...state.queue],['answered','next']);
    });

    await test('A newly changed error during final response verification is not accepted as success', async () => {
        let now=100000, observations=0,kind=null;
        class Clock extends Date{static now(){return now;}}
        const ctx=makeContext({
            Date:Clock,isRunning:true,
            resolveTargetTab:async()=>({id:33}),
            observeResponse:async()=>{observations++;return {
                busy:false,foreignUserTurn:false,ownedTurnExists:true,
                ownedTurnIsLatest:true,hasContent:true,
                signature:'response',postResponseAction:true,
                errorText:observations<4?'Earlier error':'New failure',
                errorSignature:'error-'+(observations<4?'old':'new'),
                href:'https://chatgpt.com/c/a'
            };},
            reconcileObservedChatTarget:()=>true,
            persistState:async candidate=>{
                if(candidate.lastAttemptOutcome?.kind==='ERROR')kind='ERROR';
                if(candidate.lastAttemptOutcome?.kind==='RESPONSE')kind='RESPONSE';
                return true;
            },
            clearRecovery:()=>{},
            sleep:async()=>{now+=6000;if(now>200000)throw Error('Timeout loop');}
        });
        evaluate(ctx,waitResponse);
        const state={status:'RUNNING',phase:'WAITING',tabId:33,
            queue:['answered?','next'],currentMessage:'answered?',
            responseStartedAt:99000,errorTextBefore:'Earlier error'};
        await ctx.waitForResponse(state);
        assert.equal(kind,'ERROR','observations='+observations+' now='+now+' worker='+ctx.isRunning+' recovery='+state.recoveryReason);
        assert.ok(observations>=5);
    });

    await test('Rejected WAITING first-Send URL adoption keeps prior canonical target',async()=>{
        const state={
            status:'RUNNING',phase:'WAITING',tabId:44,
            targetUrl:'https://chatgpt.com/',
            queue:['committed','next'],currentMessage:'committed',
            submittedUserTurnCommitted:true,responseStartedAt:Date.now()-2000
        };
        let writes=0,recoveries=0;
        const ctx=makeContext({
            __strictObservedTarget:true,isRunning:true,
            resolveTargetTab:async()=>({id:44}),
            observeResponse:async()=>({
                href:'https://chatgpt.com/c/promoted',busy:false,
                ownedTurnExists:true,ownedTurnIsLatest:true,
                hasContent:true,signature:'answer',errorText:null
            }),
            persistState:async candidate=>{
                writes++;
                assert.equal(candidate.targetUrl,
                    'https://chatgpt.com/c/promoted');
                assert.equal(state.targetUrl,'https://chatgpt.com/');
                throw Error('response target adoption refused');
            },
            enterRecovery:async s=>{
                recoveries++;
                assert.equal(s.targetUrl,'https://chatgpt.com/');
                s.status='STOPPED';return false;
            },
            sleep:async()=>{}
        });
        evaluate(ctx,waitResponse);
        await ctx.waitForResponse(state);
        assert.equal(writes,1);
        assert.equal(recoveries,1);
        assert.equal(state.targetUrl,'https://chatgpt.com/');
        assert.equal(state.phase,'WAITING');
        assert.deepEqual([...state.queue],['committed','next']);
    });

    await test('Persistent pre-send error banner cannot trap idle WAITING past deadline', async () => {
        let observed=0,archived=0;
        class FakeDate extends Date{static now(){return 50*60*1000;}}
        const old='Message delivery timed out. Please try again.';
        const ctx=makeContext({
            Date:FakeDate,isRunning:true,
            resolveTargetTab:async()=>({id:33}),
            observeResponse:async()=>{observed++;return {
                busy:false,ownedTurnExists:false,ownedTurnIsLatest:false,
                hasContent:false,errorText:old,
                href:'https://chatgpt.com/c/a'
            };},
            reconcileObservedChatTarget:()=>true,
            persistState:async candidate=>{
                if(candidate.phase==='READY') archived++;
                return true;
            },
            notifyPopup:()=>{},
            sleep:async()=>{}
        });
        evaluate(ctx,waitResponse);
        const state={status:'RUNNING',phase:'WAITING',tabId:33,
            queue:['sent with old banner','next'],
            currentMessage:'sent with old banner',
            errorTextBefore:old,responseStartedAt:1000};
        await ctx.waitForResponse(state);
        assert.equal(observed,2);
        assert.equal(archived,1);
        assert.equal(state.status,'RUNNING');
        assert.equal(state.queue[0],'next');
        assert.equal(state.unresolvedSubmissions[0].kind,'RESPONSE_UNOBSERVABLE_TIMEOUT');
    });

    await test('Late response on idle-deadline confirmation prevents archival', async () => {
        let observations=0,archived=0;
        class FakeDate extends Date{static now(){return 50*60*1000;}}
        const ctx=makeContext({
            Date:FakeDate,isRunning:true,
            resolveTargetTab:async()=>({id:33}),
            observeResponse:async()=> {
                observations++;
                return {href:'https://chatgpt.com/c/a',
                    ownedTurnExists:observations===2,
                    ownedTurnIsLatest:true,
                    hasContent:observations===2,
                    busy:observations===2,errorText:null};
            },
            reconcileObservedChatTarget:()=>true,
            commitNextQueuedOccurrence:async()=>{archived++;},
            persistState:async()=>true,
            sleep:async()=>{if(observations>=2) throw Error('Probe finished');}
        });
        evaluate(ctx,waitResponse);
        const state={status:'RUNNING',phase:'WAITING',tabId:33,
            queue:['committed','next'],responseStartedAt:1000};
        await assert.rejects(ctx.waitForResponse(state),/Probe finished/);
        assert.equal(archived,0);
        assert.deepEqual([...state.queue],['committed','next']);
    });


    await test('Unrelated manual user turn cannot acknowledge queued prompt', async () => {
        let reviewed=0,clicked=0;
        const ctx=makeContext({
            isRunning:true,normalizeText,
            resolveTargetTab:async()=>({id:33}),
            inspectConversation:async()=>({
                userCount:6,userTurnKeys:[],userTurnOrdinals:[],
                userTexts:['1','2','3','4','5','Different manual message'],
                busy:false,composerText:'',errorText:null
            }),
            submissionAlreadyObserved:()=>false,
            clickOrConfirmSubmission:async()=>{clicked++;},
            persistState:async()=>true,
            requireManualReview:async(state,reason,kind)=>{
                state.status='ATTENTION_REQUIRED';
                state.lastAttemptOutcome={kind};reviewed++;
            },
            sleep:async()=>{throw Error('Unexpected retry');}
        });
        evaluate(ctx,between('async function reconcileOrSubmit(', 'async function observeResponse('));
        const state={status:'RUNNING',phase:'SUBMITTING',tabId:33,
            userCountBefore:5,currentMessage:'Queued command',
            userTurnKeysBefore:[],submissionClickLatchedAt:Date.now()-12000};
        await ctx.reconcileOrSubmit(state);
        assert.equal(reviewed,1);
        assert.equal(clicked,0);
        assert.equal(state.submittedUserTurnCommitted,undefined);
        assert.equal(state.lastAttemptOutcome.kind,'UNRELATED_USER_TURN');
    });

    await test('Missing terminal assistant response is preserved in unresolved ledger',async()=>{
        let deferred=0;
        const ctx=makeContext({
            isRunning:true,
            waitForResponse:async()=>{},
            deferUnconfirmedSubmission:async(s,k)=>{
                deferred++;s.unresolvedSubmissions=[{message:s.queue[0],kind:k}];
                s.queue.shift();s.status='STOPPED';return true;
            }
        });
        evaluate(ctx,queueRunner);
        const s={status:'RUNNING',phase:'WAITING',
            submittedUserTurnCommitted:true,queue:['do not lose','next']};
        await ctx.processQueue(s);
        assert.equal(deferred,1);
        assert.equal(s.queue.length,1);
        assert.equal(s.unresolvedSubmissions[0].message,'do not lose');
        assert.equal(s.unresolvedSubmissions[0].kind,'UNCONFIRMED_RESPONSE_OUTCOME');
    });

    await test('Lost-tab rebind requires exact durable physical tab ID, never URL uniqueness', async () => {
        const tabs=[
            {id:7,url:'https://chatgpt.com/c/one'},
            {id:8,url:'https://chatgpt.com/c/one'}
        ];
        const ctx=makeContext({
            normalizeChatTargetUrl:v=>v ? v.replace(/\/$/,'') : null,
            chrome:{tabs:{query:async()=>tabs}}
        });
        evaluate(ctx,between('async function findTargetChatTab(', 'async function reconcileTargetTabBindingFromStorage('));
        const targetUrl='https://chatgpt.com/c/one';
        assert.equal(await ctx.findTargetChatTab({targetUrl}),null,
            'same URL is not sufficient without the durable tab ID');
        assert.equal((await ctx.findTargetChatTab({targetUrl,tabId:7})).id,7);
        assert.equal((await ctx.findTargetChatTab({targetUrl,tabId:8})).id,8);
        tabs.pop();
        assert.equal(await ctx.findTargetChatTab({targetUrl,tabId:8}),null,
            'do not rebind another identical-URL tab when the owned ID was lost');
        assert.equal((await ctx.findTargetChatTab({targetUrl,tabId:7})).id,7);
        assert.equal(await ctx.findTargetChatTab({targetUrl:'https://chatgpt.com/',tabId:7}),null);
        assert.equal(await ctx.findTargetChatTab({targetUrl:null,tabId:7}),null);
        assert.equal((await ctx.findTargetChatTab({targetUrl,tabId:7,
            runEpoch:'different'})).id,7,
            'this pure locator only filters tab identity; durable epoch is checked by caller');
    });


    await test('Recovery helper cannot resurrect manual-review status', async () => {
        let persisted=0;
        const ctx=makeContext({
            persistState:async()=>{persisted++; return true;},
            sleep:async()=>{throw Error('Recovery should not sleep');},
            notifyPopup:()=>{}
        });
        evaluate(ctx,between('async function enterRecovery(', 'function clearRecovery('));
        for(const status of ['ATTENTION_REQUIRED','STOPPED','COMPLETED']){
            const state={status,phase:'REVIEW_REQUIRED',recoveryAttempt:5};
            const result=await ctx.enterRecovery(state,'Surprise async failure');
            assert.equal(result,false);
            assert.equal(state.status,status);
        }
        assert.equal(persisted,0);
    });

    await test('Unreturned injection result never clears possible send intent', async () => {
        let reviews=0;
        const ctx=makeContext({
            isRunning:true,
            normalizeText,
            resolveTargetTab:async()=>({id:33}),
            inspectConversation:async()=>({
                href:'https://chatgpt.com/c/a',
                userCount:0,userTurnKeys:[],userTurnOrdinals:[],
                userTexts:[],composerText:'',busy:false,errorText:null
            }),
            submissionAlreadyObserved:()=>false,
            clickOrConfirmSubmission:async()=>({
                submitted:false,clicked:null,uncertain:true,reason:'No submission result was returned'
            }),
            persistState:async()=>true,
            requireManualReview:async(state,reason,kind)=>{
                reviews++;state.status='ATTENTION_REQUIRED';
                state.lastAttemptOutcome={kind};
            },
            enterRecovery:async()=>{throw Error('Should not retry');},
            sleep:async()=>{throw Error('Should not repeat');}
        });
        evaluate(ctx,between('async function reconcileOrSubmit(', 'async function observeResponse('));
        vm.runInContext(between('const SEND_PIPELINE_STAGE_ALLOWLIST',
            'function recordDevelopmentPageTrace('),ctx);
        vm.runInContext(between('async function commitPreparedSubmissionIntent(',
            'async function commitSubmissionIntent('),ctx);
        // The contemporary worker separates composer preparation from its
        // durable physical-Send attempt. Only the latter may return UNKNOWN.
        ctx.clickOrConfirmSubmission=async (state,options)=>{
            if(options.prepareOnly===true)return {
                prepared:true,submitted:false,clicked:false,uncertain:false,
                preSendStage:'COMPOSER_VERIFIED',
                diagnosticStages:['TEXT_VERIFIED','COMPOSER_VERIFIED']
            };
            assert.equal(options.verifiedOnly,true);
            return {submitted:false,clicked:null,uncertain:true,
                reason:'No submission result was returned'};
        };
        const state={status:'RUNNING',phase:'SUBMITTING',
            runEpoch:'owner',targetUrl:'https://chatgpt.com/c/a',
            sourceSequence:['P'],repeatSequence:['P'],sendAttempt:1,
            queue:['P'],currentMessage:'P',tabId:33,userCountBefore:0,userTurnKeysBefore:[]};
        await ctx.reconcileOrSubmit(state);
        assert.equal(reviews,1);
        assert.equal(state.lastAttemptOutcome.kind,'UNKNOWN_INJECTION_RESULT');
        assert.ok(state.submissionClickLatchedAt);

        // Rejected pre-click durable state may NEVER grant dispatch.
        // The original queue and user-turn ownership remain unchanged.
        const preClick={
            status:'RUNNING',phase:'SUBMITTING',runEpoch:'owner',
            targetUrl:'https://chatgpt.com/c/a',
            sourceSequence:['P'],repeatSequence:['P'],sendAttempt:1,
            queue:['P'],currentMessage:'P',tabId:33,
            userCountBefore:0,userTurnKeysBefore:[]
        };
        const originalOwner=structuredClone(preClick);
        let physicalDispatches=0;
        ctx.persistState=async()=>false;
        ctx.clickOrConfirmSubmission=async(s,options)=>{
            if(options.prepareOnly===true)return {
                prepared:true,submitted:false,clicked:false,uncertain:false,
                preSendStage:'COMPOSER_VERIFIED',
                diagnosticStages:['TEXT_VERIFIED','COMPOSER_VERIFIED']
            };
            physicalDispatches++;
            throw Error('physical Send must not follow rejected intent');
        };
        await ctx.reconcileOrSubmit(preClick);
        assert.equal(physicalDispatches,0);
        assert.equal(preClick.submissionClickLatchedAt,undefined);
        assert.equal(preClick.submittedUserTurnCommitted,undefined);
        assert.deepEqual([...preClick.queue],originalOwner.queue);
        assert.equal(reviews,1);

        // An apparent prepared result without an independently verified
        // composer/intent stage must also remain non-dispatchable.
        const missingStage=structuredClone(originalOwner);
        ctx.persistState=async()=>true;
        ctx.clickOrConfirmSubmission=async(s,options)=>{
            if(options.prepareOnly===true)return {
                prepared:true,submitted:false,clicked:false,uncertain:false,
                preSendStage:'COMPOSER_VERIFIED',diagnosticStages:[]
            };
            physicalDispatches++;
            throw Error('physical Send must not follow missing stage');
        };
        await ctx.reconcileOrSubmit(missingStage);
        assert.equal(physicalDispatches,0);
        assert.equal(missingStage.submittedUserTurnCommitted,undefined);
        assert.equal(missingStage.submissionClickLatchedAt,undefined);
        assert.deepEqual([...missingStage.queue],originalOwner.queue);
        assert.equal(reviews,1);

    });


    await test('Watchdog cannot overwrite progress while live controller owns the queue', async () => {
        let reads=0,writes=0;
        const ctx=makeContext({
            isRunning:true,executionPromise:Promise.resolve(),startInFlight:false,
            serializedStorageMutation:fn=>fn(),
            normalizeChatTargetUrl:v=>v,
            AUTOMATION_STATE_KEY:'automationState',
            AUTOMATION_STOP_KEY:'automationUserStop',
            chrome:{
                storage:{local:{
                    get:async()=>{reads++;return {};},
                    set:async()=>{writes++;}
                }},
                tabs:{get:async()=>({id:3,url:'https://chatgpt.com/c/new'})}
            }
        });
        evaluate(ctx,between('async function reconcileTargetTabBindingFromStorage(', 'chrome.runtime.onMessage.addListener('));
        assert.equal(await ctx.reconcileTargetTabBindingFromStorage(),null);
        assert.equal(reads,0);
        assert.equal(writes,0);
    });

    await test('Watchdog rebinding discards snapshot if controller takes ownership mid-read', async () => {
        let release;
        const delayed=new Promise(resolve=>{release=resolve;});
        let writes=0;
        const ctx=makeContext({
            isRunning:false,executionPromise:null,startInFlight:false,
            serializedStorageMutation:fn=>fn(),
            normalizeChatTargetUrl:v=>v,
            AUTOMATION_STATE_KEY:'automationState',
            AUTOMATION_STOP_KEY:'automationUserStop',
            lastStateFingerprint:'old',lastStateWrittenAt:20,
            chrome:{
                storage:{local:{
                    get:async()=>({
                        automationUserStop:false,automationRunEpoch:'r',
                        isRunning:true,automationState:{
                            runEpoch:'r',status:'RUNNING',
                            tabId:3,targetUrl:'https://chatgpt.com/c/old',
                            queue:['must not rewind']
                        }
                    }),
                    set:async()=>{writes++;}
                }},
                tabs:{get:async()=>{await delayed;return {id:3,url:'https://chatgpt.com/c/new'};}}
            },
            findTargetChatTab:async()=>({id:4,url:'https://chatgpt.com/c/old'})
        });
        evaluate(ctx,between('async function reconcileTargetTabBindingFromStorage(', 'chrome.runtime.onMessage.addListener('));
        const pending=ctx.reconcileTargetTabBindingFromStorage();
        await Promise.resolve();
        ctx.isRunning=true;
        release();
        assert.equal(await pending,null);
        assert.equal(writes,0);
    });


    await test('Stopped uncertain queue resumes via archive with no approval flag',async()=>{
        // Historical case 43: a new explicit Start never continues the
        // previously stopped possible Send. It must also preserve a
        // diagnostic-only, non-replayable predecessor receipt.
        const selected=['explicit fresh prompt','another fresh prompt'];
        const store={isRunning:false,automationUserStop:true,
            automationState:{status:'STOPPED',phase:'STOPPED',
                requiresReview:true,queue:['maybe sent','previous pending'],
                currentMessage:'maybe sent',submissionClickLatchedAt:4321,
                sendAttempt:1,lastAttemptOutcome:{kind:'STOPPED_IN_FLIGHT'},
                runEpoch:'stopped',targetUrl:'https://chatgpt.com/c/a',tabId:33}
        };
        let writes=0;
        const ctx=makeContext({
            executionPromise:null,isRunning:false,restoreInFlight:false,startInFlight:false,
            durableStateFingerprint:()=> 'v',lastStateWrittenAt:0,lastStateFingerprint:null,
            redundantMessageCacheRemoved:false,normalizeChatTargetUrl:v=>v,
            serializedStorageMutation:fn=>fn(),startHeartbeat:async()=>{},
            awaitPostRebootQuiescence:async()=>true,runState:()=>{},
            AUTOMATION_STATE_KEY:'automationState',AUTOMATION_STOP_KEY:'automationUserStop',
            AUTOMATION_EPOCH_KEY:'automationRunEpoch',
            chrome:{tabs:{get:async()=>({id:33,url:'https://chatgpt.com/c/a'})},
                storage:{local:{get:async()=>store,set:async v=>{writes++;Object.assign(store,v);}}}}
        });
        evaluate(ctx,between('async function startSequence(', 'async function stopSequence('));
        assert.equal(await ctx.startSequence({tabId:33,messages:selected,repeatContinuously:false}),undefined);
        assert.equal(writes,1);
        assert.equal(store.automationState.status,'RUNNING');
        assert.equal(store.automationState.phase,'READY');
        assert.equal(store.automationState.runEpoch,'test-run-epoch');
        assert.equal(store.automationRunEpoch,'test-run-epoch');
        assert.equal(store.automationUserStop,false);
        assert.deepEqual([...store.automationState.queue],selected);
        assert.deepEqual([...store.automationState.sourceSequence],selected);
        assert.deepEqual([...store.automationState.repeatSequence],selected);
        assert.equal(store.automationState.unresolvedSubmissions.length,0);
        assert.equal(store.automationSupersededRuns.length,0);
        const history=store.skipeonStoppedUncertainReceiptsV1;
        assert.equal(history.length,1);
        assert.equal(history[0].runEpoch,'stopped');
        assert.equal(history[0].reason,'MANUAL_START_REPLACED_PREDECESSOR');
        assert.equal(history[0].possibleSubmission,true);
        assert.equal(history[0].replayAllowed,false);
    });

        await test('Review-required flag survives explicit Stop on an uncertain item', async () => {
        let saved;
        const stored={automationState:{status:'ATTENTION_REQUIRED',
            requiresReview:true,queue:['uncertain'],sourceSequence:['uncertain'],
            lastAttemptOutcome:{kind:'UNKNOWN_INJECTION_RESULT'}}};
        const ctx=makeContext({
            isRunning:true,lockedTabId:33,stopRequestRevision:0,
            storageMutationChain:Promise.resolve(),
            AUTOMATION_STATE_KEY:'automationState',
            AUTOMATION_STOP_KEY:'automationUserStop',
            AUTOMATION_EPOCH_KEY:'automationRunEpoch',
            serializedStorageMutation:fn=>fn(),
            chrome:{storage:{local:{
                get:async keys=>typeof keys==='string'
                    ? {[keys]:stored[keys]} : Array.isArray(keys)
                    ? Object.fromEntries(keys.map(k=>[k,stored[k]]))
                    : {...stored},
                set:async values=>{Object.assign(stored,values);
                    if(values.automationState?.status==='STOPPED')saved=values;}
            }}},
            stopHeartbeat:async()=>{},
            notifyPopup:()=>{}
        });
        evaluate(ctx,between('async function stopSequence(', 'function ensureExecution('));
        await ctx.stopSequence();
        // The stopped record is inert and its independently read-back
        // historical possible-Send evidence survives, but no Send is authorized.
        assert.equal(stored.automationUserStop,true);
        assert.equal(stored.automationRunEpoch,null);
        assert.equal(stored.isRunning,false);
        assert.equal(saved.automationState.currentMessage,undefined);
        assert.equal(saved.automationState.stopHistoricalNoReplayAnchorRequiredV1,true);
        assert.equal(JSON.stringify(saved.automationState.stopHistoricalNoReplayAnchorV1),
            JSON.stringify(stored.skipeonStoppedUncertainReceiptsV1));
        assert.equal(saved.automationState.stopPriorityIntentNonce,
            stored.skipeonStopPriorityIntentV1.nonce);
        assert.equal(saved.automationState.requiresReview,true);
        assert.equal(saved.automationState.status,'STOPPED');
        assert.equal(saved.messages[0],'uncertain');
    });

    await test('Unchanged busy response is archived after durable delay with exponential backoff',async()=>{
        class FakeDate extends Date{static now(){return 10*60*1000;}}
        let observed=0,archived=0;
        const snapshot={href:'https://chatgpt.com/c/a',busy:true,
            ownedTurnExists:true,ownedTurnIsLatest:true,foreignUserTurn:false,
            signature:'same response content',hasContent:true};
        const ctx=makeContext({
            Date:FakeDate,isRunning:true,
            resolveTargetTab:async()=>({id:3}),
            observeResponse:async()=>{observed++;return {...snapshot};},
            normalizeChatTargetUrl:v=>v,
            reconcileObservedChatTarget:()=>true,
            sleep:async()=>{},persistState:async()=>true,
            enterRecovery:async()=>{throw Error('must not recover')}
        });
        evaluate(ctx,waitResponse);
        ctx.commitNextQueuedOccurrence=async(state,receipt)=>{
            archived++;
            assert.equal(receipt.kind,'RESPONSE_ACTIVE_STALL');
            assert.equal(receipt.possibleSubmission,true);
            assert.equal(state.queue[0],'command');
            state.phase='READY';
            return true;
        };
        const state={status:'RUNNING',phase:'WAITING',runEpoch:'owned',
            targetUrl:'https://chatgpt.com/c/a',tabId:3,
            currentMessage:'command',queue:['command'],responseBusySeen:true,
            submittedUserTurnCommitted:true,responseStartedAt:1000,
            responseBusySignature:snapshot.signature,
            responseBusyStableSince:FakeDate.now()-7*60*1000,
            unresolvedSubmissions:[]};
        await ctx.waitForResponse(state);
        assert.equal(archived,1);
        assert.equal(observed,2);
        assert.equal(state.phase,'READY');
    });

    await test('Changed busy content resets durable clock rather than archiving',async()=>{
        class FakeDate extends Date{static now(){return 10*60*1000;}}
        let writes=0,archived=0;
        const ctx=makeContext({
            Date:FakeDate,isRunning:true,
            resolveTargetTab:async()=>({id:3}),
            observeResponse:async()=>({href:'https://chatgpt.com/c/a',
                busy:true,ownedTurnExists:true,ownedTurnIsLatest:true,
                foreignUserTurn:false,signature:'new output'}),
            persistState:async candidate=>{
                writes++;
                assert.equal(state.responseBusySignature,'previous output');
                assert.equal(candidate.responseBusySignature,'new output');
                ctx.isRunning=false;
                return true;
            },
            sleep:async()=>{}
        });
        evaluate(ctx,waitResponse);
        ctx.commitNextQueuedOccurrence=async()=>{archived++;return true;};
        const state={status:'RUNNING',phase:'WAITING',runEpoch:'owned',
            targetUrl:'https://chatgpt.com/c/a',tabId:3,
            currentMessage:'command',queue:['command'],responseBusySeen:true,
            responseStartedAt:1000,submittedUserTurnCommitted:true,
            responseBusySignature:'previous output',
            responseBusyStableSince:FakeDate.now()-8*60*1000};
        await ctx.waitForResponse(state);
        assert.equal(writes,1);
        assert.equal(archived,0);
        assert.equal(state.responseBusySignature,'new output');
        assert.equal(state.responseBusyStableSince,FakeDate.now());
        assert.equal(state.lastProgressAt,FakeDate.now());
    });

    await test('Two-hour active response archives one occurrence and continues without user review', async () => {
        let commits=0,observations=0;
        class FakeDate extends Date{static now(){return 3 * 60 * 60 * 1000;}}
        const ctx=makeContext({
            Date:FakeDate,isRunning:true,
            resolveTargetTab:async()=>({id:3}),
            observeResponse:async()=>{observations++;return {
                busy:true,ownedTurnExists:true,ownedTurnIsLatest:true,
                foreignUserTurn:false,href:'https://chatgpt.com/c/a'
            };},
            reconcileObservedChatTarget:()=>true,
            persistState:async()=>true,
            commitNextQueuedOccurrence:async(state,receipt)=>{
                commits++;
                assert.equal(receipt.kind,'RESPONSE_ACTIVE_STALL');
                assert.equal(receipt.possibleSubmission,true);
                state.phase='READY';
                return true;
            },
            requireManualReview:async()=>{throw Error('Must remain unattended');},
            enterRecovery:async()=>{throw Error('No recovery loop');},
            sleep:async()=>{}
        });
        evaluate(ctx,waitResponse);
        ctx.commitNextQueuedOccurrence=async(state,receipt)=>{
            commits++;
            assert.equal(receipt.kind,'RESPONSE_ACTIVE_STALL');
            assert.equal(receipt.possibleSubmission,true);
            state.phase='READY';
            return true;
        };
        const state={status:'RUNNING',phase:'WAITING',tabId:3,
            runEpoch:'owner',queue:['submitted'],currentMessage:'submitted',
            submittedUserTurnCommitted:true,responseStartedAt:1000};
        await ctx.waitForResponse(state);
        assert.equal(observations,2);
        assert.equal(commits,1);
        assert.equal(state.status,'RUNNING');
        assert.equal(state.phase,'READY');
    });

    await test('Two-hour unobservable busy response advances without replay', async()=>{
        let observations=0,archives=0;
        class FakeDate extends Date{static now(){return 3 * 60 * 60 * 1000;}}
        const ctx=makeContext({
            Date:FakeDate,isRunning:true,
            resolveTargetTab:async()=>({id:3}),
            observeResponse:async()=>{observations++;return {
                busy:true,ownedTurnExists:false,ownedTurnIsLatest:false,
                foreignUserTurn:false,href:'https://chatgpt.com/c/a'
            };},
            reconcileObservedChatTarget:()=>true,
            persistState:async()=>true,
            sleep:async()=>{
                if(observations>=4)throw Error('unbounded WAITING on unobservable committed response');
            },
            enterRecovery:async()=>{throw Error('must not abandon queue');}
        });
        evaluate(ctx,waitResponse);
        ctx.commitNextQueuedOccurrence=async(state,receipt)=>{
            archives++;
            assert.equal(receipt.kind,'RESPONSE_ACTIVE_UNOBSERVABLE');
            assert.equal(receipt.possibleSubmission,true);
            assert.equal(state.currentMessage,'submitted');
            state.phase='READY';
            return true;
        };
        const state={status:'RUNNING',phase:'WAITING',tabId:3,
            targetUrl:'https://chatgpt.com/c/a',runEpoch:'owner',
            queue:['submitted'],currentMessage:'submitted',
            submittedUserTurnCommitted:true,responseBusySeen:true,
            responseStartedAt:1000};
        await ctx.waitForResponse(state);
        assert.equal(observations,2);
        assert.equal(archives,1);
        assert.equal(state.status,'RUNNING');
        assert.equal(state.phase,'READY');
    });

    await test('Unobservable busy fallback rejects a changed or foreign chat',async()=>{
        for(const variation of ['foreign','retargeted','stoppedGenerating','uncommitted']){
            let observations=0,archives=0;
            class FakeDate extends Date{static now(){return 3*60*60*1000;}}
            const ctx=makeContext({
                Date:FakeDate,isRunning:true,
                resolveTargetTab:async()=>({id:3}),
                observeResponse:async()=>{
                    observations++;
                    return {busy:variation==='stoppedGenerating' ? observations===1 : true,
                        foreignUserTurn:variation==='foreign' && observations===2,
                        ownedTurnExists:false,ownedTurnIsLatest:false,
                        href:variation==='retargeted' && observations===2
                            ? 'https://chatgpt.com/c/other' : 'https://chatgpt.com/c/a'};
                },
                reconcileObservedChatTarget:()=>true,
                persistState:async()=>true,
                commitNextQueuedOccurrence:async()=>{archives++;return true;},
                sleep:async()=>{if(observations>=2)throw Error('no archival proof');}
            });
            evaluate(ctx,waitResponse);
            ctx.commitNextQueuedOccurrence=async()=>{archives++;return true;};
            const state={status:'RUNNING',phase:'WAITING',tabId:3,
                targetUrl:'https://chatgpt.com/c/a',runEpoch:'owner',
                queue:['submitted'],currentMessage:'submitted',
                responseBusySeen:true,responseStartedAt:1000,
                submittedUserTurnCommitted:variation!=='uncommitted'};
            await assert.rejects(ctx.waitForResponse(state),/no archival proof/);
            assert.equal(archives,0,variation);
            assert.equal(state.phase,'WAITING',variation);
        }
    });

    await test('Changing active response cannot be archived on one stale observation',async()=>{
        let commits=0,observations=0;
        class FakeDate extends Date{static now(){return 3 * 60 * 60 * 1000;}}
        const ctx=makeContext({
            Date:FakeDate,isRunning:true,
            resolveTargetTab:async()=>({id:3}),
            observeResponse:async()=>{observations++;return {
                busy:observations===1,ownedTurnExists:true,
                ownedTurnIsLatest:true,foreignUserTurn:false,
                href:'https://chatgpt.com/c/a'
            };},
            reconcileObservedChatTarget:()=>true,
            commitNextQueuedOccurrence:async()=>{commits++;return true;},
            sleep:async()=>{if(observations>=2)throw Error('Fresh response became idle');}
        });
        evaluate(ctx,waitResponse);
        const state={status:'RUNNING',phase:'WAITING',tabId:3,
            queue:['submitted'],currentMessage:'submitted',
            submittedUserTurnCommitted:true,responseStartedAt:1000};
        await assert.rejects(ctx.waitForResponse(state),/Fresh response became idle/);
        assert.equal(observations,3);
        assert.equal(commits,0);
        assert.equal(state.phase,'WAITING');
    });


    await test('Durable ERROR after worker crash bypasses watcher and is deferred',async()=>{
        let watcherCalls=0,deferred=0;
        const ctx=makeContext({
            isRunning:true,
            waitForResponse:async()=>{watcherCalls++;},
            deferUnconfirmedSubmission:async(s,k)=>{
                deferred++;s.unresolvedSubmissions=[{message:s.queue[0],kind:k}];
                s.queue.shift();s.status='STOPPED';return true;
            }
        });
        evaluate(ctx,queueRunner);
        const s={status:'RUNNING',phase:'WAITING',
            queue:['already sent','next'],lastAttemptOutcome:{kind:'ERROR'}};
        await ctx.processQueue(s);
        assert.equal(watcherCalls,0);
        assert.equal(deferred,1);
        assert.equal(s.unresolvedSubmissions[0].message,'already sent');
        assert.equal(s.queue[0],'next');
    });

    await test('New Start target automatically archives stopped queue without modal',async()=>{
        const store={isRunning:false,automationUserStop:true,
            automationState:{status:'STOPPED',queue:['remaining'],
                tabId:33,targetUrl:'https://chatgpt.com/c/old'}};
        const ctx=makeContext({
            executionPromise:null,isRunning:false,restoreInFlight:false,startInFlight:false,
            durableStateFingerprint:()=> 'f',lastStateWrittenAt:0,lastStateFingerprint:null,
            redundantMessageCacheRemoved:false,normalizeChatTargetUrl:v=>v,
            serializedStorageMutation:fn=>fn(),startHeartbeat:async()=>{},
            awaitPostRebootQuiescence:async()=>{},runState:()=>{},
            AUTOMATION_STATE_KEY:'automationState',AUTOMATION_STOP_KEY:'automationUserStop',
            AUTOMATION_EPOCH_KEY:'automationRunEpoch',
            chrome:{tabs:{get:async()=>({id:44,url:'https://chatgpt.com/c/new'})},
                storage:{local:{get:async()=>store,set:async v=>Object.assign(store,v)}}}
        });
        evaluate(ctx,between('async function startSequence(', 'async function stopSequence('));
        await ctx.startSequence({tabId:44,messages:['remaining']});
        assert.equal(store.automationState.status,'RUNNING');
        assert.equal(store.automationSupersededRuns.length,1);
        assert.equal(store.automationSupersededRuns[0].targetUrl,'https://chatgpt.com/c/old');
    });

    await test('Long-running generation continues automated monitoring without review',async()=>{
        let checks=0,reviews=0,localControl=null;
        class FakeDate extends Date {static now(){return 3*60*60*1000;}}
        const ctx=makeContext({
            Date:FakeDate,isRunning:true,
            resolveTargetTab:async()=>({id:3}),
            inspectConversation:async()=>{checks++;return {
                busy:true,href:'https://chatgpt.com/c/a'
            };},
            persistState:async next=>{localControl.automationState=JSON.parse(JSON.stringify(next));return true;},
            chrome:{storage:{
               local:{get:async()=>JSON.parse(JSON.stringify(localControl))},
               session:{get:async()=>({skipeonStopRecoveryFenceV1:null})}
            }},
            requireManualReview:async()=>{reviews++;},
            sleep:async()=>{ctx.isRunning=false;}
        });
        evaluate(ctx,waitSafe);
        const s={status:'RUNNING',phase:'READY',runEpoch:'owner',tabId:3,targetUrl:'https://chatgpt.com/c/a',readyWaitStartedAt:1000,queue:['pending'],sendAttempt:0,currentMessage:null};
        localControl={automationState:JSON.parse(JSON.stringify(s)),
            automationRunEpoch:s.runEpoch,automationUserStop:false,
            skipeonStopPriorityIntentV1:null,isRunning:true};
        const result=await ctx.waitForSafeSubmissionWindow(s);
        assert.equal(result,null);
        assert.equal(reviews,0);
        assert.equal(s.status,'RUNNING');
        assert.equal(s.lastPreSubmissionOutcome.kind,'PRE_SUBMISSION_ACTIVE_STALL');
        assert.ok(checks>0);
    });

    await test('Manual message while waiting cannot count as the queued assistant response', async () => {
        function turn(role,text){
            return {parentElement:null,innerText:text,textContent:text,
                getAttribute:k=>k==='data-message-author-role'?role:null,
                closest:()=>null,querySelector:()=>null,querySelectorAll:()=>[]};
        }
        const latestUser=turn('user','Different manually sent command');
        const reply=turn('assistant','ChatGPT said: Different answer');
        const main={querySelectorAll:()=>[]};
        const doc={body:main,querySelector:q=>q==='main'?main:null,
            querySelectorAll:q=>{
                if(q==='[data-message-author-role]')return [latestUser,reply];
                if(q==='[data-message-author-role="assistant"]')return [reply];
                return [];
            }};
        const ctx=makeContext({
            document:doc,location:{href:'https://chatgpt.com/c/a'},
            window:{getComputedStyle:()=>({
                display:'block',visibility:'visible',opacity:'1'
            })},
            chrome:{scripting:{executeScript:async({func,args})=>[{result:await func(...args)}]}}
        });
        evaluate(ctx,responseObserver);
        const observed=await ctx.observeResponse({
            tabId:3,currentMessage:'Queued command',
            assistantCountBefore:0,submittedUserTurnCommitted:true
        });
        assert.equal(observed.foreignUserTurn,true);
        assert.equal(observed.ownedTurnExists,false);
    });

    await test('Foreign user turn is confirmed twice and deferred without replay or stopping', async () => {
        let observations=0,commits=0;
        const ctx=makeContext({
            isRunning:true,
            resolveTargetTab:async()=>({id:3}),
            observeResponse:async()=>{observations++;return {
                foreignUserTurn:true,busy:false,href:'https://chatgpt.com/c/a'
            };},
            reconcileObservedChatTarget:()=>true,
            persistState:async state=>{
                if(state.phase==='READY' && state.queue[0]==='next') commits++;
                return true;
            },
            notifyPopup:()=>{},
            requireManualReview:async()=>{throw Error('Manual review must not be requested');},
            enterRecovery:async()=>{throw Error('Should not recover');},
            sleep:async()=>{}
        });
        evaluate(ctx,waitResponse);
        const s={status:'RUNNING',phase:'WAITING',
            queue:['committed','next'],currentMessage:'committed',
            responseStartedAt:Date.now(),submittedUserTurnCommitted:true};
        await ctx.waitForResponse(s);
        assert.equal(observations,2);
        assert.equal(commits,1);
        assert.equal(s.status,'RUNNING');
        assert.equal(s.phase,'READY');
        assert.equal(s.queue[0],'next');
        assert.equal(s.unresolvedSubmissions.length,1);
        assert.equal(s.unresolvedSubmissions[0].message,'committed');
        assert.equal(s.unresolvedSubmissions[0].replayAllowed,false);
        assert.equal(s.unresolvedSubmissions[0].kind,'FOREIGN_USER_TURN_WHILE_WAITING');
    });

    await test('Transient foreign-user render does not advance the queue', async () => {
        let observations=0,commits=0;
        const ctx=makeContext({
            isRunning:true,
            resolveTargetTab:async()=>({id:3}),
            observeResponse:async()=>{observations++;return {
                foreignUserTurn:observations===1,busy:false,
                href:'https://chatgpt.com/c/a'
            };},
            reconcileObservedChatTarget:()=>true,
            persistState:async()=>true,
            commitNextQueuedOccurrence:async()=>{commits++;},
            sleep:async()=>{if(observations>=2) throw Error('Transient check finished');},
            waitForProductionDomChange:async()=>{if(observations>=2) throw Error('Transient check finished');}
        });
        evaluate(ctx,waitResponse);
        ctx.waitForProductionDomChange=async()=>{
            if(observations>=2) throw Error('Transient check finished');
        };
        const state={status:'RUNNING',phase:'WAITING',
            responseStartedAt:Date.now(),queue:['committed','next']};
        await assert.rejects(ctx.waitForResponse(state),/Transient check finished/);
        assert.ok(observations>=2);
        assert.equal(commits,0);
        assert.deepEqual([...state.queue],['committed','next']);
    });


    await test('Discarding a stopped queue atomically cancels durable pending prompts',async()=>{
        let saved=null,writes=0;
        const storage={isRunning:false,automationState:{
            status:'STOPPED',phase:'STOPPED',requiresReview:true,
            queue:['one','two'],currentMessage:'one'
        }};
        const ctx=makeContext({
            stopRequestRevision:0,
            AUTOMATION_STATE_KEY:'automationState',
            AUTOMATION_STOP_KEY:'automationUserStop',
            AUTOMATION_EPOCH_KEY:'automationRunEpoch',
            lastStateFingerprint:'old',lastStateWrittenAt:55,
            serializedStorageMutation:fn=>fn(),
            chrome:{storage:{local:{
                get:async()=>storage,
                set:async data=>{writes++;saved=data;Object.assign(storage,data);}
            }}}
        });
        evaluate(ctx,between('function appendLifecycleControlReceipt(', 'async function stopSequence('),
            between('async function discardStoppedQueue(', 'function ensureExecution('));
        // Review-required means a Send might have occurred. Clear must
        // NOT delete the uncertain queued head or its forensic evidence.
        await assert.rejects(ctx.discardStoppedQueue(),
            /Unresolved submission evidence must be retained/);
        assert.equal(writes,0);
        assert.deepEqual([...storage.automationState.queue],['one','two']);
        assert.equal(storage.automationState.status,'STOPPED');
        assert.equal(ctx.stopRequestRevision,0);
        // Only after the synthetic owner genuinely has no unresolved Send
        // evidence is an explicit Clear permitted to reset the pending queue.
        storage.automationState.requiresReview=false;
        const ok=await ctx.discardStoppedQueue();
        assert.equal(ok,true);
        assert.equal(writes,1);
        assert.equal(saved.automationState.status,'CANCELLED');
        assert.equal(saved.automationState.requiresReview,false);
        assert.equal(saved.automationState.queue.length,0);
        assert.equal(saved.automationStopChangedAt>0,true);
        assert.equal(saved.automationUserStop,true);
        assert.equal(saved.automationRunEpoch,null);
        assert.equal(saved.messages.length,0);
        assert.equal(ctx.stopRequestRevision,1);
    });

        await test('Discard action cannot alter active RUNNING queue',async()=>{
        let writes=0;
        const ctx=makeContext({
            stopRequestRevision:0,
            AUTOMATION_STATE_KEY:'automationState',
            AUTOMATION_STOP_KEY:'automationUserStop',
            AUTOMATION_EPOCH_KEY:'automationRunEpoch',
            serializedStorageMutation:fn=>fn(),
            chrome:{storage:{local:{
                get:async()=>({isRunning:true,automationState:{
                    status:'RUNNING',queue:['must remain']}}),
                set:async()=>{writes++;}
            }}}
        });
        evaluate(ctx,between('async function discardStoppedQueue(', 'function ensureExecution('));
        await assert.rejects(ctx.discardStoppedQueue(),/still running/);
        assert.equal(writes,0);
        assert.equal(ctx.stopRequestRevision,0);
    });


    await test('Different unsent composer draft is preserved without clicking Send', async () => {
        let editorMutations=0,sendClicks=0;
        const dims={width:200,height:28,top:400,left:200};
        const input={
            tagName:'DIV',innerText:'My private unsent draft',
            textContent:'My private unsent draft',
            parentElement:null,focus:()=>{},
            dispatchEvent:()=>{editorMutations++;},
            getBoundingClientRect:()=>dims,
            closest:()=>null
        };
        const send={
            getBoundingClientRect:()=>dims,
            getAttribute:()=>null,
            click:()=>{sendClicks++;}
        };
        const main={querySelectorAll:()=>[]};
        const doc={
            body:main,
            querySelector:selector=>selector==='main'?main:null,
            querySelectorAll:selector=>
                selector==='form div[contenteditable="true"]'?[input]:[]
        };
        const ctx=makeContext({
            document:doc,
            window:{getComputedStyle:()=>({
                display:'block',visibility:'visible',opacity:'1'
            })},
            chrome:{scripting:{executeScript:async({func,args})=>[
                {result:await func(...args)}
            ]}}
        });
        evaluate(ctx,between('async function clickOrConfirmSubmission(', 'async function reconcileOrSubmit('));
        const result=await ctx.clickOrConfirmSubmission({
            tabId:4,currentMessage:'Automated prompt',
            userTurnKeysBefore:[],userCountBefore:0
        });
        assert.equal(result.draftConflict,true);
        assert.equal(result.clicked,false);
        assert.equal(input.innerText,'My private unsent draft');
        assert.equal(editorMutations,0);
        assert.equal(sendClicks,0);
    });

    await test('Conflicting unsent draft remains untouched and queued item is deferred',async()=>{
        let clickCalls=0,writes=0;
        const ctx=makeContext({
            isRunning:true,normalizeText,
            resolveTargetTab:async()=>({id:4}),
            inspectConversation:async()=>({
                userCount:0,userTurnKeys:[],userTurnOrdinals:[],
                userTexts:[],composerText:'My private unsent draft',
                busy:false,errorText:null
            }),
            submissionAlreadyObserved:()=>false,
            clickOrConfirmSubmission:async()=>{
                clickCalls++;return {
                    submitted:false,clicked:false,draftConflict:true,
                    reason:'Existing draft preserved'
                };
            },
            persistState:async()=>{writes++;return true;},
            notifyPopup:()=>{},
            sleep:async()=>{}
        });
        evaluate(ctx,between('async function deferUnconfirmedSubmission(', 'async function reconcileOrSubmit('),
            between('async function reconcileOrSubmit(', 'async function observeResponse('));
        const state={status:'RUNNING',phase:'SUBMITTING',tabId:4,
            queue:['Automation prompt','next'],
            currentMessage:'Automation prompt',userCountBefore:0,
            userTurnKeysBefore:[]};
        await ctx.reconcileOrSubmit(state);
        assert.equal(clickCalls,1);
        assert.equal(state.status,'RUNNING');
        assert.equal(state.queue[0],'next');
        assert.equal(state.unresolvedSubmissions[0].kind,'COMPOSER_DRAFT_CONFLICT');
        assert.equal(state.unresolvedSubmissions[0].message,'Automation prompt');
        assert.ok(writes>=2);
    });

    await test('Rejected transient-error candidate preserves WAITING without a phantom receipt',async()=>{
        const crashed=new Error('SIMULATED_WORKER_CRASH');
        const ctx=makeContext({
            isRunning:true,
            resolveTargetTab:async()=>({id:4}),
            observeResponse:async()=>({
                errorText:'Temporary error',
                errorSignature:'TEMP',
                busy:false,ownedTurnExists:true,
                href:'https://chatgpt.com/c/a'
            }),
            clearRecovery:()=>{},
            persistState:async(state)=>{
                if(state.lastAttemptOutcome?.kind==='ERROR_CANDIDATE')
                    throw crashed;
                return true;
            },
            sleep:async()=>{throw Error('Unexpected sleep');},
            enterRecovery:async()=>{throw Error('Unexpected recovery');}
        });
        evaluate(ctx,waitResponse);
        const state={status:'RUNNING',phase:'WAITING',tabId:4,
            responseStartedAt:Date.now(),errorTextBefore:null};
        await assert.rejects(ctx.waitForResponse(state),/SIMULATED_WORKER_CRASH/);
        assert.equal(state.lastAttemptOutcome,undefined);
        assert.equal(state.phase,'WAITING');
        let reobserved=0;
        const restore=makeContext({
            isRunning:true,
            waitForResponse:async(s)=>{reobserved++;s.status='ATTENTION_REQUIRED';}
        });
        evaluate(restore,queueRunner);
        state.queue=['preserve on crash'];
        await restore.processQueue(state);
        assert.equal(reobserved,1);
        assert.equal(state.queue.length,1);
    });


    await test('Stop during latched Send requires review before any restart', async()=>{
        let saved;
        const state={status:'RUNNING',phase:'SUBMITTING',
            currentMessage:'possibly clicked',submissionClickLatchedAt:Date.now()-700,
            queue:['possibly clicked','next'],requiresReview:false};
        const stored={automationState:state};
        const ctx=makeContext({
            isRunning:true,lockedTabId:33,stopRequestRevision:0,
            AUTOMATION_STATE_KEY:'automationState',
            AUTOMATION_STOP_KEY:'automationUserStop',
            AUTOMATION_EPOCH_KEY:'automationRunEpoch',
            serializedStorageMutation:fn=>fn(),
            chrome:{storage:{local:{
                get:async keys=>typeof keys==='string'
                    ? {[keys]:stored[keys]} : Array.isArray(keys)
                    ? Object.fromEntries(keys.map(k=>[k,stored[k]]))
                    : {...stored},
                set:async values=>{Object.assign(stored,values);
                    if(values.automationState?.status==='STOPPED')saved=values;}
            }}},
            stopHeartbeat:async()=>{},
            notifyPopup:()=>{}
        });
        evaluate(ctx,between('async function stopSequence(', 'async function discardStoppedQueue('));
        await ctx.stopSequence();
        // The stopped record is inert and its independently read-back
        // historical possible-Send evidence survives, but no Send is authorized.
        assert.equal(stored.automationUserStop,true);
        assert.equal(stored.automationRunEpoch,null);
        assert.equal(stored.isRunning,false);
        assert.equal(saved.automationState.currentMessage,undefined);
        assert.equal(saved.automationState.stopHistoricalNoReplayAnchorRequiredV1,true);
        assert.equal(JSON.stringify(saved.automationState.stopHistoricalNoReplayAnchorV1),
            JSON.stringify(stored.skipeonStoppedUncertainReceiptsV1));
        assert.equal(saved.automationState.stopPriorityIntentNonce,
            stored.skipeonStopPriorityIntentV1.nonce);
        assert.equal(saved.automationState.requiresReview,true);
        assert.equal(saved.automationState.phase,'STOPPED');
        assert.equal(saved.automationState.lastAttemptOutcome.kind,'STOPPED_IN_FLIGHT');
        assert.equal(saved.automationState.queue.length,2);
        assert.match(saved.automationState.recoveryReason,/may duplicate work/);
        // A repeated Stop must not manufacture a SECOND physical Send.
        const originalHistory=JSON.stringify(stored.skipeonStoppedUncertainReceiptsV1);
        assert.equal(stored.skipeonStoppedUncertainReceiptsV1.length,1);
        await ctx.stopSequence();
        assert.equal(stored.automationState.status,'STOPPED');
        assert.equal(stored.automationState.requiresReview,true);
        assert.equal(JSON.stringify(stored.skipeonStoppedUncertainReceiptsV1),
            originalHistory);
        assert.equal(JSON.stringify(stored.automationState.stopHistoricalNoReplayAnchorV1),
            originalHistory);
        assert.equal(stored.automationUserStop,true);

    });

    await test('Stop while waiting for submitted response preserves review requirement', async()=>{
        let saved;
        const stored={automationState:{status:'RUNNING',
            phase:'WAITING',currentMessage:'submitted',
            submittedUserTurnCommitted:true,queue:['submitted'],sourceSequence:['submitted']}};
        const ctx=makeContext({
            isRunning:true,lockedTabId:33,stopRequestRevision:0,
            AUTOMATION_STATE_KEY:'automationState',
            AUTOMATION_STOP_KEY:'automationUserStop',
            AUTOMATION_EPOCH_KEY:'automationRunEpoch',
            serializedStorageMutation:fn=>fn(),
            chrome:{storage:{local:{
                get:async keys=>typeof keys==='string'
                    ? {[keys]:stored[keys]} : Array.isArray(keys)
                    ? Object.fromEntries(keys.map(k=>[k,stored[k]]))
                    : {...stored},
                set:async values=>{Object.assign(stored,values);
                    if(values.automationState?.status==='STOPPED')saved=values;}
            }}},
            stopHeartbeat:async()=>{},
            notifyPopup:()=>{}
        });
        evaluate(ctx,between('async function stopSequence(', 'async function discardStoppedQueue('));
        await ctx.stopSequence();
        // The stopped record is inert and its independently read-back
        // historical possible-Send evidence survives, but no Send is authorized.
        assert.equal(stored.automationUserStop,true);
        assert.equal(stored.automationRunEpoch,null);
        assert.equal(stored.isRunning,false);
        assert.equal(saved.automationState.currentMessage,undefined);
        assert.equal(saved.automationState.stopHistoricalNoReplayAnchorRequiredV1,true);
        assert.equal(JSON.stringify(saved.automationState.stopHistoricalNoReplayAnchorV1),
            JSON.stringify(stored.skipeonStoppedUncertainReceiptsV1));
        assert.equal(saved.automationState.stopPriorityIntentNonce,
            stored.skipeonStopPriorityIntentV1.nonce);
        assert.equal(saved.automationState.requiresReview,true);
        assert.equal(saved.automationState.lastAttemptOutcome.kind,'STOPPED_IN_FLIGHT');
        assert.equal(saved.messages.length,1);
    });

    await test('Stop before any click does not falsely require manual resend review', async()=>{
        let saved;
        const localStore={automationState:{status:'RUNNING',
                    phase:'READY',currentMessage:null,
                    queue:['unsent'],sourceSequence:['unsent'],
                    repeatSequence:['unsent']}};
        const ctx=makeContext({
            isRunning:true,lockedTabId:33,stopRequestRevision:0,
            AUTOMATION_STATE_KEY:'automationState',
            AUTOMATION_STOP_KEY:'automationUserStop',
            AUTOMATION_EPOCH_KEY:'automationRunEpoch',
            serializedStorageMutation:fn=>fn(),
            chrome:{storage:{local:{
                get:async()=>({...localStore}),
                set:async values=>{Object.assign(localStore,values);saved=values;}
            }}},
            stopHeartbeat:async()=>{},
            notifyPopup:()=>{}
        });
        evaluate(ctx,between('async function stopSequence(', 'async function discardStoppedQueue('));
        await ctx.stopSequence();
        assert.notEqual(saved.automationState.requiresReview,true);
        assert.equal(saved.messages.length,1);
        assert.equal(localStore.automationState.status,'STOPPED');
        assert.equal(localStore.automationUserStop,true);
        assert.equal(localStore.isRunning,false);
        assert.equal(localStore.automationRunEpoch,null);
        assert.equal(JSON.stringify(localStore.automationState.queue),JSON.stringify(['unsent']));
        assert.equal(localStore.automationState.stopHistoricalNoReplayAnchorRequiredV1,true);
    });


    await test('Observed response without submitted-turn proof is deferred, never replayed',async()=>{
        let deferred=0,resubmits=0;
        const ctx=makeContext({
            isRunning:true,
            waitForResponse:async()=>{resubmits++;},
            deferUnconfirmedSubmission:async(s,k)=>{
                deferred++;s.unresolvedSubmissions=[{message:s.queue[0],kind:k}];
                s.queue.shift();s.status='STOPPED';return true;
            }
        });
        evaluate(ctx,queueRunner);
        const s={status:'RUNNING',phase:'WAITING',schema:5,
            queue:['possibly submitted','next'],currentMessage:'possibly submitted',
            lastAttemptOutcome:{kind:'RESPONSE'},
            userCountBefore:null,submittedUserCount:null,
            submittedUserTurnKey:null,submittedUserTurnCommitted:false};
        await ctx.processQueue(s);
        assert.equal(deferred,1);
        assert.equal(resubmits,0);
        assert.equal(s.queue[0],'next');
        assert.equal(s.unresolvedSubmissions[0].kind,'UNVERIFIED_COMMITTED_SUBMISSION');
    });

    await test('Legacy in-flight schema migration is quarantined rather than resubmitted',async()=>{
        const ctx=makeContext({});
        evaluate(ctx,between('function legacyInFlightNeedsReview(', 'function ensureExecution('));
        assert.equal(ctx.legacyInFlightNeedsReview({
            schema:2,phase:'SUBMITTING',queue:['possibly sent']
        }),true);
        assert.equal(ctx.legacyInFlightNeedsReview({
            schema:2,phase:'WAITING',currentMessage:'in flight'
        }),true);
        assert.equal(ctx.legacyInFlightNeedsReview({
            schema:2,phase:'READY',
            submissionClickLatchedAt:Date.now()
        }),true);
        assert.equal(ctx.legacyInFlightNeedsReview({
            schema:2,phase:'READY',queue:['not yet sent']
        }),false);
        assert.equal(ctx.legacyInFlightNeedsReview({
            schema:5,phase:'WAITING',queue:['new schema']
        }),false);
    });


    await test('Legacy in-flight restore preserves intent and launches automatic reconciliation',async()=>{
        let launches=0,backstop=0;
        const legacy={
            schema:2,status:'RUNNING',phase:'SUBMITTING',
            runEpoch:'old-epoch',startedAt:100,
            currentMessage:'might have clicked',
            queue:['might have clicked'],submissionClickLatchedAt:44
        };
        const store={automationState:legacy,automationUserStop:false,
            isRunning:true,automationRunEpoch:'old-epoch'};
        const ctx=makeContext({
            isRunning:false,executionPromise:null,restoreInFlight:false,
            AUTOMATION_STATE_KEY:'automationState',
            AUTOMATION_STOP_KEY:'automationUserStop',
            serializedStorageMutation:fn=>fn(),
            legacyInFlightNeedsReview:state=>state.schema<3 &&
                state.phase==='SUBMITTING',
            persistState:async()=>true,
            startHeartbeat:async()=>{},
            awaitPostRebootQuiescence:async()=>{},
            runState:()=>{launches++;},
            requireManualReview:async()=>{backstop++;},
            chrome:{storage:{local:{
                get:async()=>store,
                set:async value=>Object.assign(store,value)
            }}}
        });
        evaluate(ctx,between('async function migrateLegacyQueueSchema(', 'function runState('));
        ctx.ensureExecution();
        await new Promise(resolve=>setImmediate(resolve));
        assert.equal(backstop,0);
        assert.equal(launches,1);
        assert.equal(legacy.queue.length,1);
        assert.equal(legacy.currentMessage,'might have clicked');
        assert.equal(legacy.submissionClickLatchedAt,44);
        assert.equal(legacy.phase,'SUBMITTING');
        assert.equal(legacy.schema,4,
            'pre-enrollment migration readback must remain unchanged');
        assert.equal(store.automationState.schema,5);
        assert.equal(store.automationState.runEpoch,'old-epoch');
    });


    await test('Recoverable faults remain RUNNING and preserve all queued prompts',async()=>{
        let notices=0,pauses=0,saved=0,durablePostwrite=null;
        const ctx=makeContext({
            persistState:async(s,r)=>{saved++;assert.equal(r,true);durablePostwrite={...s,queue:[...s.queue]};return true;},
            notifyPopup:(action)=>{if(action==='automationRecovering')notices++;},
            sleep:async()=>{pauses++;},
            recoveryDelay:()=>2000
        });
        evaluate(ctx,between('async function requireManualReview(', 'function normalizeChatTargetUrl('));
        vm.runInContext(source.slice(source.indexOf('async function exactReadyPostwriteOwner('),
            source.indexOf('\n}\n',source.indexOf('async function exactReadyPostwriteOwner('))+3),ctx);
        vm.runInContext(source.slice(source.indexOf('function durableStateFingerprint('),
            source.indexOf('\n}\n',source.indexOf('function durableStateFingerprint('))+3),ctx);
        vm.runInContext(source.slice(source.indexOf('function sameDurableSerializedOwners('),
            source.indexOf('\n}\n',source.indexOf('function sameDurableSerializedOwners('))+3),ctx);
        ctx.chrome={storage:{
            local:{get:async()=>({isRunning:true,automationUserStop:false,
                automationRunEpoch:'E1',automationState:durablePostwrite,
                skipeonStopPriorityIntentV1:null})},
            session:{get:async()=>({skipeonStopRecoveryFenceV1:null})}
        }};
        const state={status:'RUNNING',runEpoch:'E1',phase:'SUBMITTING',
            queue:['big prompt','next prompt'],submissionClickLatchedAt:1234};
        await ctx.requireManualReview(state,'Transient ChatGPT error','RECOVERABLE');
        assert.equal(state.status,'RUNNING');
        assert.equal(state.phase,'SUBMITTING');
        assert.equal(state.requiresReview,false);
        assert.equal(state.submissionClickLatchedAt,1234);
        assert.equal(state.queue.length,2);
        assert.equal(state.lastAttemptOutcome.kind,'RECOVERABLE');
        assert.equal(saved,1);assert.equal(notices,1);assert.equal(pauses,1);
    });

    await test('Existing paused 36-prompt queue automatically restarts without user approval',async()=>{
        const old={
            schema:5,status:'ATTENTION_REQUIRED',phase:'REVIEW_REQUIRED',
            runEpoch:'existing-run',startedAt:321,
            currentMessage:'same pending prompt',
            queue:Array.from({length:36},(_,i)=>'prompt '+i),
            submissionClickLatchedAt:44,
            requiresReview:true
        };
        const store={automationState:old,automationUserStop:false,
            automationRunEpoch:'existing-run',isRunning:false};
        let started=0,writes=0;
        const ctx=makeContext({
            isRunning:false,executionPromise:null,restoreInFlight:false,
            AUTOMATION_STATE_KEY:'automationState',
            AUTOMATION_STOP_KEY:'automationUserStop',
            serializedStorageMutation:fn=>fn(),
            persistState:async()=>true,
            startHeartbeat:async()=>{},
            awaitPostRebootQuiescence:async()=>{},
            runState:()=>{started++;},
            notifyPopup:()=>{},
            chrome:{storage:{local:{
                get:async()=>store,
                set:async values=>{writes++;Object.assign(store,values);}
            }}}
        });
        evaluate(ctx,between('async function migrateLegacyQueueSchema(', 'function runState('));
        ctx.ensureExecution();
        await new Promise(resolve=>setImmediate(resolve));
        assert.equal(store.isRunning,true);
        assert.equal(store.automationState.status,'RUNNING');
        assert.equal(store.automationState.phase,'SUBMITTING');
        assert.equal(store.automationState.requiresReview,false);
        assert.equal(store.automationState.queue.length,36);
        assert.equal(store.automationState.submissionClickLatchedAt,44);
        assert.equal(store.automationState.runEpoch,'existing-run');
        assert.equal(old.status,'ATTENTION_REQUIRED',
            'pre-commit readback is immutable during restart');
        assert.equal(started,1);
        assert.equal(writes,1);
    });

    await test('Explicit user Stop still prevents automatic queue resurrection',async()=>{
        const store={automationState:{status:'ATTENTION_REQUIRED',
            queue:['must not resume'],currentMessage:'must not resume'},
            automationUserStop:true,isRunning:false};
        let writes=0,starts=0;
        const ctx=makeContext({
            isRunning:false,executionPromise:null,restoreInFlight:false,
            AUTOMATION_STATE_KEY:'automationState',
            AUTOMATION_STOP_KEY:'automationUserStop',
            serializedStorageMutation:fn=>fn(),
            startHeartbeat:async()=>{starts++;},
            chrome:{storage:{local:{
                get:async()=>store,
                set:async()=>{writes++;}
            }}}
        });
        evaluate(ctx,between('async function migrateLegacyQueueSchema(', 'function runState('));
        ctx.ensureExecution();
        await new Promise(resolve=>setImmediate(resolve));
        assert.equal(writes,0);
        assert.equal(starts,0);
        assert.equal(store.automationState.status,'ATTENTION_REQUIRED');
    });

    await test('Retained exact editor text is rechecked then auto-resubmitted',async()=>{
        let inspections=0,clicks=0,delays=0;
        const ctx=makeContext({
            isRunning:true,normalizeText,
            resolveTargetTab:async()=>({id:33}),
            inspectConversation:async()=>{
                inspections++;return {
                    busy:false,composerText:'Exact pending prompt',
                    userCount:0,userTurnKeys:[],userTurnOrdinals:[],
                    userTexts:[],errorText:null
                };
            },
            submissionAlreadyObserved:()=>false,
            clickOrConfirmSubmission:async()=>{
                clicks++;return {submitted:true,userCount:1,userTurnKey:'new-1'};
            },
            persistState:async()=>true,
            clearRecovery:()=>{},notifyPopup:()=>{},
            recoveryDelay:()=>2000,
            sleep:async()=>{delays++;},
            enterRecovery:async()=>{throw Error('Unexpected recovery');}
        });
        evaluate(ctx,between('async function reconcileOrSubmit(', 'async function observeResponse('));
        const state={status:'RUNNING',phase:'SUBMITTING',tabId:33,
            currentMessage:'Exact pending prompt',queue:['Exact pending prompt'],
            submissionClickLatchedAt:Date.now()-70000,
            userCountBefore:0,userTurnKeysBefore:[],
            lastProgressAt:Date.now()-70000};
        await ctx.reconcileOrSubmit(state);
        assert.equal(state.status,'RUNNING');
        assert.equal(state.phase,'WAITING');
        assert.equal(state.automaticSendRecoveries,1);
        assert.equal(clicks,1);
        assert.ok(inspections>=3);
        assert.equal(state.queue.length,1);
        assert.ok(delays>=2);
    });

    await test('Failed unsent-editor latch-release write preserves durable Send intent and never clicks',async()=>{
        let checks=0,clicks=0,recovered=0;
        const originalLatch=Date.now()-70000;
        let localControl=null;
        const state={status:'RUNNING',phase:'SUBMITTING',runEpoch:'owned-source5',targetUrl:'https://chatgpt.com/c/a',tabId:33,
            currentMessage:'Exact pending prompt',
            queue:['Exact pending prompt','next'],
            submissionClickLatchedAt:originalLatch,
            userCountBefore:0,userTurnKeysBefore:[],
            lastAttemptOutcome:{kind:'SUBMISSION_INTENT_PENDING'}};
        const ctx=makeContext({
            chrome:{storage:{
                local:{get:async()=>structuredClone(localControl)},
                session:{get:async()=>({skipeonStopRecoveryFenceV1:null})}
            }},
            isRunning:true,normalizeText,
            resolveTargetTab:async()=>({id:33}),
            inspectConversation:async()=>({
                busy:false,composerText:'Exact pending prompt',
                userCount:0,userTurnKeys:[],userTurnOrdinals:[],
                userTexts:[],errorText:null,href:'https://chatgpt.com/c/a'
            }),
            submissionAlreadyObserved:()=>false,
            clickOrConfirmSubmission:async()=>{clicks++;},
            persistState:async candidate=>{
                checks++;
                assert.equal(candidate.submissionClickLatchedAt,null);
                assert.equal(state.submissionClickLatchedAt,originalLatch);
                assert.equal(state.lastAttemptOutcome.kind,'SUBMISSION_INTENT_PENDING');
                throw Error('storage refused latch release');
            },
            enterRecovery:async current=>{
                recovered++;
                assert.equal(current.submissionClickLatchedAt,originalLatch);
                current.status='STOPPED';return false;
            },
            sleep:async()=>{}
        });
        evaluate(ctx,between('async function reconcileOrSubmit(',
            'async function observeResponse('));
        localControl={automationState:structuredClone(state),
            automationRunEpoch:state.runEpoch,automationUserStop:false,
            skipeonStopPriorityIntentV1:null,isRunning:true};
        await ctx.reconcileOrSubmit(state);
        assert.equal(checks,1);
        assert.equal(recovered,1);
        assert.equal(clicks,0);
        assert.equal(state.submissionClickLatchedAt,originalLatch);
        assert.equal(state.lastAttemptOutcome.kind,'SUBMISSION_INTENT_PENDING');
        assert.deepEqual([...state.queue],['Exact pending prompt','next']);
    });

    await test('Failed busy Send receipt does not publish uncommitted in-flight flags',async()=>{
        let clicks=0,recoveries=0;
        const latch=Date.now()-5000;
        const state={status:'RUNNING',phase:'SUBMITTING',tabId:3,runEpoch:'owned',targetUrl:'https://chatgpt.com/c/a',
            queue:['possible send','next'],currentMessage:'possible send',
            submissionClickLatchedAt:latch,submissionClickSawBusy:false,
            responseBusySeen:false,userTurnKeysBefore:[]};
        const localControl={
            automationState:structuredClone(state),automationRunEpoch:state.runEpoch,
            automationUserStop:false,skipeonStopPriorityIntentV1:null,isRunning:true
        };
        const ctx=makeContext({
            chrome:{storage:{
                local:{get:async()=>structuredClone(localControl)},
                session:{get:async()=>({skipeonStopRecoveryFenceV1:null})}
            }},
            isRunning:true,resolveTargetTab:async()=>({id:3}),
            inspectConversation:async()=>({
                busy:true,composerText:'',userCount:0,
                userTurnKeys:[],userTexts:[],href:'https://chatgpt.com/c/a'
            }),
            submissionAlreadyObserved:()=>false,
            persistState:async candidate=>{
                assert.equal(candidate.submissionClickSawBusy,true);
                assert.equal(candidate.responseBusySeen,true);
                assert.equal(state.submissionClickSawBusy,false);
                assert.equal(state.responseBusySeen,false);
                throw Error('busy receipt write failed');
            },
            clickOrConfirmSubmission:async()=>{clicks++;},
            enterRecovery:async current=>{
                recoveries++;current.status='STOPPED';return false;
            },
            sleep:async()=>{}
        });
        evaluate(ctx,between('async function reconcileOrSubmit(',
            'async function observeResponse('));
        await ctx.reconcileOrSubmit(state);
        assert.equal(clicks,0);
        assert.equal(recoveries,1);
        assert.equal(state.submissionClickLatchedAt,latch);
        assert.equal(state.submissionClickSawBusy,false);
        assert.equal(state.responseBusySeen,false);
        assert.deepEqual([...state.queue],['possible send','next']);
    });

    await test('Rejected resumed-generation receipt preserves anti-duplicate Send latch',async()=>{
        let inspections=0,recoveries=0,clicks=0;
        const latch=Date.now()-70000;
        const state={status:'RUNNING',phase:'SUBMITTING',tabId:3,
            queue:['possible send','next'],currentMessage:'possible send',
            submissionClickLatchedAt:latch,submissionClickSawBusy:false,
            responseBusySeen:false,userCountBefore:0,userTurnKeysBefore:[]};
        const ctx=makeContext({
            isRunning:true,resolveTargetTab:async()=>({id:3}),
            inspectConversation:async()=>{
                inspections++;
                return {busy:inspections===2,composerText:'',
                    userCount:0,userTurnKeys:[],userTurnOrdinals:[],
                    userTexts:[],href:'https://chatgpt.com/c/a'};
            },
            submissionAlreadyObserved:()=>false,
            persistState:async candidate=>{
                assert.equal(candidate.submissionClickSawBusy,true);
                assert.equal(candidate.responseBusySeen,true);
                assert.equal(state.submissionClickSawBusy,false);
                throw Error('resumed busy receipt write failed');
            },
            clickOrConfirmSubmission:async()=>{clicks++;},
            enterRecovery:async current=>{
                recoveries++;current.status='STOPPED';return false;
            },
            sleep:async()=>{}
        });
        evaluate(ctx,between('async function reconcileOrSubmit(',
            'async function observeResponse('));
        await ctx.reconcileOrSubmit(state);
        assert.equal(inspections,2);
        assert.equal(recoveries,1);
        assert.equal(clicks,0);
        assert.equal(state.submissionClickLatchedAt,latch);
        assert.equal(state.submissionClickSawBusy,false);
        assert.equal(state.responseBusySeen,false);
    });

    await test('Rejected WAITING generation receipt retains original response state',async()=>{
        const state={status:'RUNNING',phase:'WAITING',
            tabId:3,responseStartedAt:Date.now()-2000,
            responseBusySeen:false,queue:['committed','next']};
        let writes=0;
        const ctx=makeContext({
            isRunning:true,resolveTargetTab:async()=>({id:3}),
            observeResponse:async()=>({
                busy:true,foreignUserTurn:false,ownedTurnExists:false,
                href:'https://chatgpt.com/c/a'
            }),
            persistState:async candidate=>{
                writes++;
                assert.equal(candidate.responseBusySeen,true);
                assert.equal(state.responseBusySeen,false);
                throw Error('response busy receipt storage refused');
            },
            sleep:async()=>{throw Error('unexpected sleep');}
        });
        evaluate(ctx,waitResponse);
        await assert.rejects(ctx.waitForResponse(state),
            /response busy receipt storage refused/);
        assert.equal(writes,1);
        assert.equal(state.responseBusySeen,false);
        assert.equal(state.phase,'WAITING');
        assert.deepEqual([...state.queue],['committed','next']);
    });

    await test('WAITING recovery-clear rejection preserves prior durable recovery flags',async()=>{
        const state={status:'RUNNING',phase:'WAITING',tabId:3,
            responseStartedAt:Date.now()-1000,
            recoveryReason:'Lost response observation',recoveryAttempt:4,
            queue:['submitted','next']};
        const ctx=makeContext({
            isRunning:true,resolveTargetTab:async()=>({id:3}),
            observeResponse:async()=>({
                href:'https://chatgpt.com/c/a',busy:false,
                ownedTurnExists:true,ownedTurnIsLatest:true,
                hasContent:false,errorText:null
            }),
            persistState:async candidate=>{
                assert.equal(candidate.recoveryReason,null);
                assert.equal(candidate.recoveryAttempt,0);
                assert.equal(state.recoveryReason,'Lost response observation');
                assert.equal(state.recoveryAttempt,4);
                throw Error('recovery clear not durably committed');
            },
            clearRecovery:state=>{
                state.recoveryReason=null;state.recoveryAttempt=0;
            }
        });
        evaluate(ctx,waitResponse);
        await assert.rejects(ctx.waitForResponse(state),
            /recovery clear not durably committed/);
        assert.equal(state.phase,'WAITING');
        assert.equal(state.recoveryReason,'Lost response observation');
        assert.equal(state.recoveryAttempt,4);
        assert.deepEqual([...state.queue],['submitted','next']);
    });

    await test('WAITING response-progress write rejection cannot update live progress clock',async()=>{
        const state={status:'RUNNING',phase:'WAITING',tabId:3,
            responseStartedAt:Date.now()-1000,
            lastProgressAt:1000,queue:['submitted','next']};
        const ctx=makeContext({
            isRunning:true,resolveTargetTab:async()=>({id:3}),
            observeResponse:async()=>({
                href:'https://chatgpt.com/c/a',busy:false,
                ownedTurnExists:true,ownedTurnIsLatest:true,
                hasContent:true,signature:'new response',errorText:null
            }),
            persistState:async candidate=>{
                assert.ok(candidate.lastProgressAt>1000);
                assert.equal(state.lastProgressAt,1000);
                throw Error('response progress receipt rejected');
            },
            clearRecovery:()=>{}
        });
        evaluate(ctx,waitResponse);
        await assert.rejects(ctx.waitForResponse(state),
            /response progress receipt rejected/);
        assert.equal(state.lastProgressAt,1000);
        assert.equal(state.phase,'WAITING');
        assert.deepEqual([...state.queue],['submitted','next']);
    });

    await test('Persistent terminal error after unacknowledged click reaches archival deadline without manual stop',async()=>{
        let observations=0,clicks=0;
        const ctx=makeContext({
            isRunning:true,
            resolveTargetTab:async()=>({id:33}),
            inspectConversation:async()=>{observations++;return {
                href:'https://chatgpt.com/c/old',busy:false,
                userCount:0,userTurnKeys:[],userTurnOrdinals:[],
                userTexts:[],composerText:'',
                errorText:'Message delivery timed out. Please try again.'
            };},
            submissionAlreadyObserved:()=>false,
            persistState:async()=>true,
            notifyPopup:()=>{},
            sleep:async()=>{},
            requireManualReview:async()=>{throw Error('permanent error must not retrigger manual recovery');},
            deferUnconfirmedSubmission:async(s,kind)=>{
                assert.equal(kind,'UNCERTAIN_CLICK_TIMEOUT');
                s.unresolvedSubmissions.push({
                    message:s.currentMessage,kind,replayAllowed:false
                });
                s.queue.shift();s.phase='READY';return true;
            },
            enterRecovery:async(_state,reason)=>{throw Error('Unexpected recovery: '+reason);},
            clickOrConfirmSubmission:async()=>{clicks++;throw Error('no duplicate send');}
        });
        evaluate(ctx,between('async function reconcileOrSubmit(',
            'async function observeResponse('));
        const state={status:'RUNNING',phase:'SUBMITTING',runEpoch:'r',
            tabId:33,targetUrl:'https://chatgpt.com/c/old',
            queue:['uncertain original','successor'],
            currentMessage:'uncertain original',userCountBefore:0,
            userTurnKeysBefore:[],sendAttempt:1,
            submissionClickLatchedAt:Date.now()-70000,
            unresolvedSubmissions:[]};
        await ctx.reconcileOrSubmit(state);
        assert.equal(observations,2);
        assert.equal(clicks,0);
        assert.equal(state.phase,'READY');
        assert.equal(state.queue[0],'successor');
        assert.equal(state.unresolvedSubmissions[0].kind,'UNCERTAIN_CLICK_TIMEOUT');
        assert.equal(state.unresolvedSubmissions[0].message,'uncertain original');
        assert.equal(state.unresolvedSubmissions[0].replayAllowed,false);
    });

    await test('Rejected pending-Send acknowledgment does not publish recovery metadata before commit',async()=>{
        let writes=0,recoveries=0,clicks=0;
        const state={status:'RUNNING',phase:'SUBMITTING',tabId:33,runEpoch:'owned',
            targetUrl:'https://chatgpt.com/c/a',
            queue:['uncertain send','next'],
            currentMessage:'uncertain send',sendAttempt:1,
            submissionClickLatchedAt:Date.now()-20000,
            submissionClickSawBusy:false,
            userCountBefore:0,userTurnKeysBefore:[],
            recoveryReason:'Original reason',recoveryAttempt:2};
        const localControl={
            automationState:structuredClone(state),automationRunEpoch:state.runEpoch,
            automationUserStop:false,skipeonStopPriorityIntentV1:null,isRunning:true
        };
        const ctx=makeContext({
            chrome:{storage:{
                local:{get:async()=>structuredClone(localControl)},
                session:{get:async()=>({skipeonStopRecoveryFenceV1:null})}
            }},
            isRunning:true,
            resolveTargetTab:async()=>({id:33}),
            inspectConversation:async()=>({
                href:'https://chatgpt.com/c/a',
                busy:false,composerText:'',userCount:0,
                userTurnKeys:[],userTurnOrdinals:[],userTexts:[],
                errorText:null
            }),
            submissionAlreadyObserved:()=>false,
            persistState:async candidate=>{
                writes++;
                assert.equal(candidate.recoveryReason,'Possible submission retained; observing original conversation only. No further Send is permitted.');
                assert.equal(state.recoveryReason,'Original reason');
                assert.equal(state.recoveryAttempt,2);
                throw Error('storage refused pending Send receipt');
            },
            enterRecovery:async current=>{
                recoveries++;
                assert.equal(current.recoveryReason,'Original reason');
                current.status='STOPPED';return false;
            },
            clickOrConfirmSubmission:async()=>{clicks++;}
        });
        evaluate(ctx,between('async function reconcileOrSubmit(',
            'async function observeResponse('));
        await ctx.reconcileOrSubmit(state);
        assert.equal(writes,1);
        assert.equal(recoveries,1);
        assert.equal(clicks,0);
        assert.equal(state.recoveryReason,'Original reason');
        assert.equal(state.submissionClickLatchedAt!==null,true);
        assert.deepEqual([...state.queue],['uncertain send','next']);
    });

    await test('Unexpected controller exception cannot publish recovery data on rejected storage commit',async()=>{
        let persisted=0,notified=0;
        const state={status:'RUNNING',phase:'WAITING',
            queue:['possible send','next'],
            recoveryReason:'before fault',recoveryAttempt:3,
            lastControllerError:null};
        const ctx=makeContext({
            isRunning:false,executionPromise:null,lockedTabId:null,
            processQueue:async()=>{throw Error('controller fault');},
            persistState:async candidate=>{
                persisted++;
                assert.equal(candidate.recoveryAttempt,4);
                assert.match(candidate.lastControllerError.message,/controller fault/);
                assert.equal(state.recoveryReason,'before fault');
                assert.equal(state.recoveryAttempt,3);
                assert.equal(state.lastControllerError,null);
                throw Error('storage refused controller recovery');
            },
            notifyPopup:()=>{notified++;},
            setTimeout:()=>0,
            ensureExecution:()=>{}
        });
        vm.runInContext(between('function runState(',
            'async function resolveTargetTab('),ctx);
        ctx.runState(state);
        await new Promise(resolve=>setImmediate(resolve));
        await new Promise(resolve=>setImmediate(resolve));
        assert.equal(persisted,1);
        assert.equal(notified,0);
        assert.equal(state.recoveryReason,'before fault');
        assert.equal(state.recoveryAttempt,3);
        assert.equal(state.lastControllerError,null);
        assert.equal(state.phase,'WAITING');
        assert.deepEqual([...state.queue],['possible send','next']);
    });

    await test('Accepted pending-Send metadata becomes visible only after committed storage',async()=>{
        let writes=0,notices=0,localControl=null;
        const state={status:'RUNNING',phase:'SUBMITTING',runEpoch:'run-review-owner',tabId:33,
            targetUrl:'https://chatgpt.com/c/a',
            queue:['latched send','next'],sourceSequence:['latched send','next'],repeatSequence:['latched send','next'],currentMessage:'latched send',
            submissionClickLatchedAt:Date.now()-20000,sendAttempt:1,
            userCountBefore:0,userTurnKeysBefore:[],
            recoveryReason:'old pending'};
        const ctx=makeContext({
            isRunning:true,chrome:{storage:{
                local:{get:async()=>structuredClone(localControl)},
                session:{get:async()=>({skipeonStopRecoveryFenceV1:null})}
            }},resolveTargetTab:async()=>({id:33}),
            inspectConversation:async()=>({
                href:'https://chatgpt.com/c/a',busy:false,composerText:'',
                userCount:0,userTurnKeys:[],userTurnOrdinals:[],
                userTexts:[],errorText:null
            }),
            submissionAlreadyObserved:()=>false,
            persistState:async candidate=>{
                writes++;
                assert.equal(candidate.recoveryReason,'Possible submission retained; observing original conversation only. No further Send is permitted.');
                assert.equal(state.recoveryReason,'old pending');
                localControl.automationState=structuredClone(candidate);
                return true;
            },
            sleep:async()=>{ctx.isRunning=false;},
            enterRecovery:async()=>{throw Error('no recovery necessary');}
        });
        vm.runInContext(between('function sameDurableSerializedOwners(', '\n}\n')+'\n}',ctx);
        localControl={automationState:structuredClone(state),automationRunEpoch:state.runEpoch,
          automationUserStop:false,skipeonStopPriorityIntentV1:null,isRunning:true};
        evaluate(ctx,between('async function reconcileOrSubmit(',
            'async function observeResponse('));
        await ctx.reconcileOrSubmit(state);
        assert.equal(writes,1);
        assert.equal(notices,0);
        assert.equal(state.recoveryReason,'Possible submission retained; observing original conversation only. No further Send is permitted.');
        assert.equal(state.phase,'SUBMITTING');
        assert.deepEqual([...state.queue],['latched send','next']);
    });

    await test('Accepted unexpected-controller recovery publishes one fenced receipt before watchdog continuation',async()=>{
        let writes=0,notices=0,scheduled=0;
        const state={status:'RUNNING',phase:'WAITING',
            queue:['possible send','next'],recoveryAttempt:2,
            recoveryReason:'prior',lastControllerError:null};
        const ctx=makeContext({
            isRunning:false,executionPromise:null,lockedTabId:null,
            processQueue:async()=>{throw Error('fault recovered');},
            persistState:async candidate=>{
                writes++;
                assert.equal(state.recoveryReason,'prior');
                assert.equal(candidate.recoveryAttempt,3);
                return true;
            },
            notifyPopup:action=>{
                if(action==='automationRecovering') notices++;
            },
            setTimeout:()=>{scheduled++;return 0;},
            ensureExecution:()=>{}
        });
        vm.runInContext(between('function runState(',
            'async function resolveTargetTab('),ctx);
        ctx.runState(state);
        await new Promise(resolve=>setImmediate(resolve));
        await new Promise(resolve=>setImmediate(resolve));
        assert.equal(writes,1);
        assert.equal(notices,1);
        assert.equal(scheduled,1);
        assert.equal(state.recoveryAttempt,3);
        assert.equal(state.recoveryReason,'Automation controller recovered from an unexpected failure.');
        assert.equal(state.lastControllerError.message,'CONTROLLER_EXECUTION_FAILURE');
        assert.equal(state.phase,'WAITING');
    });

    await test('Native composer form submits when no semantic Send button exists',async()=>{
        let formSubmits=0,submitted=false;
        const dims={width:100,height:24,top:150,left:150};
        const capturedFormEvents=new Map();
        const form={
            querySelectorAll:()=>[],
            contains:()=>false,
            addEventListener:(name,fn)=>{capturedFormEvents.set(name,fn);},
            removeEventListener:(name,fn)=>{
                if(capturedFormEvents.get(name)===fn)capturedFormEvents.delete(name);
            },
            requestSubmit:()=>{
                formSubmits++;
                capturedFormEvents.get('submit')?.({target:form,submitter:null});
                submitted=true;
            }
        };
        const input={
            tagName:'DIV',innerText:'Queued content',textContent:'Queued content',
            focus:()=>{},dispatchEvent:()=>{},
            getBoundingClientRect:()=>dims,
            closest:s=>s==='form'?form:null
        };
        const turn={
            innerText:'You said: Queued content',
            textContent:'You said: Queued content',
            querySelectorAll:()=>[],querySelector:()=>null,closest:()=>null
        };
        const main={querySelectorAll:()=>[]};
        const doc={
            body:main,
            querySelector:s=>s==='main'?main:null,
            querySelectorAll:s=>{
                if(s==='[data-message-author-role="user"]')return submitted?[turn]:[];
                if(s==='form div[contenteditable="true"]')return [input];
                return [];
            }
        };
        let clock=1000;
        class FakeDate extends Date {static now(){return clock;}}
        const browserState={
            status:'RUNNING',phase:'SUBMITTING',runEpoch:'form-owner',
            tabId:33,targetUrl:'https://chatgpt.com/c/a',
            queue:['Queued content'],currentMessage:'Queued content',
            userCountBefore:0,userTurnKeysBefore:[],
            sendAttempt:1,submissionClickLatchedAt:900,
            dispatchObservationToken:'test-boundary',dispatchObservationIntentAt:900
        };
        const ctx=makeContext({
            Date:FakeDate,
            crypto:require('node:crypto').webcrypto,
            TextEncoder,
            // The real Chrome read deadline only fires if injection stalls,
            // never synchronously before a rapidly fulfilled browser call.
            // Preserve short deterministic DOM observation intervals.
            setTimeout:(callback,ms)=>{
                if(ms>=40000)return 99999;
                clock+=ms;callback();return 1;
            },
            document:doc,
            window:{getComputedStyle:()=>({display:'block',visibility:'visible',opacity:'1'})},
            chrome:{
                scripting:{executeScript:async({func,args})=>[{result:await func(...args)}]},
                storage:{local:{get:async()=>({automationUserStop:false,
                    automationRunEpoch:'form-owner',automationState:browserState})}}
            }
        });
        evaluate(ctx,between('async function clickOrConfirmSubmission(', 'async function reconcileOrSubmit('));
        const result=await ctx.clickOrConfirmSubmission(browserState,{verifiedOnly:true});
        assert.equal(result.submitted,true);
        assert.equal(formSubmits,1);

        // Navigation can race with the asynchronous Stop/epoch read after
        // composer validation. The final guard must prevent a second click.
        submitted=false;
        ctx.location.href='https://chatgpt.com/c/a';
        ctx.chrome.storage.local.get=async()=>{
            ctx.location.href='https://chatgpt.com/c/foreign';
            return {automationUserStop:false,automationRunEpoch:'form-owner',
                automationState:browserState};
        };
        const navigated=await ctx.clickOrConfirmSubmission(browserState,{verifiedOnly:true});
        assert.equal(navigated.targetMismatch,true);
        assert.equal(navigated.clicked,false);
        assert.equal(formSubmits,1);

        // Generation can restart while checking the final Stop/epoch gate.
        // No composer send may interrupt it after that asynchronous read.
        let lateBusy=false;
        const visibleStop={
            getBoundingClientRect:()=>dims,
            getAttribute:()=>null
        };
        main.querySelectorAll=selector=>
            lateBusy && selector==='button[data-testid="stop-button"]'
                ? [visibleStop] : [];
        ctx.location.href='https://chatgpt.com/c/a';
        ctx.chrome.storage.local.get=async()=>{
            lateBusy=true;
            return {automationUserStop:false,automationRunEpoch:'form-owner',
                automationState:browserState};
        };
        const newlyBusy=await ctx.clickOrConfirmSubmission(browserState,{verifiedOnly:true});
        assert.equal(newlyBusy.clicked,false);
        assert.equal(newlyBusy.uncertain,true);
        assert.match(newlyBusy.reason,/response restarted/);
        assert.equal(formSubmits,1);

        // No captured submit observer means browser form dispatch is
        // non-provable. The production source must refuse requestSubmit.
        const beforeObserverDenied=formSubmits;
        const listener= form.addEventListener;
        form.addEventListener=undefined;
        submitted=false;lateBusy=false;
        ctx.location.href='https://chatgpt.com/c/a';
        ctx.chrome.storage.local.get=async()=>({
            automationUserStop:false,automationRunEpoch:'form-owner',
            automationState:browserState
        });
        const withoutObserver=await ctx.clickOrConfirmSubmission(
            browserState,{verifiedOnly:true});
        assert.equal(withoutObserver.submitted,false);
        assert.equal(withoutObserver.clicked,false);
        assert.equal(withoutObserver.preSendCause,'FORM_OBSERVER_UNAVAILABLE');
        assert.equal(formSubmits,beforeObserverDenied);
        form.addEventListener=listener;

        // Explicit Stop must be checked against persisted storage before
        // the irreversible requestSubmit even when the canonical intent
        // is already latched.
        ctx.chrome.storage.local.get=async()=>({
            automationUserStop:true,automationRunEpoch:'form-owner',
            automationState:browserState
        });
        const stopped=await ctx.clickOrConfirmSubmission(
            browserState,{verifiedOnly:true});
        assert.equal(stopped.submitted,false);
        assert.equal(stopped.clicked,false);
        assert.equal(formSubmits,beforeObserverDenied);

        // An obsolete run epoch cannot steal a durable Send intent.
        ctx.chrome.storage.local.get=async()=>({
            automationUserStop:false,automationRunEpoch:'foreign-epoch',
            automationState:browserState
        });
        const foreignEpoch=await ctx.clickOrConfirmSubmission(
            browserState,{verifiedOnly:true});
        assert.equal(foreignEpoch.submitted,false);
        assert.equal(foreignEpoch.clicked,false);
        assert.equal(formSubmits,beforeObserverDenied);
    });


    await test('Failed Send click changes strategy to native form resubmit after editor resync',async()=>{
        let formSubmits=0,buttonClicks=0,nativeInserts=0,selected=false;
        let submitted=false,clock=1000;
        class FakeDate extends Date {static now(){return clock;}}
        const dims={width:100,height:24,top:150,left:150};
        const send={
            disabled:false,innerText:'',textContent:'',
            getBoundingClientRect:()=>dims,
            getAttribute:k=>k==='data-testid'?'send-button':null,
            click:()=>{buttonClicks++;}
        };
        const form={
            querySelectorAll:()=>[send],contains:x=>x===send,
            requestSubmit:()=>{formSubmits++;submitted=true;}
        };
        const input={
            tagName:'DIV',innerText:'Queued content',textContent:'Queued content',
            focus:()=>{},dispatchEvent:()=>{},
            getBoundingClientRect:()=>dims,
            closest:s=>s==='form'?form:null
        };
        const turn={
            innerText:'You said: Queued content',
            textContent:'You said: Queued content',
            querySelectorAll:()=>[],querySelector:()=>null,closest:()=>null
        };
        const main={querySelectorAll:s=>s==='button'?[send]:[]};
        const doc={
            body:main,querySelector:s=>s==='main'?main:null,
            querySelectorAll:s=>{
                if(s==='[data-message-author-role="user"]')return submitted?[turn]:[];
                if(s==='form div[contenteditable="true"]')return [input];
                if(s.startsWith('button[data-testid='))return [send];
                return [];
            },
            createRange:()=>({selectNodeContents:()=>{selected=true;}}),
            execCommand:(_cmd,_show,chunk)=>{
                nativeInserts++;
                input.innerText=selected?chunk:input.innerText+chunk;
                selected=false;return true;
            }
        };
        class MockEvent{constructor(){}}
        const ctx=makeContext({
            Date:FakeDate,setTimeout:(fn,ms)=>{clock+=ms;fn();},
            document:doc,InputEvent:MockEvent,Event:MockEvent,
            window:{
                getComputedStyle:()=>({display:'block',visibility:'visible',opacity:'1'}),
                getSelection:()=>({removeAllRanges:()=>{},addRange:()=>{}})
            },
            chrome:{
                scripting:{executeScript:async({func,args})=>[{result:await func(...args)}]},
                storage:{local:{get:async()=>({automationUserStop:false})}}
            }
        });
        evaluate(ctx,between('async function clickOrConfirmSubmission(', 'async function reconcileOrSubmit('));
        const result=await ctx.clickOrConfirmSubmission({
            tabId:3,currentMessage:'Queued content',userCountBefore:0,
            userTurnKeysBefore:[],automaticSendRecoveries:1
        });
        assert.equal(result.submitted,true);
        assert.equal(formSubmits,1);
        assert.equal(buttonClicks,0);
        assert.ok(nativeInserts>=1);
    });


    await test('Queue completion with uncertain sends is not counted as success',async()=>{
        const events=[];
        let statsWrites=0,paused=0;
        const ctx=makeContext({
            isRunning:true,
            persistState:async()=>true,
            clearRecovery:()=>{},
            stopHeartbeat:async()=>{paused++;},
            notifyPopup:(action,payload)=>{events.push({action,payload});},
            serializedStorageMutation:async()=>{statsWrites++;throw Error('Do not increment success count');}
        });
        evaluate(ctx,queueRunner);
        const s={
            status:'RUNNING',phase:'READY',queue:[],
            unresolvedSubmissions:[{message:'possibly committed',kind:'UNCERTAIN_CLICK_TIMEOUT'}]
        };
        await ctx.processQueue(s);
        assert.equal(s.status,'COMPLETED_WITH_UNRESOLVED');
        assert.equal(s.unresolvedSubmissions.length,1);
        assert.equal(statsWrites,0);
        assert.equal(paused,1);
        assert.equal(events.length,1);
        assert.equal(events[0].payload.unresolvedCount,1);
    });


    await test('Start on same active remaining queue self-heals by reusing existing owner',async()=>{
        const prior={status:'RUNNING',tabId:33,
            targetUrl:'https://chatgpt.com/c/same',runEpoch:'old-epoch',
            phase:'SUBMITTING',submissionClickLatchedAt:123,
            queue:['remaining-one','remaining-two']};
        let replaced=0,resumes=0;
        const ctx=makeContext({
            AUTOMATION_STATE_KEY:'automationState',
            AUTOMATION_STOP_KEY:'automationUserStop',
            normalizeChatTargetUrl:v=>v,
            startSequence:async()=>{replaced++;},
            ensureExecution:()=>{resumes++;},
            chrome:{
                tabs:{get:async()=>({id:33,url:'https://chatgpt.com/c/same'})},
                storage:{local:{get:async()=>({
                    automationState:prior,isRunning:true,automationUserStop:false,
                    automationRunEpoch:'old-epoch'
                })}}
            }
        });
        evaluate(ctx,between('// Serialize popup Start intents.','chrome.runtime.onMessage.addListener('));
        const result=await ctx.startOrRecoverSequence({
            tabId:33,messages:['already done','remaining-one','remaining-two']
        });
        assert.equal(result.resumed,true);
        assert.equal(replaced,0);
        assert.equal(resumes,1);
        assert.equal(prior.runEpoch,'old-epoch');
        assert.equal(prior.submissionClickLatchedAt,123);
        assert.equal(prior.queue.length,2);
    });

    await test('Different Start fences current epoch and archives entire pending queue',async()=>{
        const prior={status:'RUNNING',tabId:33,
            targetUrl:'https://chatgpt.com/c/old',runEpoch:'old-epoch',
            phase:'WAITING',currentMessage:'possibly sent',
            submissionClickLatchedAt:123,queue:['possibly sent','old next'],
            unresolvedSubmissions:[{message:'earlier uncertain',kind:'prior'}]};
        const store={automationState:prior,isRunning:true,
            automationUserStop:false,automationRunEpoch:'old-epoch',
            automationSupersededRuns:[]};
        let launches=0;
        const ctx=makeContext({
            executionPromise:Promise.resolve(),
            isRunning:true,restoreInFlight:false,startInFlight:false,
            AUTOMATION_STATE_KEY:'automationState',
            AUTOMATION_STOP_KEY:'automationUserStop',
            AUTOMATION_EPOCH_KEY:'automationRunEpoch',
            normalizeChatTargetUrl:v=>v,
            serializedStorageMutation:fn=>fn(),
            durableStateFingerprint:()=> 'fp',
            lastStateFingerprint:null,lastStateWrittenAt:0,
            redundantMessageCacheRemoved:false,
            startHeartbeat:async()=>{},
            awaitPostRebootQuiescence:async()=>{},
            runState:()=>{launches++;},
            chrome:{
                tabs:{get:async()=>({id:33,url:'https://chatgpt.com/c/new'})},
                storage:{local:{
                    get:async()=>store,
                    set:async values=>Object.assign(store,values)
                }}
            }
        });
        evaluate(ctx,between('async function startSequence(', 'async function stopSequence('));
        await ctx.startSequence({
            tabId:33,messages:['possibly sent','new item'],
            replaceRunning:true
        });
        const now=store.automationState;
        assert.equal(store.automationRunEpoch,'test-run-epoch');
        assert.equal(now.runEpoch,'test-run-epoch');
        assert.equal(now.status,'RUNNING');
        assert.equal(now.queue.length,1);
        assert.equal(now.queue[0],'new item');
        assert.equal(now.unresolvedSubmissions.length,2);
        assert.equal(now.unresolvedSubmissions[1].kind,'SUPERSEDED_IN_FLIGHT');
        assert.equal(now.unresolvedSubmissions[1].replayAllowed,false);
        assert.equal(store.automationSupersededRuns.length,1);
        assert.equal(store.automationSupersededRuns[0].queue.length,2);
        assert.equal(store.automationSupersededRuns[0].runEpoch,'old-epoch');
        assert.equal(ctx.isRunning,false);
        await new Promise(resolve=>setImmediate(resolve));
        assert.equal(launches,1);
    });

    await test('Two concurrent Start commands serialize and second resumes first',async()=>{
        const store={isRunning:false,automationUserStop:true,automationState:null};
        let starts=0;
        const ctx=makeContext({
            executionPromise:null,isRunning:false,restoreInFlight:false,
            AUTOMATION_STATE_KEY:'automationState',
            AUTOMATION_STOP_KEY:'automationUserStop',
            normalizeChatTargetUrl:v=>v,
            startSequence:async(req)=>{
                starts++;
                await new Promise(resolve=>setImmediate(resolve));
                Object.assign(store,{
                    isRunning:true,automationUserStop:false,
                    automationRunEpoch:'first-epoch',
                    automationState:{status:'RUNNING',queue:[...req.messages],
                        targetUrl:'https://chatgpt.com/c/same',tabId:req.tabId,
                        runEpoch:'first-epoch'}
                });
            },
            ensureExecution:()=>{},
            chrome:{
                tabs:{get:async()=>({id:33,url:'https://chatgpt.com/c/same'})},
                storage:{local:{get:async()=>store}}
            }
        });
        evaluate(ctx,between('// Serialize popup Start intents.','chrome.runtime.onMessage.addListener('));
        const [first,second]=await Promise.all([
            ctx.startOrRecoverSequence({tabId:33,messages:['a','b']}),
            ctx.startOrRecoverSequence({tabId:33,messages:['a','b']})
        ]);
        assert.equal(first.replaced,false);
        assert.equal(second.resumed,true);
        assert.equal(starts,1);
    });

    await test('Start on navigated different ChatGPT chat is replacement not mistaken resume',async()=>{
        let replaces=0;
        const ctx=makeContext({
            AUTOMATION_STATE_KEY:'automationState',
            AUTOMATION_STOP_KEY:'automationUserStop',
            normalizeChatTargetUrl:v=>v,
            startSequence:async(req)=>{assert.equal(req.replaceRunning,true);replaces++;},
            ensureExecution:()=>{},
            chrome:{
                tabs:{get:async()=>({id:33,url:'https://chatgpt.com/c/changed'})},
                storage:{local:{get:async()=>({
                    isRunning:true,automationUserStop:false,
                    automationState:{status:'RUNNING',tabId:33,
                        targetUrl:'https://chatgpt.com/c/old',queue:['a','b']}
                })}}
            }
        });
        evaluate(ctx,between('// Serialize popup Start intents.','chrome.runtime.onMessage.addListener('));
        const result=await ctx.startOrRecoverSequence({tabId:33,messages:['a','b']});
        assert.equal(result.replaced,true);
        assert.equal(replaces,1);
    });


    await test('Same named conversation on new tab resumes queue without replacing owner',async()=>{
        let replacements=0;
        const ctx=makeContext({
            AUTOMATION_STATE_KEY:'automationState',
            AUTOMATION_STOP_KEY:'automationUserStop',
            normalizeChatTargetUrl:v=>v,
            startSequence:async()=>{replacements++;},
            ensureExecution:()=>{},
            chrome:{
                tabs:{get:async()=>({id:88,url:'https://chatgpt.com/c/same'})},
                storage:{local:{get:async()=>({
                    isRunning:true,automationUserStop:false,
                    automationState:{status:'RUNNING',tabId:33,
                        targetUrl:'https://chatgpt.com/c/same',
                        queue:['pending']}
                })}}
            }
        });
        evaluate(ctx,between('// Serialize popup Start intents.','chrome.runtime.onMessage.addListener('));
        const result=await ctx.startOrRecoverSequence({
            tabId:88,messages:['pending']
        });
        assert.equal(result.resumed,true);
        assert.equal(replacements,0);
    });


    await test('Stale isRunning mirror is repaired rather than duplicating the active run',async()=>{
        const stored={automationUserStop:false,isRunning:false,
            automationRunEpoch:'active-id',
            automationState:{status:'RUNNING',phase:'SUBMITTING',
                runEpoch:'active-id',tabId:33,
                targetUrl:'https://chatgpt.com/c/same',
                queue:['still pending']}};
        let launches=0,writes=0;
        const ctx=makeContext({
            AUTOMATION_STATE_KEY:'automationState',
            AUTOMATION_STOP_KEY:'automationUserStop',
            normalizeChatTargetUrl:v=>v,
            serializedStorageMutation:fn=>fn(),
            startSequence:async()=>{launches++;},
            ensureExecution:()=>{},
            chrome:{
                tabs:{get:async()=>({id:33,url:'https://chatgpt.com/c/same'})},
                storage:{local:{
                    get:async()=>stored,
                    set:async values=>{writes++;Object.assign(stored,values);}
                }}
            }
        });
        evaluate(ctx,between('// Serialize popup Start intents.','chrome.runtime.onMessage.addListener('));
        const result=await ctx.startOrRecoverSequence({
            tabId:33,messages:['still pending']
        });
        assert.equal(result.resumed,true);
        assert.equal(launches,0);
        assert.equal(writes,1);
        assert.equal(stored.isRunning,true);
        assert.equal(stored.automationState.runEpoch,'active-id');
    });

    await test('Stale worker after durable Stop is transparently superseded',async()=>{
        let supersedes=0;
        const ctx=makeContext({
            executionPromise:Promise.resolve(),
            AUTOMATION_STATE_KEY:'automationState',
            AUTOMATION_STOP_KEY:'automationUserStop',
            normalizeChatTargetUrl:v=>v,
            startSequence:async(req)=>{
                assert.equal(req.replaceRunning,true);
                supersedes++;
            },
            ensureExecution:()=>{},
            chrome:{storage:{local:{get:async()=>({
                isRunning:false,automationUserStop:true,
                automationState:{status:'STOPPED',queue:['prior']}
            })}}}
        });
        evaluate(ctx,between('// Serialize popup Start intents.','chrome.runtime.onMessage.addListener('));
        const result=await ctx.startOrRecoverSequence({
            tabId:33,messages:['replacement']
        });
        assert.equal(result.recovered,true);
        assert.equal(supersedes,1);
    });

    await test('Replaced stopped predecessor is archived before new queue becomes active',async()=>{
        const previous={status:'STOPPED',phase:'READY',runEpoch:'old',
            targetUrl:'https://chatgpt.com/c/same',tabId:33,
            queue:['old pending'],requiresReview:false};
        const store={automationUserStop:true,isRunning:false,
            automationState:previous,automationRunEpoch:null};
        const ctx=makeContext({
            executionPromise:Promise.resolve(),
            isRunning:false,restoreInFlight:false,startInFlight:false,
            AUTOMATION_STATE_KEY:'automationState',
            AUTOMATION_STOP_KEY:'automationUserStop',
            AUTOMATION_EPOCH_KEY:'automationRunEpoch',
            normalizeChatTargetUrl:v=>v,
            serializedStorageMutation:fn=>fn(),
            durableStateFingerprint:()=> 'fp',
            lastStateFingerprint:null,lastStateWrittenAt:0,
            redundantMessageCacheRemoved:false,
            startHeartbeat:async()=>{},
            awaitPostRebootQuiescence:async()=>{},
            runState:()=>{},
            chrome:{
                tabs:{get:async()=>({id:33,url:'https://chatgpt.com/c/same'})},
                storage:{local:{
                    get:async()=>store,
                    set:async changes=>Object.assign(store,changes)
                }}
            }
        });
        evaluate(ctx,between('async function startSequence(', 'async function stopSequence('));
        await ctx.startSequence({
            tabId:33,messages:['new'],
            replaceRunning:true
        });
        assert.equal(store.automationState.queue[0],'new');
        assert.equal(store.automationSupersededRuns.length,1);
        assert.equal(store.automationSupersededRuns[0].queue[0],'old pending');
    });


    await test('Stale RUNNING storage mirror auto-recovers on watchdog without Start',async()=>{
        const state={schema:5,status:'RUNNING',phase:'READY',queue:['still owed'],
            runEpoch:'owned-epoch',startedAt:88,tabId:2,targetUrl:'https://chatgpt.com/c/a'};
        const store={automationState:state,automationUserStop:false,
            automationRunEpoch:'owned-epoch',isRunning:false};
        let starts=0,notices=0;
        const ctx=makeContext({
            isRunning:false,executionPromise:null,restoreInFlight:false,
            AUTOMATION_STATE_KEY:'automationState',AUTOMATION_STOP_KEY:'automationUserStop',
            AUTOMATION_EPOCH_KEY:'automationRunEpoch',
            serializedStorageMutation:fn=>fn(),
            startHeartbeat:async()=>{},awaitPostRebootQuiescence:async()=>{},
            runState:()=>{starts++;},
            notifyPopup:()=>{notices++;},
            chrome:{storage:{local:{
                get:async()=>store,set:async value=>Object.assign(store,value)
            },session:{get:async()=>({skipeonStopRecoveryFenceV1:null})}}}
        });
        evaluate(ctx,between('function verifiedRebootTabOwnerShape(', '\n}\n')+'\n}');
        evaluate(ctx,between('async function migrateLegacyQueueSchema(', 'function runState('));
        ctx.ensureExecution();
        for(let settle=0;settle<24;settle++) await new Promise(resolve=>setImmediate(resolve));
        assert.equal(store.isRunning,true);
        assert.equal(starts,1);
        assert.equal(notices,1);
        assert.equal(state.runEpoch,'owned-epoch');
        assert.deepEqual(state.queue,['still owed']);
    });

    await test('Mirror recovery rejects mismatched current epoch and does not mutate queue',async()=>{
        const state={schema:5,status:'RUNNING',phase:'READY',queue:['old work'],
            runEpoch:'obsolete',startedAt:88};
        const store={automationState:state,automationUserStop:false,
            automationRunEpoch:'successor',isRunning:false};
        let writes=0,starts=0;
        const ctx=makeContext({
            isRunning:false,executionPromise:null,restoreInFlight:false,
            AUTOMATION_STATE_KEY:'automationState',AUTOMATION_STOP_KEY:'automationUserStop',
            AUTOMATION_EPOCH_KEY:'automationRunEpoch',
            serializedStorageMutation:fn=>fn(),
            runState:()=>{starts++;},
            chrome:{storage:{local:{
                get:async()=>store,set:async()=>{writes++;}
            }}}
        });
        evaluate(ctx,between('async function migrateLegacyQueueSchema(', 'function runState('));
        ctx.ensureExecution();
        await new Promise(resolve=>setImmediate(resolve));
        assert.equal(writes,0);
        assert.equal(starts,0);
        assert.equal(store.isRunning,false);
    });

    await test('Saved variables interpolate without popup and missing bindings are detected',async()=>{
        const ctx=makeContext({});
        evaluate(ctx,between('function resolveQueuedPromptVariables(', 'function recoveryDelay('));
        const a=ctx.resolveQueuedPromptVariables('Send {{project}} to {{recipient}}',
            {project:'Test Plan',recipient:'Agent'});
        assert.equal(a.text,'Send Test Plan to Agent');
        assert.equal(a.missing.length,0);
        const b=ctx.resolveQueuedPromptVariables('Use {{unbound}} and {{known}}',
            {known:'yes'});
        assert.equal(b.text,'Use {{unbound}} and yes');
        assert.equal(b.missing[0],'unbound');
    });

    await test('Unbound variable is durably deferred and remaining prompts launch',async()=>{
        const store={isRunning:false,automationUserStop:false,
            automationVariables:{known:'A'}};
        const ctx=makeContext({
            executionPromise:null,isRunning:false,restoreInFlight:false,startInFlight:false,
            AUTOMATION_STATE_KEY:'automationState',AUTOMATION_STOP_KEY:'automationUserStop',
            AUTOMATION_EPOCH_KEY:'automationRunEpoch',
            normalizeChatTargetUrl:v=>v,serializedStorageMutation:fn=>fn(),
            durableStateFingerprint:()=> 'f',lastStateFingerprint:null,
            lastStateWrittenAt:0,redundantMessageCacheRemoved:false,
            startHeartbeat:async()=>{},awaitPostRebootQuiescence:async()=>{},
            runState:()=>{},
            chrome:{tabs:{get:async()=>({id:33,url:'https://chatgpt.com/c/a'})},
                storage:{local:{get:async()=>store,
                    set:async changes=>Object.assign(store,changes)}}}
        });
        evaluate(ctx,between('async function startSequence(', 'async function stopSequence('));
        await ctx.startSequence({tabId:33,messages:[
            'hello {{missing}}','send {{known}}', 'plain'
        ]});
        assert.deepEqual([...store.automationState.queue],['send A','plain']);
        assert.equal(store.automationState.unresolvedSubmissions.length,1);
        assert.equal(store.automationState.unresolvedSubmissions[0].kind,'UNBOUND_QUEUE_VARIABLE');
        assert.equal(store.automationState.unresolvedSubmissions[0].possibleSubmission,false);
    });


    await test('Older unresolved debt does not mark a new clean queue as failed',async()=>{
        const events=[],writes=[];
        const ctx=makeContext({
            isRunning:true,clearRecovery:()=>{},persistState:async()=>true,
            stopHeartbeat:async()=>{},
            notifyPopup:(a,data)=>events.push({a,data}),
            AUTOMATION_EPOCH_KEY:'automationRunEpoch',
            serializedStorageMutation:fn=>fn(),
            chrome:{storage:{local:{
                get:async()=>({automationRunEpoch:'new-run',successCount:0,reviewStatus:'never'}),
                set:async value=>writes.push(value)
            }}}
        });
        evaluate(ctx,queueRunner);
        const s={status:'RUNNING',phase:'READY',queue:[],runEpoch:'new-run',
            unresolvedSubmissions:[{message:'from old run',runEpoch:'older'}],
            runUnresolvedStartCount:1};
        await ctx.processQueue(s);
        assert.equal(s.status,'COMPLETED');
        assert.equal(events[0].data.historicalUnresolvedCount,1);
        assert.equal(events[0].data.successCount,1);
        assert.equal(writes[0].successCount,1);
        assert.equal(s.unresolvedSubmissions.length,1);
    });

    await test('Current unresolved count excludes older stored unresolved items',async()=>{
        const events=[];
        const ctx=makeContext({
            isRunning:true,clearRecovery:()=>{},persistState:async()=>true,
            stopHeartbeat:async()=>{},
            notifyPopup:(a,data)=>events.push({a,data}),
            serializedStorageMutation:async()=>{throw Error('Partial queue must not count success');}
        });
        evaluate(ctx,queueRunner);
        const s={status:'RUNNING',phase:'READY',queue:[],
            unresolvedSubmissions:[{message:'old'},{message:'current'}],
            runUnresolvedStartCount:1};
        await ctx.processQueue(s);
        assert.equal(s.status,'COMPLETED_WITH_UNRESOLVED');
        assert.equal(events[0].data.unresolvedCount,1);
        assert.equal(events[0].data.historicalUnresolvedCount,1);
    });

    await test('Legacy STOPPED in-flight item missing currentMessage is not replayed',async()=>{
        const previous={status:'STOPPED',phase:'STOPPED',runEpoch:'old',
            targetUrl:'https://chatgpt.com/c/same',tabId:33,
            queue:['might already be sent','next'],
            requiresReview:true,lastAttemptOutcome:{kind:'STOPPED_IN_FLIGHT'}};
        const store={automationUserStop:true,isRunning:false,
            automationState:previous,automationRunEpoch:null};
        const ctx=makeContext({
            executionPromise:null,isRunning:false,restoreInFlight:false,startInFlight:false,
            AUTOMATION_STATE_KEY:'automationState',AUTOMATION_STOP_KEY:'automationUserStop',
            AUTOMATION_EPOCH_KEY:'automationRunEpoch',
            normalizeChatTargetUrl:v=>v,
            serializedStorageMutation:fn=>fn(),
            durableStateFingerprint:()=> 'fp',
            lastStateFingerprint:null,lastStateWrittenAt:0,
            redundantMessageCacheRemoved:false,
            startHeartbeat:async()=>{},awaitPostRebootQuiescence:async()=>{},runState:()=>{},
            chrome:{tabs:{get:async()=>({id:33,url:'https://chatgpt.com/c/same'})},
                storage:{local:{get:async()=>store,
                    set:async changes=>Object.assign(store,changes)}}}
        });
        evaluate(ctx,between('async function startSequence(', 'async function stopSequence('));
        await ctx.startSequence({tabId:33,messages:['might already be sent','next']});
        assert.deepEqual([...store.automationState.queue],['next']);
        assert.equal(store.automationState.unresolvedSubmissions[0].message,'might already be sent');
        assert.equal(store.automationState.unresolvedSubmissions[0].replayAllowed,false);
        assert.equal(store.automationSupersededRuns[0].queue.length,2);
    });

    await test('Identical active queue resumes even with an unbound-variable prefix',async()=>{
        let restarts=0;
        const ctx=makeContext({
            AUTOMATION_STATE_KEY:'automationState',AUTOMATION_STOP_KEY:'automationUserStop',
            normalizeChatTargetUrl:v=>v,
            startSequence:async()=>{restarts++;},
            ensureExecution:()=>{},
            chrome:{
                tabs:{get:async()=>({id:33,url:'https://chatgpt.com/c/same'})},
                storage:{local:{get:async()=>({
                    isRunning:true,automationUserStop:false,automationVariables:{},
                    automationState:{status:'RUNNING',tabId:33,
                        targetUrl:'https://chatgpt.com/c/same',queue:['ready prompt']}
                })}}
            }
        });
        evaluate(ctx,between('// Serialize popup Start intents.','chrome.runtime.onMessage.addListener('));
        const result=await ctx.startOrRecoverSequence({
            tabId:33,messages:['{{unbound}}','ready prompt']
        });
        assert.equal(result.resumed,true);
        assert.equal(restarts,0);
    });


    await test('Mismatched durable epoch triggers safe takeover rather than false resume',async()=>{
        let takeovers=0;
        const ctx=makeContext({
            AUTOMATION_STATE_KEY:'automationState',
            AUTOMATION_STOP_KEY:'automationUserStop',
            AUTOMATION_EPOCH_KEY:'automationRunEpoch',
            normalizeChatTargetUrl:v=>v,
            startSequence:async req=>{
                assert.equal(req.replaceRunning,true);
                takeovers++;
            },
            ensureExecution:()=>{},
            chrome:{storage:{local:{get:async()=>({
                automationUserStop:false,isRunning:true,
                automationRunEpoch:'new-owner',
                automationState:{status:'RUNNING',runEpoch:'stale-owner',
                    tabId:33,targetUrl:'https://chatgpt.com/c/same',
                    queue:['still pending']}
            })}}}
        });
        evaluate(ctx,between('// Serialize popup Start intents.','chrome.runtime.onMessage.addListener('));
        const result=await ctx.startOrRecoverSequence({
            tabId:33,messages:['still pending']
        });
        assert.equal(result.recovered,true);
        assert.equal(result.resumed,undefined);
        assert.equal(takeovers,1);
    });

    await test('Malformed duplicate Start is rejected before existing run can be touched',async()=>{
        let mutations=0;
        const ctx=makeContext({
            AUTOMATION_STATE_KEY:'automationState',
            AUTOMATION_STOP_KEY:'automationUserStop',
            startSequence:async()=>{mutations++;},
            ensureExecution:()=>{},
            chrome:{storage:{local:{get:async()=>{mutations++;return {};}}}}
        });
        evaluate(ctx,between('// Serialize popup Start intents.','chrome.runtime.onMessage.addListener('));
        await assert.rejects(
            ctx.startOrRecoverSequence({tabId:33,messages:['',123]}),
            /nonempty text prompts/
        );
        assert.equal(mutations,0);
    });


    await test('Atomic completion commits terminal state and success exactly once',async()=>{
        const store={automationRunEpoch:'e1',automationUserStop:false,
            automationState:admittedTerminalProof('e1'),
            successCount:2,showReviewBanner:true,isRunning:true};
        const writes=[],events=[];
        const ctx=makeContext({
            AUTOMATION_STATE_KEY:'automationState',AUTOMATION_STOP_KEY:'automationUserStop',
            AUTOMATION_EPOCH_KEY:'automationRunEpoch',
            serializedStorageMutation:fn=>fn(),
            stopHeartbeat:async()=>{},
            notifyPopup:(a,p)=>events.push([a,p]),
            chrome:{storage:{local:{
                get:async()=>store,
                set:async v=>{writes.push(v);Object.assign(store,v);}
            }}}
        });
        evaluateRealTerminalReceiptProof(ctx);
        evaluate(ctx,between('async function completeQueueOnce(', 'async function processQueue('));
        const candidate={...store.automationState};
        const result=await ctx.completeQueueOnce(candidate);
        assert.equal(result.newlyCommitted,true);
        assert.equal(candidate.status,'COMPLETED');
        assert.equal(candidate.completionAccounted,true);
        assert.equal(writes.length,1);
        assert.equal(writes[0].successCount,3);
        assert.equal(writes[0].isRunning,false);
        assert.equal(writes[0].automationState.status,'COMPLETED');
        assert.equal(writes[0].showReviewBanner,false);
        assert.equal(events.length,1);
        await ctx.completeQueueOnce(candidate);
        assert.equal(writes.length,1);
        assert.equal(events.length,1);
        assert.equal(store.successCount,3);
    });

    await test('Completion storage failure is retriable without an in-memory false finish',async()=>{
        const store={automationRunEpoch:'e2',automationUserStop:false,
            automationState:admittedTerminalProof('e2'),
            successCount:0,isRunning:true};
        let writes=0,notifications=0;
        const ctx=makeContext({
            AUTOMATION_STATE_KEY:'automationState',AUTOMATION_STOP_KEY:'automationUserStop',
            AUTOMATION_EPOCH_KEY:'automationRunEpoch',
            serializedStorageMutation:fn=>fn(),
            stopHeartbeat:async()=>{},
            notifyPopup:()=>{notifications++;},
            chrome:{storage:{local:{
                get:async()=>store,
                set:async v=>{
                    writes++;
                    if(writes===1)throw Error('simulated storage interruption');
                    Object.assign(store,v);
                }
            }}}
        });
        evaluateRealTerminalReceiptProof(ctx);
        evaluate(ctx,between('async function completeQueueOnce(', 'async function processQueue('));
        const state={...store.automationState};
        await assert.rejects(ctx.completeQueueOnce(state),/simulated storage interruption/);
        assert.equal(state.status,'RUNNING');
        assert.equal(store.successCount,0);
        await ctx.completeQueueOnce(state);
        assert.equal(state.status,'COMPLETED');
        assert.equal(store.successCount,1);
        assert.equal(notifications,1);
    });

    await test('Superseded epoch and explicit user Stop cannot finalize or count queue',async()=>{
        const store={automationRunEpoch:'successor',automationUserStop:false,
            automationState:{status:'RUNNING',queue:[],runEpoch:'obsolete'},successCount:4};
        let writes=0;
        const ctx=makeContext({
            AUTOMATION_STATE_KEY:'automationState',AUTOMATION_STOP_KEY:'automationUserStop',
            AUTOMATION_EPOCH_KEY:'automationRunEpoch',
            serializedStorageMutation:fn=>fn(),
            chrome:{storage:{local:{
                get:async()=>store,
                set:async()=>{writes++;}
            }}}
        });
        evaluate(ctx,between('async function completeQueueOnce(', 'async function processQueue('));
        const state={...store.automationState};
        assert.equal(await ctx.completeQueueOnce(state),null);
        assert.equal(writes,0);
        store.automationRunEpoch='obsolete';
        store.automationUserStop=true;
        assert.equal(await ctx.completeQueueOnce(state),null);
        assert.equal(writes,0);
        assert.equal(store.successCount,4);
    });

    await test('Partial completion preserves inherited debt and does not increment successes',async()=>{
        const store={automationRunEpoch:'e3',automationUserStop:false,
            automationState:{status:'RUNNING',queue:[],runEpoch:'e3',
                unresolvedSubmissions:[{message:'old',runEpoch:'previous'}, {message:'new',runEpoch:'e3'}],
                runUnresolvedStartCount:1},successCount:7};
        const notifications=[];
        const ctx=makeContext({
            AUTOMATION_STATE_KEY:'automationState',AUTOMATION_STOP_KEY:'automationUserStop',
            AUTOMATION_EPOCH_KEY:'automationRunEpoch',
            serializedStorageMutation:fn=>fn(),
            stopHeartbeat:async()=>{},
            notifyPopup:(a,p)=>notifications.push(p),
            chrome:{storage:{local:{
                get:async()=>store,
                set:async v=>Object.assign(store,v)
            }}}
        });
        evaluate(ctx,between('async function completeQueueOnce(', 'async function processQueue('));
        await ctx.completeQueueOnce({...store.automationState});
        assert.equal(store.automationState.status,'COMPLETED_WITH_UNRESOLVED');
        assert.equal(store.automationState.unresolvedSubmissions.length,2);
        assert.equal(store.successCount,7);
        assert.equal(notifications[0].unresolvedCount,1);
        assert.equal(notifications[0].historicalUnresolvedCount,1);
    });

    await test('Restored empty RUNNING queue finalizes without false success',async()=>{
        const store={automationRunEpoch:'e4',automationUserStop:false,isRunning:true,
            automationState:{schema:5,status:'RUNNING',queue:[],runEpoch:'e4'},
            successCount:0};
        const notifications=[];
        let wakes=0;
        const ctx=makeContext({
            isRunning:false,executionPromise:null,restoreInFlight:false,
            AUTOMATION_STATE_KEY:'automationState',AUTOMATION_STOP_KEY:'automationUserStop',
            AUTOMATION_EPOCH_KEY:'automationRunEpoch',
            serializedStorageMutation:fn=>fn(),
            stopHeartbeat:async()=>{wakes++;},
            notifyPopup:(a,p)=>notifications.push(p),
            chrome:{storage:{local:{
                get:async()=>store,
                set:async v=>Object.assign(store,v)
            }}}
        });
        evaluate(ctx,between('async function completeQueueOnce(', 'async function processQueue('));
        evaluate(ctx,between('async function migrateLegacyQueueSchema(', 'function runState('));
        ctx.ensureExecution();
        await new Promise(resolve=>setImmediate(resolve));
        assert.equal(store.automationState.status,'COMPLETED');
        assert.equal(store.automationState.completionAccounted,true);
        assert.equal(store.successCount,0,'legacy queue has no verified response proof');
        assert.equal(wakes,1);
        assert.equal(notifications.length,1);
        ctx.ensureExecution();
        await new Promise(resolve=>setImmediate(resolve));
        assert.equal(store.successCount,0,'legacy queue has no verified response proof');
    });


    await test('Legacy unkeyed completion requires matching startedAt and no newer epoch',async()=>{
        const store={automationUserStop:false,
            automationState:{status:'RUNNING',queue:[],startedAt:1234},
            successCount:0};
        const changes=[];
        const ctx=makeContext({
            AUTOMATION_STATE_KEY:'automationState',
            AUTOMATION_STOP_KEY:'automationUserStop',
            AUTOMATION_EPOCH_KEY:'automationRunEpoch',
            serializedStorageMutation:fn=>fn(),stopHeartbeat:async()=>{},
            notifyPopup:()=>{},
            chrome:{storage:{local:{
                get:async()=>store,
                set:async v=>{changes.push(v);Object.assign(store,v);}
            }}}
        });
        evaluate(ctx,between('async function completeQueueOnce(', 'async function processQueue('));
        assert.equal(await ctx.completeQueueOnce({
            status:'RUNNING',queue:[],startedAt:5678
        }),null);
        assert.equal(changes.length,0);
        await ctx.completeQueueOnce({status:'RUNNING',queue:[],startedAt:1234});
        assert.equal(changes.length,1);
        assert.equal(store.automationState.completionAccounted,true);
        assert.equal(store.successCount,0,'unkeyed completion has no verified response proof');
        // An obsolete unkeyed caller cannot finish a newly keyed run.
        store.automationState={status:'RUNNING',queue:[],runEpoch:'new',startedAt:1234};
        store.automationRunEpoch='new';
        assert.equal(await ctx.completeQueueOnce({
            status:'RUNNING',queue:[],startedAt:1234
        }),null);
        assert.equal(changes.length,1);
    });

    await test('Restored empty active queue with stale mirror finalizes without false success',async()=>{
        const store={automationRunEpoch:'e5',automationUserStop:false,
            isRunning:false,automationState:{schema:5,status:'RUNNING',
                queue:[],runEpoch:'e5'},successCount:5};
        const events=[];
        const ctx=makeContext({
            isRunning:false,executionPromise:null,restoreInFlight:false,
            AUTOMATION_STATE_KEY:'automationState',AUTOMATION_STOP_KEY:'automationUserStop',
            AUTOMATION_EPOCH_KEY:'automationRunEpoch',
            serializedStorageMutation:fn=>fn(),stopHeartbeat:async()=>{},
            notifyPopup:(a,p)=>events.push(a),
            chrome:{storage:{local:{
                get:async()=>store,
                set:async v=>Object.assign(store,v)
            }}}
        });
        evaluate(ctx,between('async function completeQueueOnce(', 'async function processQueue('));
        evaluate(ctx,between('async function migrateLegacyQueueSchema(', 'function runState('));
        ctx.ensureExecution();
        await new Promise(resolve=>setImmediate(resolve));
        assert.equal(store.automationState.status,'COMPLETED');
        assert.equal(store.automationState.completionAccounted,true);
        assert.equal(store.isRunning,false);
        assert.equal(store.successCount,5,'stale isRunning is not response proof');
        assert.equal(events.at(-1),'automationFinished');
    });


    await test('Navigated but still existing owned tab must not create a second chat',async()=>{
        const state={status:'RUNNING',runEpoch:'active',phase:'READY',
            tabId:12,targetUrl:'https://chatgpt.com/c/original',
            queue:['pending'],sendAttempt:0};
        let created=0;
        const ctx=makeContext({
            normalizeChatTargetUrl:v=>v,
            findTargetChatTab:async()=>null,
            chrome:{tabs:{
                get:async id=>({id,url:'https://chatgpt.com/c/other'}),
                query:async()=>[{id:12,url:'https://chatgpt.com/c/other'}],
                create:async()=>{created++;return {id:88,url:'https://chatgpt.com/c/original'};}
            },storage:{local:{get:async()=>({
                automationState:state,automationUserStop:false,
                automationRunEpoch:'active'
            })}}}
        });
        evaluate(ctx,resolveTab);
        assert.equal(await ctx.resolveTargetTab(state),null);
        assert.equal(created,0,'existing tab navigation must trigger recovery, not tab creation');
        assert.equal(state.tabId,12);
    });

    await test('Temporary tabs.get failure does not recreate a tab still listed by Chrome',async()=>{
        const state={status:'RUNNING',runEpoch:'active',phase:'READY',
            tabId:12,targetUrl:'https://chatgpt.com/c/original',
            queue:['pending'],sendAttempt:0};
        let created=0;
        const ctx=makeContext({
            normalizeChatTargetUrl:v=>v,
            findTargetChatTab:async()=>null,
            chrome:{tabs:{
                get:async()=>{throw Error('temporary Chrome lookup failed');},
                query:async()=>[{id:12,url:'https://chatgpt.com/c/other'}],
                create:async()=>{created++;return {id:88,url:'https://chatgpt.com/c/original'};}
            },storage:{local:{get:async()=>({
                automationState:state,automationUserStop:false,
                automationRunEpoch:'active'
            })}}}
        });
        evaluate(ctx,resolveTab);
        assert.equal(await ctx.resolveTargetTab(state),null);
        assert.equal(created,0,'a listed original tab is not physically missing');
    });

    await test('Lost exact ChatGPT conversation is automatically recreated without a popup',async()=>{
        const state={status:'RUNNING',runEpoch:'active',phase:'READY',
            tabId:12,targetUrl:'https://chatgpt.com/c/target',
            queue:['pending'],sendAttempt:2};
        const calls=[],saves=[];
        const ctx=makeContext({
            normalizeChatTargetUrl:v=>v,
            persistState:async s=>{saves.push([s.tabId,s.targetUrl]);return true;},
            findTargetChatTab:async()=>null,
            chrome:{
                tabs:{
                    get:async()=>{throw Error('No tab with id: 12');},
                    query:async()=>[],
                    create:async spec=>{
                        calls.push(spec);
                        return {id:77,url:spec.url};
                    }
                },
                storage:{local:{get:async()=>({
                    automationState:state,
                    automationUserStop:false,
                    automationRunEpoch:'active'
                })}}
            }
        });
        evaluate(ctx,resolveTab);
        const tab=await ctx.resolveTargetTab(state);
        assert.equal(tab.id,77);
        assert.equal(tab.url,'https://chatgpt.com/c/target');
        assert.equal(state.tabId,77);
        assert.equal(calls.length,1);
        assert.equal(calls[0].active,true);
        assert.equal(saves.length,1);
    });

    await test('Missing virgin chat tab is recreated only before any submission attempt',async()=>{
        const state={status:'RUNNING',runEpoch:'fresh',phase:'READY',
            tabId:12,targetUrl:'https://chatgpt.com/',queue:['pending'],
            sendAttempt:0};
        let creations=0;
        const ctx=makeContext({
            normalizeChatTargetUrl:v=>v,
            persistState:async()=>true,
            findTargetChatTab:async()=>null,
            chrome:{tabs:{
                get:async()=>{throw Error('No tab with id: 12');},
                query:async()=>[],
                create:async x=>{creations++;return {id:80,url:x.url};}
            },storage:{local:{get:async()=>({
                automationState:state,automationUserStop:false,
                automationRunEpoch:'fresh'
            })}}}
        });
        evaluate(ctx,resolveTab);
        const tab=await ctx.resolveTargetTab(state);
        assert.equal(tab.id,80);
        assert.equal(creations,1);
    });

    await test('Ambiguous lost new-chat submission never creates a duplicate conversation',async()=>{
        for(const blocked of [
            {phase:'SUBMITTING',submissionClickLatchedAt:15,sendAttempt:1},
            {phase:'READY',sendAttempt:1},
            {phase:'WAITING',currentMessage:'maybe sent',sendAttempt:1}
        ]){
            const state={status:'RUNNING',runEpoch:'active',tabId:12,
                targetUrl:'https://chatgpt.com/',queue:['pending'],...blocked};
            let creations=0;
            const ctx=makeContext({
                normalizeChatTargetUrl:v=>v,
                findTargetChatTab:async()=>null,
                chrome:{tabs:{
                    get:async()=>{throw Error('closed');},
                    query:async()=>[],
                    create:async()=>{creations++;return {id:90,url:'https://chatgpt.com/'};}
                },storage:{local:{get:async()=>({
                    automationState:state,automationUserStop:false,
                    automationRunEpoch:'active'
                })}}}
            });
            evaluate(ctx,resolveTab);
            assert.equal(await ctx.resolveTargetTab(state),null);
            assert.equal(creations,0);
        }
    });

    await test('Failed automatic tab recreation cannot publish uncommitted recovery reason',async()=>{
        const state={status:'RUNNING',phase:'READY',runEpoch:'owned',
            tabId:12,targetUrl:'https://chatgpt.com/c/a',
            queue:['pending'],recoveryReason:'original durable reason'};
        let createAttempts=0,writes=0;
        const ctx=makeContext({
            normalizeChatTargetUrl:v=>v,
            findTargetChatTab:async()=>null,
            chrome:{tabs:{
                get:async()=>{throw Error('No tab with id: 12');},
                query:async()=>[],
                create:async()=>{createAttempts++;
                    throw Error('Chrome tab creation unavailable');}
            },storage:{local:{
                get:async()=>({
                    automationState:state,automationUserStop:false,
                    automationRunEpoch:'owned'
                }),
                set:async()=>{writes++;}
            }}}
        });
        evaluate(ctx,resolveTab);
        assert.equal(await ctx.resolveTargetTab(state),null);
        assert.equal(createAttempts,1);
        assert.equal(writes,0);
        assert.equal(state.status,'RUNNING');
        assert.equal(state.phase,'READY');
        assert.equal(state.recoveryReason,'original durable reason');
        assert.deepEqual([...state.queue],['pending']);
        // The canonical READY controller calls enterRecovery when null
        // is returned, owning the later fenced recovery-reason write.
    });

    await test('Only actual ChatGPT conversation routes qualify as queue targets',async()=>{
        const ctx=makeContext();
        vm.runInContext(normalizeUrl,ctx);
        for(const valid of [
            ['https://chatgpt.com/','https://chatgpt.com/'],
            ['https://chatgpt.com/c/conversation-id?model=auto#foo',
             'https://chatgpt.com/c/conversation-id']
        ])assert.equal(ctx.normalizeChatTargetUrl(valid[0]),valid[1]);
        for(const invalid of [
            'https://chatgpt.com/settings',
            'https://chatgpt.com/share/abc',
            'https://chatgpt.com/library',
            'https://chatgpt.com/g/g-custom',
            'https://chatgpt.com/c/a/other',
            'https://chatgpt.com.evil.example/c/a',
            'https://evil.example/c/a'
        ])assert.equal(ctx.normalizeChatTargetUrl(invalid),null,
            'non-conversation URL should never own an unattended Send: '+invalid);
    });

    await test('Tab recreation rejects an obsolete epoch or explicit Stop',async()=>{
        for(const mismatch of [
            {automationRunEpoch:'successor',automationUserStop:false},
            {automationRunEpoch:'old',automationUserStop:true}
        ]){
            const state={status:'RUNNING',runEpoch:'old',
                phase:'READY',targetUrl:'https://chatgpt.com/c/a',
                tabId:12,queue:['pending']};
            let creations=0;
            const ctx=makeContext({
                normalizeChatTargetUrl:v=>v,
                findTargetChatTab:async()=>null,
                chrome:{tabs:{
                    get:async()=>{throw Error('closed');},
                    query:async()=>[],
                    create:async()=>{creations++;return {id:20,url:'https://chatgpt.com/c/a'};}
                },storage:{local:{get:async()=>({
                    automationState:state,...mismatch
                })}}}
            });
            evaluate(ctx,resolveTab);
            assert.equal(await ctx.resolveTargetTab(state),null);
            assert.equal(creations,0);
        }
    });

    await test('Paused old epoch cannot recover ownership of a newer run',async()=>{
        const paused={schema:5,status:'ATTENTION_REQUIRED',
            phase:'REVIEW_REQUIRED',runEpoch:'old',
            queue:['pending'],startedAt:155};
        const store={automationState:paused,automationUserStop:false,
            automationRunEpoch:'new',isRunning:false};
        let writes=0,launches=0;
        const ctx=makeContext({
            isRunning:false,executionPromise:null,restoreInFlight:false,
            AUTOMATION_STATE_KEY:'automationState',
            AUTOMATION_STOP_KEY:'automationUserStop',
            AUTOMATION_EPOCH_KEY:'automationRunEpoch',
            serializedStorageMutation:fn=>fn(),
            startHeartbeat:async()=>{launches++;},
            chrome:{storage:{local:{
                get:async()=>store,
                set:async values=>{writes++;Object.assign(store,values);}
            }}}
        });
        evaluate(ctx,between('async function migrateLegacyQueueSchema(', 'function runState('));
        ctx.ensureExecution();
        await new Promise(resolve=>setImmediate(resolve));
        assert.equal(writes,0);
        assert.equal(launches,0);
        assert.equal(paused.status,'ATTENTION_REQUIRED');
        assert.equal(store.isRunning,false);
    });

    await test('Paused active epoch is reenrolled when missing, without approval',async()=>{
        const paused={schema:5,status:'ATTENTION_REQUIRED',
            phase:'REVIEW_REQUIRED',runEpoch:'old',tabId:33,targetUrl:'https://chatgpt.com/c/a',
            queue:['pending'],startedAt:155};
        const store={automationState:paused,automationUserStop:false,
            automationRunEpoch:null,isRunning:false};
        let launched=0;
        const ctx=makeContext({
            isRunning:false,executionPromise:null,restoreInFlight:false,
            AUTOMATION_STATE_KEY:'automationState',AUTOMATION_STOP_KEY:'automationUserStop',
            AUTOMATION_EPOCH_KEY:'automationRunEpoch',
            serializedStorageMutation:fn=>fn(),
            startHeartbeat:async()=>{},
            awaitPostRebootQuiescence:async()=>{},
            runState:()=>{launched++;},
            notifyPopup:()=>{},
            chrome:{storage:{local:{
                get:async()=>store,
                set:async values=>Object.assign(store,values)
            },session:{get:async()=>({skipeonStopRecoveryFenceV1:null})}}}
        });
        evaluate(ctx,between('function verifiedRebootTabOwnerShape(', '\n}\n')+'\n}');
        evaluate(ctx,between('async function migrateLegacyQueueSchema(', 'function runState('));
        ctx.ensureExecution();
        for(let settle=0;settle<24;settle++) await new Promise(resolve=>setImmediate(resolve));
        assert.equal(paused.status,'ATTENTION_REQUIRED');
        assert.equal(store.automationState.status,'RUNNING');
        assert.equal(store.automationRunEpoch,'old');
        assert.equal(store.isRunning,true);
        assert.equal(launched,1);
    });


    await test('Obsolete worker cannot import successor conversation tab binding',async()=>{
        const older={status:'RUNNING',runEpoch:'old',tabId:11,
            targetUrl:'https://chatgpt.com/c/older',phase:'WAITING',
            queue:['possibly submitted']};
        const successor={status:'RUNNING',runEpoch:'new',tabId:89,
            targetUrl:'https://chatgpt.com/c/newer',phase:'SUBMITTING',
            queue:['new work']};
        let saves=0;
        const ctx=makeContext({
            normalizeChatTargetUrl:v=>v,
            lockedTabId:11,
            persistState:async()=>{saves++;return true;},
            findTargetChatTab:async()=>null,
            chrome:{
                tabs:{
                    get:async()=>{throw Error('old tab closed');},
                    query:async()=>[{id:89,url:'https://chatgpt.com/c/newer'}],
                    create:async()=>{throw Error('obsolete owner cannot create tabs');}
                },
                storage:{local:{
                    get:async()=>({
                        automationState:successor,
                        automationUserStop:false,
                        automationRunEpoch:'new'
                    })
                }}
            }
        });
        evaluate(ctx,resolveTab);
        assert.equal(await ctx.resolveTargetTab(older),null);
        assert.equal(older.tabId,11);
        assert.equal(older.targetUrl,'https://chatgpt.com/c/older');
        assert.equal(saves,0);
    });


    await test('RUNNING queue with missing epoch mirror resumes automatically',async()=>{
        const state={schema:5,status:'RUNNING',phase:'READY',
            runEpoch:'owned',startedAt:111,tabId:33,targetUrl:'https://chatgpt.com/c/a',queue:['work']};
        const store={automationState:state,automationUserStop:false,
            automationRunEpoch:null,isRunning:true};
        const changes=[];
        let launches=0;
        const ctx=makeContext({
            isRunning:false,executionPromise:null,restoreInFlight:false,
            serializedStorageMutation:fn=>fn(),
            startHeartbeat:async()=>{},
            awaitPostRebootQuiescence:async()=>{},
            runState:()=>{launches++;},
            chrome:{storage:{local:{
                get:async()=>store,
                set:async update=>{changes.push(update);Object.assign(store,update);}
            },session:{get:async()=>({skipeonStopRecoveryFenceV1:null})}}}
        });
        evaluate(ctx,between('function verifiedRebootTabOwnerShape(', '\n}\n')+'\n}');
        evaluate(ctx,between('async function migrateLegacyQueueSchema(', 'function runState('));
        ctx.ensureExecution();
        for(let settle=0;settle<24;settle++) await new Promise(resolve=>setImmediate(resolve));
        assert.equal(store.automationRunEpoch,'owned');
        assert.equal(launches,1);
        assert.equal(state.status,'RUNNING');
        assert.equal(changes.length,1);
    });

    await test('RUNNING queue with foreign epoch cannot resume or rewrite identity',async()=>{
        const state={schema:5,status:'RUNNING',phase:'READY',
            runEpoch:'obsolete',startedAt:111,tabId:33,queue:['old']};
        const store={automationState:state,automationUserStop:false,
            automationRunEpoch:'successor',isRunning:true};
        let launches=0,writes=0;
        const ctx=makeContext({
            isRunning:false,executionPromise:null,restoreInFlight:false,
            serializedStorageMutation:fn=>fn(),
            runState:()=>{launches++;},
            chrome:{storage:{local:{
                get:async()=>store,
                set:async()=>{writes++;}
            }}}
        });
        evaluate(ctx,between('async function migrateLegacyQueueSchema(', 'function runState('));
        ctx.ensureExecution();
        await new Promise(resolve=>setImmediate(resolve));
        assert.equal(launches,0);
        assert.equal(writes,0);
        assert.equal(store.automationRunEpoch,'successor');
        assert.equal(state.status,'RUNNING');
    });

    await test('Missing epoch and stale running mirror repair in one unattended restore',async()=>{
        const state={schema:5,status:'RUNNING',phase:'READY',
            runEpoch:'owned',startedAt:111,tabId:33,targetUrl:'https://chatgpt.com/c/a',queue:['work']};
        const store={automationState:state,automationUserStop:false,
            automationRunEpoch:null,isRunning:false};
        let launches=0;
        const ctx=makeContext({
            isRunning:false,executionPromise:null,restoreInFlight:false,
            serializedStorageMutation:fn=>fn(),
            startHeartbeat:async()=>{},
            awaitPostRebootQuiescence:async()=>{},
            runState:()=>{launches++;},
            notifyPopup:()=>{},
            chrome:{storage:{local:{
                get:async()=>store,
                set:async update=>Object.assign(store,update)
            },session:{get:async()=>({skipeonStopRecoveryFenceV1:null})}}}
        });
        evaluate(ctx,between('function verifiedRebootTabOwnerShape(', '\n}\n')+'\n}');
        evaluate(ctx,between('async function migrateLegacyQueueSchema(', 'function runState('));
        ctx.ensureExecution();
        for(let settle=0;settle<24;settle++) await new Promise(resolve=>setImmediate(resolve));
        assert.equal(store.automationRunEpoch,'owned');
        assert.equal(store.isRunning,true);
        assert.equal(launches,1);
    });


    await test('Equal-length replacement prompt persists immediately despite 5-second throttle',async()=>{
        const store={automationUserStop:false,automationRunEpoch:'owned'};
        const writes=[];
        let now=12000;
        class FakeDate extends Date {static now(){return now;}}
        const ctx=makeContext({
            Date:FakeDate,storageMutationChain:Promise.resolve(),
            lastStateFingerprint:null,lastStateWrittenAt:0,
            redundantMessageCacheRemoved:true,
            TRANSIENT_STATE_WRITE_INTERVAL_MS:5000,
            chrome:{storage:{local:{
                get:async()=>store,
                set:async value=>{
                    writes.push(JSON.parse(JSON.stringify(value)));
                    Object.assign(store,value);
                }
            }}}
        });
        evaluate(ctx,
            between('function serializedStorageMutation(', 'function durableStateFingerprint('),
            between('function durableStateFingerprint(', 'let offscreenCreating ='));
        const state={status:'RUNNING',phase:'READY',runEpoch:'owned',
            queue:['AAA'],currentMessage:null,unresolvedSubmissions:[]};
        await ctx.persistState(state,true);
        now+=100;
        state.queue[0]='BBB';
        await ctx.persistState(state,true);
        assert.equal(writes.length,2);
        assert.equal(writes[1].automationState.queue[0],'BBB');
        now+=100;
        state.currentMessage='ONE';
        await ctx.persistState(state,true);
        state.currentMessage='TWO';
        now+=100;
        await ctx.persistState(state,true);
        assert.equal(writes.length,4);
        assert.equal(writes[3].automationState.currentMessage,'TWO');
    });

    await test('Same-epoch external state change fences a stale fingerprint-coalesced writer',async()=>{
        const saved={automationUserStop:false,automationRunEpoch:'owner'};
        let now=10000,writes=0;
        class Clock extends Date {static now(){return now;}}
        const ctx=makeContext({
            Date:Clock,storageMutationChain:Promise.resolve(),
            lastStateFingerprint:null,lastStateWrittenAt:0,
            redundantMessageCacheRemoved:true,
            TRANSIENT_STATE_WRITE_INTERVAL_MS:5000,
            chrome:{storage:{local:{
                get:async()=>saved,
                set:async update=>{writes++;Object.assign(saved,
                    JSON.parse(JSON.stringify(update)));}
            }}}
        });
        evaluate(ctx,
            between('function serializedStorageMutation(', 'function durableStateFingerprint('),
            between('function durableStateFingerprint(', 'let offscreenCreating ='));
        const stale={status:'RUNNING',phase:'SUBMITTING',runEpoch:'owner',
            queue:['maybe sent','next'],currentMessage:'maybe sent',
            submissionClickLatchedAt:123};
        assert.equal(await ctx.persistState(stale,true),true);
        assert.equal(writes,1);
        now+=100;
        // Another same-epoch canonical observer commits a newer phase/turn.
        saved.automationState={...saved.automationState,
            phase:'WAITING',submittedUserTurnCommitted:true,
            submissionClickLatchedAt:null};
        const durableBefore=JSON.stringify(saved.automationState);
        assert.equal(await ctx.persistState(stale,true),false,
            'stale identical local fingerprint cannot claim a successful commit');
        assert.equal(writes,1);
        assert.equal(JSON.stringify(saved.automationState),durableBefore);
        assert.equal(stale.status,'STOPPED');
        assert.deepEqual([...stale.queue],['maybe sent','next']);
    });

    await test('Same-epoch changed candidate cannot overwrite a newer external canonical state',async()=>{
        const saved={automationUserStop:false,automationRunEpoch:'owner'};
        let now=10000,writes=0;
        class Clock extends Date{static now(){return now;}}
        const ctx=makeContext({
            Date:Clock,storageMutationChain:Promise.resolve(),
            lastStateFingerprint:null,lastStateWrittenAt:0,
            redundantMessageCacheRemoved:true,
            TRANSIENT_STATE_WRITE_INTERVAL_MS:5000,
            chrome:{storage:{local:{
                get:async()=>saved,
                set:async next=>{writes++;
                    Object.assign(saved,JSON.parse(JSON.stringify(next)));}
            }}}
        });
        evaluate(ctx,
            between('function serializedStorageMutation(', 'function durableStateFingerprint('),
            between('function durableStateFingerprint(', 'let offscreenCreating ='));
        const state={status:'RUNNING',phase:'SUBMITTING',runEpoch:'owner',
            queue:['possible send','next'],currentMessage:'possible send',
            submissionClickLatchedAt:123,submittedUserTurnCommitted:false};
        assert.equal(await ctx.persistState(state,true),true);
        now+=100;
        saved.automationState={...saved.automationState,
            phase:'WAITING',submittedUserTurnCommitted:true,
            submissionClickLatchedAt:null};
        const acceptedSnapshot=JSON.stringify(saved.automationState);
        const staleTransition={...state,recoveryReason:'outdated worker write'};
        assert.equal(await ctx.persistState(staleTransition,true),false,
            'new candidate from stale owner must not replace a newer canonical Send receipt');
        assert.equal(writes,1);
        assert.equal(JSON.stringify(saved.automationState),acceptedSnapshot);
        assert.equal(staleTransition.status,'STOPPED');
        assert.deepEqual([...staleTransition.queue],['possible send','next']);
    });

    await test('Same-epoch worker can accept an exact newer durable state without reverting it',async()=>{
        const saved={automationUserStop:false,automationRunEpoch:'owner'};
        let writes=0,now=12000;
        class Clock extends Date{static now(){return now;}}
        const ctx=makeContext({
            Date:Clock,storageMutationChain:Promise.resolve(),
            lastStateFingerprint:null,lastStateWrittenAt:0,
            redundantMessageCacheRemoved:true,
            TRANSIENT_STATE_WRITE_INTERVAL_MS:5000,
            chrome:{storage:{local:{
                get:async()=>saved,
                set:async next=>{writes++;
                    Object.assign(saved,JSON.parse(JSON.stringify(next)));}
            }}}
        });
        evaluate(ctx,
            between('function serializedStorageMutation(', 'function durableStateFingerprint('),
            between('function durableStateFingerprint(', 'let offscreenCreating ='));
        const original={status:'RUNNING',phase:'SUBMITTING',runEpoch:'owner',
            queue:['sent','next'],currentMessage:'sent',
            submissionClickLatchedAt:123};
        assert.equal(await ctx.persistState(original,true),true);
        const newer={...saved.automationState,phase:'WAITING',
            submittedUserTurnCommitted:true,submissionClickLatchedAt:null};
        saved.automationState={...newer};
        now+=100;
        const candidate={...newer};
        assert.equal(await ctx.persistState(candidate,true),true);
        assert.equal(writes,2);
        assert.equal(saved.automationState.phase,'WAITING');
        assert.equal(saved.automationState.submittedUserTurnCommitted,true);
        assert.equal(candidate.status,'RUNNING');
    });

    await test('Rejected canonical state write cannot publish a phantom updatedAt timestamp',async()=>{
        const store={automationUserStop:false,automationRunEpoch:'owned'};
        const state={status:'RUNNING',phase:'READY',runEpoch:'owned',
            queue:['pending'],updatedAt:111};
        let writes=0;
        const ctx=makeContext({
            storageMutationChain:Promise.resolve(),
            lastStateFingerprint:null,lastStateWrittenAt:0,
            redundantMessageCacheRemoved:true,
            chrome:{storage:{local:{
                get:async()=>store,
                set:async update=>{
                    writes++;
                    assert.ok(update.automationState.updatedAt>111);
                    assert.equal(state.updatedAt,111,
                        'candidate timestamp is not visible in active worker before commit');
                    throw Error('Chrome rejected state write');
                }
            }}}
        });
        evaluate(ctx,
            between('function serializedStorageMutation(', 'function durableStateFingerprint('),
            between('function durableStateFingerprint(', 'let offscreenCreating ='));
        await assert.rejects(ctx.persistState(state,true),/Chrome rejected state write/);
        assert.equal(writes,1);
        assert.equal(state.updatedAt,111);
        assert.equal(ctx.lastStateFingerprint,null);
        assert.deepEqual([...state.queue],['pending']);
    });

    await test('Successful canonical state write publishes exactly the accepted timestamp',async()=>{
        const store={automationUserStop:false,automationRunEpoch:'owned'};
        const state={status:'RUNNING',phase:'READY',runEpoch:'owned',
            queue:['pending'],updatedAt:111};
        let writtenAt=null;
        const ctx=makeContext({
            storageMutationChain:Promise.resolve(),
            lastStateFingerprint:null,lastStateWrittenAt:0,
            redundantMessageCacheRemoved:true,
            chrome:{storage:{local:{
                get:async()=>store,
                set:async update=>{
                    writtenAt=update.automationState.updatedAt;
                    assert.equal(state.updatedAt,111);
                    Object.assign(store,JSON.parse(JSON.stringify(update)));
                }
            }}}
        });
        evaluate(ctx,
            between('function serializedStorageMutation(', 'function durableStateFingerprint('),
            between('function durableStateFingerprint(', 'let offscreenCreating ='));
        assert.equal(await ctx.persistState(state,true),true);
        assert.ok(writtenAt>111);
        assert.equal(state.updatedAt,writtenAt);
        assert.equal(store.automationState.updatedAt,writtenAt);
        assert.deepEqual([...state.queue],['pending']);
    });

    await test('Equal-size unresolved ledger edits cannot be lost to write coalescing',async()=>{
        const store={automationUserStop:false,automationRunEpoch:'owned'};
        let writes=0;
        let clock=20000;
        class FakeDate extends Date {static now(){return clock;}}
        const ctx=makeContext({
            Date:FakeDate,storageMutationChain:Promise.resolve(),
            lastStateFingerprint:null,lastStateWrittenAt:0,
            redundantMessageCacheRemoved:true,
            TRANSIENT_STATE_WRITE_INTERVAL_MS:5000,
            chrome:{storage:{local:{
                get:async()=>store,
                set:async values=>{writes++;Object.assign(store,values);}
            }}}
        });
        evaluate(ctx,
            between('function serializedStorageMutation(', 'function durableStateFingerprint('),
            between('function durableStateFingerprint(', 'let offscreenCreating ='));
        const state={status:'RUNNING',phase:'READY',runEpoch:'owned',
            queue:['same'],unresolvedSubmissions:[{kind:'A',message:'one'}]};
        await ctx.persistState(state,true);
        clock+=100;
        state.unresolvedSubmissions[0]={kind:'B',message:'two'};
        await ctx.persistState(state,true);
        assert.equal(writes,2);
        assert.equal(store.automationState.unresolvedSubmissions[0].kind,'B');
        clock+=100;
        await ctx.persistState(state,true);
        assert.equal(writes,2,'identical state still coalesces transient polling');
    });


    await test('Deferred ambiguous Send survives a failed state commit without losing queue',async()=>{
        let attempted=0;
        const events=[];
        const ctx=makeContext({
            persistState:async()=>{attempted++;throw Error('storage temporarily failed');},
            clearRecovery:()=>{},
            notifyPopup:(...args)=>events.push(args)
        });
        evaluate(ctx,between('async function deferUnconfirmedSubmission(', 'async function reconcileOrSubmit('));
        const state={status:'RUNNING',phase:'SUBMITTING',runEpoch:'owner',
            queue:['possibly sent','next'],currentMessage:'possibly sent',
            submissionClickLatchedAt:12345,
            unresolvedSubmissions:[{kind:'prior',message:'earlier'}]};
        await assert.rejects(
            ctx.deferUnconfirmedSubmission(state,'UNCERTAIN_CLICK_TIMEOUT','not acknowledged'),
            /storage temporarily failed/
        );
        assert.equal(attempted,1);
        assert.deepEqual([...state.queue],['possibly sent','next']);
        assert.equal(state.currentMessage,'possibly sent');
        assert.equal(state.phase,'SUBMITTING');
        assert.equal(state.submissionClickLatchedAt,12345);
        assert.equal(state.unresolvedSubmissions.length,1);
        assert.equal(events.length,0);
    });

    await test('Confirmed response advances only after its queue transition is durable',async()=>{
        let committed=null;
        const events=[];
        const ctx=makeContext({
            crypto:{randomUUID:()=> 'test-run-epoch',
                subtle:require('node:crypto').webcrypto.subtle},
            TextEncoder:require('node:util').TextEncoder,
            persistState:async state=>{
                committed=JSON.parse(JSON.stringify(state));return true;
            },
            clearRecovery:state=>{state.recoveryReason=null;},
            notifyPopup:(a,x)=>events.push([a,x])
        });
        evaluate(ctx);
        const startedAt=Date.now()-2000;
        const observedAt=Date.now()-1000;
        const sourceUrl='https://chatgpt.com/c/a';
        const state={status:'RUNNING',phase:'WAITING',runEpoch:'owner',
            tabId:33,targetUrl:sourceUrl,
            queue:['answer confirmed','next'],
            sourceSequence:['answer confirmed','next'],
            repeatSequence:['answer confirmed','next'],
            currentMessage:'answer confirmed',
            sendAttempt:1,responseStartedAt:startedAt,
            userTurnKeysBefore:['turn-prior'],
            submittedUserTurnKey:'turn-answer',
            lastAttemptOutcome:{kind:'RESPONSE',
                runEpoch:'owner',sourceTabId:33,targetUrl:sourceUrl,
                responseStartedAt:startedAt,observedAt:observedAt,
                sendAttempt:1,submittedUserTurnKey:'turn-answer'},
            submittedUserTurnCommitted:true,
            submissionClickLatchedAt:500,unresolvedSubmissions:[]};
        const exactOwnerBefore=structuredClone(state);
        const result=await ctx.commitNextQueuedOccurrence(state);
        assert.equal(result,true);
        assert.deepEqual(committed.queue,['next']);
        assert.deepEqual([...state.queue],['next']);
        assert.equal(state.phase,'READY');
        assert.equal(committed.submissionClickLatchedAt,null);
        assert.equal(events.length,1);
        // Physical response proof is a complete occurrence tuple. An old
        // marker, a changed generation, a foreign tab/turn, or corrupted
        // pending suffix must not consume the head or earn response credit.
        const rejectedVariants=[
            ['foreign run',s=>{s.lastAttemptOutcome.runEpoch='foreign';}],
            ['foreign tab',s=>{s.lastAttemptOutcome.sourceTabId=999;}],
            ['foreign route',s=>{s.lastAttemptOutcome.targetUrl='https://chatgpt.com/c/other';}],
            ['stale response clock',s=>{s.lastAttemptOutcome.responseStartedAt+=1;}],
            ['future response timestamp',s=>{s.lastAttemptOutcome.observedAt=Date.now()+360000;}],
            ['wrong Send attempt',s=>{s.lastAttemptOutcome.sendAttempt+=1;}],
            ['foreign physical user turn',s=>{s.lastAttemptOutcome.submittedUserTurnKey='turn-other';}],
            ['fallback physical user turn',s=>{
                s.submittedUserTurnKey='fallback-turn-1';
                s.lastAttemptOutcome.submittedUserTurnKey='fallback-turn-1';
            }],
            ['changed admitted suffix',s=>{s.queue[1]='different next';}],
            ['uncommitted Send',s=>{s.submittedUserTurnCommitted=false;
                delete s.submittedUserTurnKey;}],
            ['untouched READY phase',s=>{s.phase='READY';}]
        ];
        for (const [label,breakPhysicalProof] of rejectedVariants) {
            const forged=structuredClone(exactOwnerBefore);
            breakPhysicalProof(forged);
            const before=JSON.stringify(forged);
            const notifications=events.length;
            const priorCommitted=JSON.stringify(committed);
            assert.equal(await ctx.commitNextQueuedOccurrence(forged),false,
                'must refuse '+label);
            assert.equal(JSON.stringify(forged),before,
                'must preserve entire uncertain occurrence for '+label);
            assert.equal(events.length,notifications,
                'must not publish false success for '+label);
            assert.equal(JSON.stringify(committed),priorCommitted,
                'must not persist false transition for '+label);
        }

    });

    await test('Fenced or stopped worker cannot consume a queue item in memory',async()=>{
        const ctx=makeContext({
            persistState:async candidate=>{
                candidate.status='STOPPED';return false;
            },
            clearRecovery:()=>{},
            notifyPopup:()=>{throw Error('must not advertise uncommitted advance');}
        });
        evaluate(ctx);
        const state={status:'RUNNING',phase:'SUBMITTING',runEpoch:'old',
            queue:['uncertain','remaining'],currentMessage:'uncertain',
            unresolvedSubmissions:[]};
        assert.equal(await ctx.commitNextQueuedOccurrence(state,{
            kind:'UNCERTAIN_CLICK_TIMEOUT',reason:'not acknowledged'
        }),false);
        assert.equal(state.status,'STOPPED');
        assert.deepEqual([...state.queue],['uncertain','remaining']);
        assert.equal(state.unresolvedSubmissions.length,0);
    });


    await test('Pre-click storage failure leaves no phantom in-memory Send intent', async()=>{
        let persistenceAttempts=0;
        const state={status:'RUNNING',phase:'SUBMITTING',
            runEpoch:'active',queue:['must send'],currentMessage:'must send',
            submissionClickLatchedAt:null,sendAttempt:1,lastAttemptOutcome:null};
        const ctx=makeContext({
            persistState:async()=>{
                persistenceAttempts++;
                throw Error('storage unavailable');
            }
        });
        evaluate(ctx);
        await assert.rejects(
            ctx.commitSubmissionIntent(state),/storage unavailable/
        );
        assert.equal(persistenceAttempts,1);
        assert.equal(state.status,'RUNNING');
        assert.equal(state.submissionClickLatchedAt,null);
        assert.equal(state.lastAttemptOutcome,null);
        assert.deepEqual([...state.queue],['must send']);
    });

    await test('Pre-click Stop fencing cancels injection without altering queued evidence',async()=>{
        const state={status:'RUNNING',phase:'SUBMITTING',
            runEpoch:'stopped',queue:['pending'],currentMessage:'pending',
            submissionClickLatchedAt:null};
        const ctx=makeContext({
            persistState:async candidate=>{
                candidate.status='STOPPED';
                return false;
            }
        });
        evaluate(ctx);
        const result=await ctx.commitSubmissionIntent(state);
        assert.equal(result,false);
        assert.equal(state.status,'STOPPED');
        assert.equal(state.submissionClickLatchedAt,null);
        assert.equal(state.currentMessage,'pending');
        assert.deepEqual([...state.queue],['pending']);
    });

    await test('Confirmed pre-click persisted intent is the only latch used for Send',async()=>{
        const writes=[];
        const state={status:'RUNNING',phase:'SUBMITTING',runEpoch:'owner',
            queue:['pending'],currentMessage:'pending',submissionClickLatchedAt:null};
        const ctx=makeContext({
            persistState:async value=>{
                writes.push(JSON.parse(JSON.stringify(value)));return true;
            }
        });
        evaluate(ctx);
        assert.equal(await ctx.commitSubmissionIntent(state),true);
        assert.equal(writes.length,1);
        assert.equal(writes[0].lastAttemptOutcome.kind,'SUBMISSION_INTENT_PENDING');
        assert.equal(writes[0].submissionClickLatchedAt,state.submissionClickLatchedAt);
        assert.ok(state.submissionClickLatchedAt > 0);
        assert.equal(await ctx.commitSubmissionIntent(state),false);
        assert.equal(writes.length,1);
    });


    await test('Chrome provisional new-tab URL never corrupts canonical conversation target',async()=>{
        const state={status:'RUNNING',phase:'READY',runEpoch:'owned',
            tabId:18,targetUrl:'https://chatgpt.com/c/exact-chat',queue:['pending']};
        let saved=null;
        const ctx=makeContext({
            normalizeChatTargetUrl:v=>v,
            findTargetChatTab:async()=>null,
            persistState:async next=>{saved={...next};return true;},
            chrome:{
                tabs:{
                    get:async()=>{throw Error('No tab with id: 18');},
                    query:async()=>[],
                    create:async()=>({id:49,url:'about:blank'})
                },
                storage:{local:{
                    get:async()=>({
                        automationState:state,automationUserStop:false,
                        automationRunEpoch:'owned'
                    })
                }}
            }
        });
        evaluate(ctx,resolveTab);
        const tab=await ctx.resolveTargetTab(state);
        assert.equal(tab.id,49);
        assert.equal(saved.tabId,49);
        assert.equal(saved.targetUrl,'https://chatgpt.com/c/exact-chat');
        assert.equal(state.targetUrl,'https://chatgpt.com/c/exact-chat');
    });


    await test('Superseded in-flight record remains inherited, not a new failure',async()=>{
        const previous={status:'STOPPED',runEpoch:'old',phase:'STOPPED',
            queue:['possibly sent','eligible'],
            currentMessage:'possibly sent',
            targetUrl:'https://chatgpt.com/c/same',
            requiresReview:true,
            unresolvedSubmissions:[{kind:'OLDER',message:'historical'}]};
        const store={automationUserStop:true,isRunning:false,
            automationState:previous,automationVariables:{}};
        const ctx=makeContext({
            executionPromise:null,isRunning:false,restoreInFlight:false,startInFlight:false,
            normalizeChatTargetUrl:v=>v,serializedStorageMutation:fn=>fn(),
            durableStateFingerprint:()=> 'fp',lastStateFingerprint:null,
            lastStateWrittenAt:0,redundantMessageCacheRemoved:false,
            startHeartbeat:async()=>{},awaitPostRebootQuiescence:async()=>{},runState:()=>{},
            chrome:{
                tabs:{get:async()=>({id:33,url:'https://chatgpt.com/c/same'})},
                storage:{local:{
                    get:async()=>store,set:async value=>Object.assign(store,value)
                }}
            }
        });
        evaluate(ctx,between('async function startSequence(', 'async function stopSequence('));
        await ctx.startSequence({tabId:33,messages:['possibly sent','eligible']});
        const state=store.automationState;
        assert.deepEqual([...state.queue],['eligible']);
        assert.equal(state.unresolvedSubmissions.length,2);
        assert.equal(state.runUnresolvedStartCount,2);
        assert.equal(ctx.currentRunUnresolvedCount(state),0);
        assert.equal(state.unresolvedSubmissions[1].kind,'SUPERSEDED_IN_FLIGHT');
    });

    await test('Missing variables from new Start count separately from superseded uncertainty',async()=>{
        const previous={status:'STOPPED',runEpoch:'old',phase:'STOPPED',
            queue:['possibly sent'],currentMessage:'possibly sent',
            requiresReview:true,targetUrl:'https://chatgpt.com/c/same'};
        const store={automationUserStop:true,isRunning:false,
            automationState:previous,automationVariables:{}};
        const ctx=makeContext({
            executionPromise:null,isRunning:false,restoreInFlight:false,startInFlight:false,
            normalizeChatTargetUrl:v=>v,serializedStorageMutation:fn=>fn(),
            durableStateFingerprint:()=> 'fp',lastStateFingerprint:null,
            lastStateWrittenAt:0,redundantMessageCacheRemoved:false,
            startHeartbeat:async()=>{},awaitPostRebootQuiescence:async()=>{},runState:()=>{},
            chrome:{
                tabs:{get:async()=>({id:33,url:'https://chatgpt.com/c/same'})},
                storage:{local:{
                    get:async()=>store,set:async value=>Object.assign(store,value)
                }}
            }
        });
        evaluate(ctx,between('async function startSequence(', 'async function stopSequence('));
        await ctx.startSequence({tabId:33,messages:[
            'possibly sent','{{missing}}','valid'
        ]});
        const state=store.automationState;
        assert.deepEqual([...state.queue],['valid']);
        assert.equal(state.unresolvedSubmissions.length,2);
        assert.equal(state.unresolvedSubmissions[0].kind,'SUPERSEDED_IN_FLIGHT');
        assert.equal(state.unresolvedSubmissions[1].kind,'UNBOUND_QUEUE_VARIABLE');
        assert.equal(state.runUnresolvedStartCount,1);
        assert.equal(ctx.currentRunUnresolvedCount(state),1);
    });


    await test('Failed rebound persistence never changes worker tab binding',async()=>{
        const state={status:'RUNNING',runEpoch:'owned',
            tabId:41,targetUrl:'https://chatgpt.com/c/same',
            queue:['next'],phase:'READY'};
        let saves=0;
        let durable={...state,queue:[...state.queue]};
        const ctx=makeContext({
            normalizeChatTargetUrl:v=>v,
            lockedTabId:41,
            persistState:async candidate=>{
                saves++;
                candidate.status='STOPPED';
                return false;
            },
            findTargetChatTab:async()=>({
                id:92,url:'https://chatgpt.com/c/same'
            }),
            chrome:{
                tabs:{
                    get:async id=>{
                        if(id===41)throw Error('No tab with id: 41');
                        if(id===92)return {id:92,windowId:8,
                            url:'https://chatgpt.com/c/same',incognito:false};
                        throw Error('No tab with id: '+id);
                    },
                    query:async()=>[{id:92,windowId:8,
                        url:'https://chatgpt.com/c/same',incognito:false}]
                },
                storage:{
                    local:{get:async()=>({
                        automationState:durable,
                        automationUserStop:false,
                        automationRunEpoch:'owned',isRunning:true,
                        skipeonStopPriorityIntentV1:null
                    })},
                    session:{get:async()=>({skipeonStopRecoveryFenceV1:null})}
                }
            }
        });
        evaluate(ctx,between('async function independentlyConfirmClosedTab(', '\n}\n')+'\n}',resolveTab);
        const rebound=await ctx.resolveTargetTab(state);
        assert.equal(rebound,null);
        assert.equal(saves,1);
        assert.equal(state.status,'RUNNING');
        assert.equal(state.tabId,41);
        assert.equal(ctx.lockedTabId,41);
        assert.equal(state.targetUrl,'https://chatgpt.com/c/same');
    });

    await test('Failed recreated-tab write does not publish a phantom binding',async()=>{
        const state={status:'RUNNING',runEpoch:'owned',phase:'READY',
            tabId:41,targetUrl:'https://chatgpt.com/c/same',queue:['next']};
        let saves=0;
        const ctx=makeContext({
            normalizeChatTargetUrl:v=>v,
            lockedTabId:41,
            findTargetChatTab:async()=>null,
            persistState:async candidate=>{
                saves++;
                throw Error('disk write rejected');
            },
            chrome:{
                tabs:{
                    get:async()=>{throw Error('No tab with id: 41');},
                    query:async()=>[],
                    create:async()=>({id:92,url:'about:blank'})
                },
                storage:{local:{get:async()=>({
                    automationState:state,
                    automationUserStop:false,
                    automationRunEpoch:'owned'
                })}}
            }
        });
        evaluate(ctx,resolveTab);
        assert.equal(await ctx.resolveTargetTab(state),null);
        assert.equal(saves,1);
        assert.equal(state.status,'RUNNING');
        assert.equal(state.tabId,41);
        assert.equal(ctx.lockedTabId,41);
        assert.equal(state.targetUrl,'https://chatgpt.com/c/same');
    });

    await test('Accepted rebound commits tab identity before it becomes active',async()=>{
        const state={status:'RUNNING',runEpoch:'owned',
            tabId:41,targetUrl:'https://chatgpt.com/c/same',
            queue:['next'],phase:'READY'};
        const writes=[];
        let durable={...state,queue:[...state.queue]};
        const ctx=makeContext({
            normalizeChatTargetUrl:v=>v,lockedTabId:41,
            findTargetChatTab:async()=>({
                id:92,url:'https://chatgpt.com/c/same'
            }),
            persistState:async candidate=>{
                writes.push({tabId:candidate.tabId,targetUrl:candidate.targetUrl});
                durable={...candidate,queue:[...candidate.queue]};
                return true;
            },
            chrome:{
                tabs:{
                    get:async id=>{
                        if(id===41)throw Error('No tab with id: 41');
                        if(id===92)return {id:92,windowId:8,
                            url:'https://chatgpt.com/c/same',incognito:false};
                        throw Error('No tab with id: '+id);
                    },
                    query:async()=>[{id:92,windowId:8,
                        url:'https://chatgpt.com/c/same',incognito:false}]
                },
                storage:{
                    local:{get:async()=>({
                        automationState:durable,
                        automationUserStop:false,
                        automationRunEpoch:'owned',
                        isRunning:true,skipeonStopPriorityIntentV1:null
                    })},
                    session:{get:async()=>({skipeonStopRecoveryFenceV1:null})}
                }
            }
        });
        evaluate(ctx,between('async function independentlyConfirmClosedTab(', '\n}\n')+'\n}',resolveTab);
        const rebound=await ctx.resolveTargetTab(state);
        assert.equal(rebound.id,92);
        assert.equal(writes[0].tabId,92);
        assert.equal(state.tabId,92);
        assert.equal(ctx.lockedTabId,92);
    });


    await test('Observer rejects wrong conversation and preserves canonical queue target',async()=>{
        const ctx=makeContext({__strictObservedTarget:true});
        evaluate(ctx);
        const state={targetUrl:'https://chatgpt.com/c/original',phase:'READY'};
        assert.equal(ctx.reconcileObservedChatTarget(
            state,'https://chatgpt.com/c/other'),false);
        assert.equal(state.targetUrl,'https://chatgpt.com/c/original');
        assert.equal(ctx.reconcileObservedChatTarget(
            state,'https://chatgpt.com/c/original?model=fast#turn'),true);
        assert.equal(state.targetUrl,'https://chatgpt.com/c/original');
        assert.equal(ctx.reconcileObservedChatTarget(
            state,'https://example.com/c/original'),false);
    });

    await test('Prepared but unclicked new chat cannot silently adopt another conversation',async()=>{
        const ctx=makeContext({__strictObservedTarget:true});
        evaluate(ctx);
        const state={targetUrl:'https://chatgpt.com/',phase:'SUBMITTING',
            sendAttempt:1,submissionClickLatchedAt:null};
        assert.equal(ctx.reconcileObservedChatTarget(
            state,'https://chatgpt.com/c/unrelated'),false);
        assert.equal(state.targetUrl,'https://chatgpt.com/');
        state.submissionClickLatchedAt=100;
        assert.equal(ctx.reconcileObservedChatTarget(
            state,'https://chatgpt.com/c/newly-promoted'),false);
        assert.equal(ctx.reconcileObservedChatTarget(
            state,'https://chatgpt.com/c/newly-promoted',true),true);
        assert.equal(state.targetUrl,'https://chatgpt.com/c/newly-promoted');
    });

    await test('Wrong-chat injection aborts before composer access or click',async()=>{
        let scriptCalls=0;
        const ctx=makeContext({
            __strictSubmitTarget:true,
            location:{href:'https://chatgpt.com/c/unrelated'},
            chrome:{scripting:{executeScript:async ({func,args})=>{
                scriptCalls++;
                return [{result:await func(...args)}];
            }}}
        });
        evaluate(ctx,between('async function clickOrConfirmSubmission(',
            'function prepareNextQueuedOccurrence('));
        const result=await ctx.clickOrConfirmSubmission({
            tabId:9,targetUrl:'https://chatgpt.com/c/locked',
            currentMessage:'should not send',userCountBefore:0,
            userTurnKeysBefore:[],runEpoch:'owned'
        });
        assert.equal(scriptCalls,1);
        assert.equal(result.clicked,false);
        assert.equal(result.targetMismatch,true);
        assert.equal(result.submitted,false);
    });

    await test('Wrong-chat Send reconciliation never invokes injected click',async()=>{
        let clicks=0,recoveries=0;
        const ctx=makeContext({
            __strictObservedTarget:true,isRunning:true,normalizeText,
            resolveTargetTab:async()=>({id:7}),
            inspectConversation:async()=>({
                href:'https://chatgpt.com/c/unrelated',
                userCount:0,userTurnKeys:[],userTexts:[],
                busy:false,composerText:''
            }),
            clickOrConfirmSubmission:async()=>{clicks++;throw Error('wrong chat');},
            enterRecovery:async state=>{recoveries++;state.status='STOPPED';return false;}
        });
        evaluate(ctx,between('async function reconcileOrSubmit(',
            'async function observeResponse('));
        const state={status:'RUNNING',phase:'SUBMITTING',
            tabId:7,targetUrl:'https://chatgpt.com/c/locked',
            queue:['never send here'],currentMessage:'never send here'};
        await ctx.reconcileOrSubmit(state);
        assert.equal(clicks,0);
        assert.equal(recoveries,1);
        assert.equal(state.targetUrl,'https://chatgpt.com/c/locked');
        assert.deepEqual([...state.queue],['never send here']);
    });

    await test('Final submission baseline refuses a navigated conversation without consuming work',async()=>{
        const ctx=makeContext({
            __strictObservedTarget:true,
            inspectConversation:async()=>({
                href:'https://chatgpt.com/c/wrong',busy:false,
                conversationHasTurns:false,errorText:null
            }),
            persistState:async()=>{throw Error('must not persist baseline');}
        });
        evaluate(ctx,between('async function establishSubmissionBaseline(',
            'function adoptSubmissionIdentityBaseline('));
        const state={status:'RUNNING',phase:'READY',tabId:33,
            targetUrl:'https://chatgpt.com/c/locked',
            queue:['pending'],sendAttempt:0,currentMessage:null};
        assert.equal(await ctx.establishSubmissionBaseline(state,{
            kind:'NEW_CHAT',signature:'NEW_CHAT'
        }),false);
        assert.equal(state.phase,'READY');
        assert.equal(state.sendAttempt,0);
        assert.deepEqual([...state.queue],['pending']);
    });


    await test('Unverified WAITING state cannot promote anonymous chat through watchdog',async()=>{
        const state={runEpoch:'r',status:'RUNNING',phase:'WAITING',
            tabId:3,targetUrl:'https://chatgpt.com/',
            submittedUserTurnCommitted:false,queue:['pending']};
        let writes=0;
        const ctx=makeContext({
            isRunning:false,executionPromise:null,startInFlight:false,
            serializedStorageMutation:fn=>fn(),
            findTargetChatTab:async()=>null,
            chrome:{storage:{local:{
                get:async()=>({
                    automationState:state,automationUserStop:false,
                    automationRunEpoch:'r',isRunning:true
                }),
                set:async()=>{writes++;}
            }},tabs:{get:async()=>({id:3,url:'https://chatgpt.com/c/foreign'})}}
        });
        evaluate(ctx,between('async function reconcileTargetTabBindingFromStorage(',
            'chrome.runtime.onMessage.addListener('));
        assert.equal(await ctx.reconcileTargetTabBindingFromStorage(),null);
        assert.equal(writes,0);
        assert.equal(state.targetUrl,'https://chatgpt.com/');
        assert.equal(state.tabId,3);
    });

    await test('WAITING marker alone never promotes anonymous chat on DOM observation',async()=>{
        const ctx=makeContext({__strictObservedTarget:true});
        evaluate(ctx);
        const state={targetUrl:'https://chatgpt.com/',
            phase:'WAITING',submissionClickLatchedAt:100,
            submittedUserTurnCommitted:false};
        assert.equal(ctx.reconcileObservedChatTarget(
            state,'https://chatgpt.com/c/foreign'),false);
        assert.equal(state.targetUrl,'https://chatgpt.com/');
        assert.equal(ctx.reconcileObservedChatTarget(
            state,'https://chatgpt.com/c/verified',true),true);
        assert.equal(state.targetUrl,'https://chatgpt.com/c/verified');
        assert.equal(ctx.reconcileObservedChatTarget(
            state,'https://chatgpt.com/c/different',true),false);
    });

    await test('Matching stored conversation can rebind during bootstrap without a new chat',async()=>{
        const state={runEpoch:'r',status:'RUNNING',phase:'READY',
            tabId:3,targetUrl:'https://chatgpt.com/c/exact',
            queue:['pending']};
        const writes=[];
        let durable=structuredClone(state);
        const physical={id:4,windowId:8,status:'complete',incognito:false,
            url:'https://chatgpt.com/c/exact'};
        const ctx=makeContext({
            isRunning:false,executionPromise:null,startInFlight:false,
            serializedStorageMutation:fn=>fn(),
            findTargetChatTab:async()=>physical,
            chrome:{storage:{
                local:{
                    get:async()=>({
                        automationState:structuredClone(durable),
                        automationUserStop:false,
                        automationRunEpoch:'r',isRunning:true,
                        skipeonStopPriorityIntentV1:null
                    }),
                    set:async v=>{writes.push(v);
                        durable=structuredClone(v.automationState);}
                },
                session:{get:async()=>({skipeonStopRecoveryFenceV1:null})}
            },tabs:{
                get:async id=>id===3
                    ? Promise.reject(Error('No tab with id: 3'))
                    : physical,
                query:async()=>[physical]
            }}
        });
        evaluate(ctx,
            between('async function independentlyConfirmClosedTab(', '\n}\n')+'\n}',
            between('async function reconcileTargetTabBindingFromStorage(',
                'chrome.runtime.onMessage.addListener('));
        const tab=await ctx.reconcileTargetTabBindingFromStorage();
        assert.equal(tab.id,4);
        assert.equal(state.tabId,3,
            'watchdog leaves the old readback object unchanged');
        assert.equal(writes.length,1);
        assert.equal(writes[0].automationState.tabId,4);
        assert.equal(writes[0].automationState.targetUrl,'https://chatgpt.com/c/exact');
    });


    await test('Unkeyed legacy watchdog cannot overwrite a successor-epoch binding',async()=>{
        const state={status:'RUNNING',phase:'READY',tabId:3,
            targetUrl:'https://chatgpt.com/c/old',queue:['old prompt']};
        let writes=0;
        const ctx=makeContext({
            isRunning:false,executionPromise:null,startInFlight:false,
            serializedStorageMutation:fn=>fn(),
            findTargetChatTab:async()=>({id:4,url:'https://chatgpt.com/c/old'}),
            chrome:{storage:{local:{
                get:async()=>({
                    automationState:state,automationUserStop:false,
                    automationRunEpoch:'new-owner',isRunning:true
                }),
                set:async()=>{writes++;}
            }},tabs:{get:async()=>{throw Error('old tab missing');}}}
        });
        evaluate(ctx,between('async function reconcileTargetTabBindingFromStorage(',
            'chrome.runtime.onMessage.addListener('));
        assert.equal(await ctx.reconcileTargetTabBindingFromStorage(),null);
        assert.equal(writes,0);
        assert.equal(state.tabId,3);
    });

    await test('True unkeyed legacy watchdog remains compatible only with no competing epoch',async()=>{
        const state={status:'RUNNING',phase:'READY',tabId:3,
            targetUrl:'https://chatgpt.com/c/old',queue:['old prompt']};
        const writes=[];
        const ctx=makeContext({
            isRunning:false,executionPromise:null,startInFlight:false,
            serializedStorageMutation:fn=>fn(),
            findTargetChatTab:async()=>({id:4,url:'https://chatgpt.com/c/old'}),
            chrome:{storage:{local:{
                get:async()=>({
                    automationState:state,automationUserStop:false,
                    automationRunEpoch:null,isRunning:true
                }),
                set:async v=>writes.push(v)
            }},tabs:{get:async()=>{throw Error('old tab missing');}}}
        });
        evaluate(ctx,between('async function reconcileTargetTabBindingFromStorage(',
            'chrome.runtime.onMessage.addListener('));
        const tab=await ctx.reconcileTargetTabBindingFromStorage();
        assert.equal(tab.id,4);
        assert.equal(state.tabId,3);
        assert.equal(writes.length,1);
        assert.equal(writes[0].automationState.tabId,4);
    });


    await test('Delayed unsent-editor reinspection refuses navigated conversation before clearing click latch',async()=>{
        let observations=0,clicks=0,recoveries=0;
        const ctx=makeContext({
            __strictObservedTarget:true,isRunning:true,normalizeText,
            resolveTargetTab:async()=>({id:33}),
            inspectConversation:async()=>{
                observations++;
                return {
                    href:observations===1
                        ? 'https://chatgpt.com/c/locked'
                        : 'https://chatgpt.com/c/other',
                    busy:false,composerText:'Potentially submitted',
                    userCount:0,userTurnKeys:[],userTurnOrdinals:[],userTexts:[]
                };
            },
            submissionAlreadyObserved:()=>false,
            clickOrConfirmSubmission:async()=>{clicks++;return {clicked:true};},
            persistState:async()=>true,
            enterRecovery:async state=>{
                recoveries++;state.status='STOPPED';return false;
            },
            sleep:async()=>{}
        });
        evaluate(ctx,between('async function reconcileOrSubmit(','async function observeResponse('));
        const state={status:'RUNNING',phase:'SUBMITTING',
            targetUrl:'https://chatgpt.com/c/locked',tabId:33,
            queue:['Potentially submitted'],currentMessage:'Potentially submitted',
            submissionClickLatchedAt:Date.now()-70000,
            userCountBefore:0,userTurnKeysBefore:[],lastProgressAt:Date.now()-70000};
        await ctx.reconcileOrSubmit(state);
        assert.equal(observations,2);
        assert.equal(clicks,0);
        assert.equal(recoveries,1);
        assert.ok(state.submissionClickLatchedAt);
        assert.deepEqual([...state.queue],['Potentially submitted']);
        assert.equal(state.targetUrl,'https://chatgpt.com/c/locked');
    });

    await test('Delayed ambiguous-empty-editor reinspection refuses navigated conversation before defer',async()=>{
        let observations=0,recoveries=0,deferrals=0;
        const ctx=makeContext({
            __strictObservedTarget:true,isRunning:true,normalizeText,
            resolveTargetTab:async()=>({id:33}),
            inspectConversation:async()=>{
                observations++;
                return {
                    href:observations===1
                        ? 'https://chatgpt.com/c/locked'
                        : 'https://chatgpt.com/c/other',
                    busy:false,composerText:'',
                    userCount:0,userTurnKeys:[],userTurnOrdinals:[],userTexts:[]
                };
            },
            submissionAlreadyObserved:()=>false,
            deferUnconfirmedSubmission:async()=>{
                deferrals++;return true;
            },
            persistState:async()=>true,
            enterRecovery:async state=>{
                recoveries++;state.status='STOPPED';return false;
            },
            sleep:async()=>{}
        });
        evaluate(ctx,between('async function reconcileOrSubmit(','async function observeResponse('));
        const state={status:'RUNNING',phase:'SUBMITTING',
            targetUrl:'https://chatgpt.com/c/locked',tabId:33,
            queue:['Potentially submitted'],currentMessage:'Potentially submitted',
            submissionClickLatchedAt:Date.now()-70000,
            userCountBefore:0,userTurnKeysBefore:[],lastProgressAt:Date.now()-70000};
        await ctx.reconcileOrSubmit(state);
        assert.equal(observations,2);
        assert.equal(recoveries,1);
        assert.equal(deferrals,0);
        assert.ok(state.submissionClickLatchedAt);
        assert.deepEqual([...state.queue],['Potentially submitted']);
        assert.equal(state.targetUrl,'https://chatgpt.com/c/locked');
    });


    await test('Acknowledged Send storage failure retains original phase, latch and pending queue',async()=>{
        let writes=0;
        let localControl=null;
        const ctx=makeContext({
            chrome:{storage:{
                local:{get:async()=>structuredClone(localControl)},
                session:{get:async()=>({skipeonStopRecoveryFenceV1:null})}
            }},
            persistState:async()=>{
                writes++;throw Error('durable storage unavailable');
            }
        });
        evaluate(ctx);
        const state={status:'RUNNING',phase:'SUBMITTING',
            queue:['sent maybe','next'],currentMessage:'sent maybe',
            runEpoch:'owned',submissionClickLatchedAt:7777,sendAttempt:1,
            submittedUserTurnCommitted:false,submittedUserTurnKey:null,
            recoveryReason:'click pending'};
        localControl={
            automationState:structuredClone(state),automationRunEpoch:state.runEpoch,
            automationUserStop:false,skipeonStopPriorityIntentV1:null,isRunning:true
        };
        await assert.rejects(ctx.commitSubmissionAcknowledgment(state,{
            submitted:true,userCount:3,userTurnKey:'new-user-turn'
        }),/durable storage unavailable/);
        assert.equal(writes,1);
        assert.equal(state.phase,'SUBMITTING');
        assert.equal(state.submissionClickLatchedAt,7777);
        assert.equal(state.submittedUserTurnCommitted,false);
        assert.equal(state.submittedUserTurnKey,null);
        assert.equal(state.recoveryReason,'click pending');
        assert.deepEqual([...state.queue],['sent maybe','next']);
    });

    await test('Durable positive Send acknowledgment commits WAITING before modifying active worker',async()=>{
        let committed=null,localControl=null;
        const ctx=makeContext({
            chrome:{storage:{
                local:{get:async()=>structuredClone(localControl)},
                session:{get:async()=>({skipeonStopRecoveryFenceV1:null})}
            }},
            persistState:async candidate=>{
                assert.equal(candidate.phase,'WAITING');
                assert.equal(candidate.submissionClickLatchedAt,null);
                committed=JSON.parse(JSON.stringify(candidate));
                localControl.automationState=structuredClone(candidate);
                return true;
            }
        });
        evaluate(ctx);
        const state={status:'RUNNING',phase:'SUBMITTING',
            queue:['sent maybe','next'],currentMessage:'sent maybe',
            runEpoch:'owned',submissionClickLatchedAt:7777,sendAttempt:1,
            responseBusySeen:false,submittedUserTurnCommitted:false};
        localControl={
            isRunning:true,automationRunEpoch:state.runEpoch,
            automationUserStop:false,skipeonStopPriorityIntentV1:null,
            automationState:structuredClone(state)
        };
        assert.equal(await ctx.commitSubmissionAcknowledgment(state,{
            submitted:true,userCount:3,userTurnKey:'user-key',busy:true
        }),true);
        assert.equal(committed.phase,'WAITING');
        assert.equal(committed.submittedUserTurnKey,'user-key');
        assert.equal(state.phase,'WAITING');
        assert.equal(state.submissionClickLatchedAt,null);
        assert.equal(state.responseBusySeen,true);
        assert.deepEqual([...state.queue],['sent maybe','next']);
    });

    await test('Superseded Send acknowledgment cannot overwrite newer run or erase uncertainty',async()=>{
        let localControl=null;
        const ctx=makeContext({
            chrome:{storage:{
                local:{get:async()=>structuredClone(localControl)},
                session:{get:async()=>({skipeonStopRecoveryFenceV1:null})}
            }},
            persistState:async candidate=>{
                candidate.status='STOPPED';return false;
            }
        });
        evaluate(ctx);
        const state={status:'RUNNING',phase:'SUBMITTING',
            queue:['possibly sent','next'],currentMessage:'possibly sent',
            runEpoch:'obsolete',submissionClickLatchedAt:345,sendAttempt:1,
            submittedUserTurnCommitted:false};
        localControl={
            automationState:structuredClone(state),automationRunEpoch:state.runEpoch,
            automationUserStop:false,skipeonStopPriorityIntentV1:null,isRunning:true
        };
        assert.equal(await ctx.commitSubmissionAcknowledgment(state,{
            submitted:true,userCount:12,userTurnKey:'key'
        }),false);
        assert.equal(state.status,'STOPPED');
        assert.equal(state.phase,'SUBMITTING');
        assert.equal(state.submissionClickLatchedAt,345);
        assert.equal(state.submittedUserTurnCommitted,false);
        assert.deepEqual([...state.queue],['possibly sent','next']);
    });


    await test('Foreign chat with matching prompt text cannot contaminate queued Send identity',async()=>{
        let recoveries=0,commits=0;
        const ctx=makeContext({
            __strictObservedTarget:true,isRunning:true,normalizeText,
            resolveTargetTab:async()=>({id:7}),
            inspectConversation:async()=>({
                href:'https://chatgpt.com/c/foreign',
                userCount:2,userTurnKeys:['baseline','foreign-turn'],
                userTurnOrdinals:[1,2],userTexts:['earlier','exact queued prompt'],
                latestUserTurnKey:'foreign-turn',
                busy:false,composerText:''
            }),
            persistState:async()=>{commits++;return true;},
            enterRecovery:async state=>{recoveries++;state.status='STOPPED';return false;}
        });
        evaluate(ctx,between('async function reconcileOrSubmit(',
            'async function observeResponse('));
        const state={status:'RUNNING',phase:'SUBMITTING',runEpoch:'owned',
            targetUrl:'https://chatgpt.com/c/locked',tabId:7,
            queue:['exact queued prompt'],currentMessage:'exact queued prompt',
            userTurnKeysBefore:['baseline'],maxUserTurnOrdinalBefore:1,
            userCountBefore:1,submittedUserTurnKey:null,
            submissionClickLatchedAt:100};
        await ctx.reconcileOrSubmit(state);
        assert.equal(recoveries,1);
        assert.equal(commits,0);
        assert.equal(state.submittedUserTurnKey,null);
        assert.equal(state.submittedUserTurnCommitted,undefined);
        assert.equal(state.targetUrl,'https://chatgpt.com/c/locked');
        assert.deepEqual([...state.queue],['exact queued prompt']);
        assert.equal(state.submissionClickLatchedAt,100);
    });

    await test('Accepted Send records exact matching turn key, not an unrelated later key',async()=>{
        const committed=[];
        const ctx=makeContext({
            __strictObservedTarget:true,isRunning:true,normalizeText,
            resolveTargetTab:async()=>({id:7}),
            inspectConversation:async()=>({
                href:'https://chatgpt.com/c/locked',
                userCount:3,
                userTurnKeys:['baseline','matching-key','unrelated-later'],
                userTurnOrdinals:[1,2,3],
                userTexts:['earlier','exact queued prompt','different message'],
                latestUserTurnKey:'unrelated-later',
                busy:false,composerText:''
            }),
            persistState:async candidate=>{
                committed.push({
                    key:candidate.submittedUserTurnKey,
                    phase:candidate.phase
                });return true;
            },
            notifyPopup:()=>{},
            enterRecovery:async (_state,reason)=>{
                throw Error('Unexpected recovery: '+reason);
            }
        });
        evaluate(ctx,between('async function reconcileOrSubmit(',
            'async function observeResponse('));
        const state={status:'RUNNING',phase:'SUBMITTING',runEpoch:'owned',
            targetUrl:'https://chatgpt.com/c/locked',tabId:7,
            queue:['exact queued prompt'],currentMessage:'exact queued prompt',
            userTurnKeysBefore:['baseline'],maxUserTurnOrdinalBefore:1,
            userCountBefore:1,submittedUserTurnKey:null,
            submissionClickLatchedAt:100};
        await ctx.reconcileOrSubmit(state);
        assert.equal(state.phase,'WAITING');
        assert.equal(state.submittedUserTurnCommitted,true);
        assert.equal(state.submittedUserTurnKey,'matching-key');
        assert.equal(committed[0].key,'matching-key');
        assert.equal(committed[0].phase,'WAITING');
    });


    await test('Failed baseline storage write never moves worker into SUBMITTING',async()=>{
        let saves=0;
        const ctx=makeContext({
            inspectConversation:async()=>({
                href:'https://chatgpt.com/c/a',busy:false,
                conversationHasTurns:false,errorText:null,userCount:0,
                userTurnKeys:[],userTurnOrdinals:[],assistantCount:0
            }),
            adoptSubmissionIdentityBaseline:(target,snapshot)=>{
                target.userCountBefore=snapshot.userCount;
                target.userTurnKeysBefore=[];
            },
            clearRecovery:target=>{target.recoveryReason=null;},
            persistState:async()=>{saves++;throw Error('storage interrupted');}
        });
        evaluate(ctx,between('async function establishSubmissionBaseline(',
            'function adoptSubmissionIdentityBaseline('));
        const state={status:'RUNNING',phase:'READY',
            targetUrl:'https://chatgpt.com/c/a',tabId:7,
            queue:['never skip'],sendAttempt:0,currentMessage:null,
            lastAttemptOutcome:{kind:'PREVIOUS_RESPONSE'}};
        await assert.rejects(
            ctx.establishSubmissionBaseline(state,{kind:'NEW_CHAT'}),
            /storage interrupted/
        );
        assert.equal(saves,1);
        assert.equal(state.phase,'READY');
        assert.equal(state.currentMessage,null);
        assert.equal(state.sendAttempt,0);
        assert.equal(state.lastAttemptOutcome.kind,'PREVIOUS_RESPONSE');
        assert.deepEqual([...state.queue],['never skip']);
    });

    await test('Accepted baseline persists exact candidate before mutating local state',async()=>{
        let saved;
        const ctx=makeContext({normalizeText,
            inspectConversation:async()=>({
                href:'https://chatgpt.com/c/a',busy:false,
                conversationHasTurns:false,errorText:null,userCount:2,
                userTurnKeys:['existing'],userTurnOrdinals:[2],assistantCount:1
            }),
            adoptSubmissionIdentityBaseline:(target,snapshot)=>{
                target.userCountBefore=snapshot.userCount;
                target.userTurnKeysBefore=[...snapshot.userTurnKeys];
            },
            clearRecovery:()=>{},
            persistState:async next=>{
                assert.equal(next.phase,'SUBMITTING');
                assert.equal(next.currentMessage,'next prompt');
                assert.equal(live.phase,'READY');
                assert.equal(live.currentMessage,null);
                saved={...next};return true;
            }
        });
        evaluate(ctx,between('async function establishSubmissionBaseline(',
            'function adoptSubmissionIdentityBaseline('));
        const live={status:'RUNNING',runEpoch:'E1',phase:'READY',queue:['next prompt'],
            targetUrl:'https://chatgpt.com/c/a',tabId:7,sendAttempt:0,
            currentMessage:null};
        // Exact Chrome local/session readback after the test's mock commits.
        // This cannot bypass a competing durable Stop or changed run owner.
        ctx.chrome={storage:{
            local:{get:async()=>({isRunning:true,automationUserStop:false,
                automationRunEpoch:'E1',automationState:saved,
                skipeonStopPriorityIntentV1:null})},
            session:{get:async()=>({skipeonStopRecoveryFenceV1:null})}
        }};
        // Source-exact functions: no simplified owner comparator or fingerprint.
        vm.runInContext(source.slice(
            source.indexOf('function durableStateFingerprint('),
            source.indexOf('\n}\n',source.indexOf('function durableStateFingerprint('))+3),ctx);
        vm.runInContext(source.slice(
            source.indexOf('function sameDurableSerializedOwners('),
            source.indexOf('\n}\n',source.indexOf('function sameDurableSerializedOwners('))+3),ctx);
        assert.equal(await ctx.establishSubmissionBaseline(
            live,{kind:'ERROR',signature:'ERROR::'}),false);
        // Re-run through a terminal-safe new-chat fixture with identical URL.
        ctx.inspectConversation=async()=>({
            href:'https://chatgpt.com/c/a',busy:false,
            conversationHasTurns:false,errorText:null,userCount:0,
            userTurnKeys:[],userTurnOrdinals:[],assistantCount:0
        });
        assert.equal(await ctx.establishSubmissionBaseline(
            live,{kind:'NEW_CHAT'}),true);
        assert.equal(saved.phase,'SUBMITTING');
        assert.equal(live.phase,'SUBMITTING');
        assert.equal(live.currentMessage,'next prompt');
        assert.equal(live.sendAttempt,1);
    });

    await test('Fenced baseline storage mutation cannot start an obsolete worker',async()=>{
        const ctx=makeContext({
            inspectConversation:async()=>({
                href:'https://chatgpt.com/c/a',busy:false,
                conversationHasTurns:false,errorText:null,userCount:0,
                userTurnKeys:[],userTurnOrdinals:[],assistantCount:0
            }),
            adoptSubmissionIdentityBaseline:()=>{},
            clearRecovery:()=>{},
            persistState:async candidate=>{
                candidate.status='STOPPED';return false;
            }
        });
        evaluate(ctx,between('async function establishSubmissionBaseline(',
            'function adoptSubmissionIdentityBaseline('));
        const state={status:'RUNNING',phase:'READY',
            targetUrl:'https://chatgpt.com/c/a',tabId:7,
            queue:['pending'],currentMessage:null,sendAttempt:0};
        assert.equal(await ctx.establishSubmissionBaseline(
            state,{kind:'NEW_CHAT'}),false);
        assert.equal(state.status,'STOPPED');
        assert.equal(state.phase,'READY');
        assert.equal(state.currentMessage,null);
        assert.equal(state.sendAttempt,0);
        assert.deepEqual([...state.queue],['pending']);
    });


    await test('Watchdog storage failure does not mutate the old saved tab identity',async()=>{
        const old={status:'RUNNING',phase:'READY',runEpoch:'owned',
            queue:['pending'],tabId:3,targetUrl:'https://chatgpt.com/c/exact'};
        let attempts=0;
        const physical={id:4,windowId:8,status:'complete',
            incognito:false,url:'https://chatgpt.com/c/exact'};
        const ctx=makeContext({
            console:{...console,warn:()=>{}},
            isRunning:false,executionPromise:null,startInFlight:false,
            lockedTabId:3,serializedStorageMutation:fn=>fn(),
            findTargetChatTab:async()=>physical,
            chrome:{
                tabs:{
                    get:async id=>id===3
                        ? Promise.reject(Error('No tab with id: 3'))
                        : physical,
                    query:async()=>[physical]
                },
                storage:{session:{get:async()=>({skipeonStopRecoveryFenceV1:null})},local:{
                    get:async()=>({
                        automationState:structuredClone(old),
                        automationUserStop:false,automationRunEpoch:'owned',
                        skipeonStopPriorityIntentV1:null,
                        isRunning:true
                    }),
                    set:async v=>{
                        attempts++;
                        assert.equal(v.automationState.tabId,4);
                        assert.equal(v.automationState.targetUrl,'https://chatgpt.com/c/exact');
                        throw Error('storage rejected');
                    }
                }}
            }
        });
        evaluate(ctx,
            between('async function independentlyConfirmClosedTab(', '\n}\n')+'\n}',
            between('async function reconcileTargetTabBindingFromStorage(',
                'chrome.runtime.onMessage.addListener('));
        assert.equal(await ctx.reconcileTargetTabBindingFromStorage(),null);
        assert.equal(attempts,1);
        assert.equal(old.tabId,3);
        assert.equal(old.targetUrl,'https://chatgpt.com/c/exact');
        assert.equal(ctx.lockedTabId,3);
    });


    await test('Terminal response write failure cannot create an uncommitted completion marker',async()=>{
        const state={
            status:'RUNNING',phase:'WAITING',runEpoch:'owner',
            queue:['possibly answered','next'],
            currentMessage:'possibly answered',
            lastAttemptOutcome:{kind:'RESPONSE_CANDIDATE',signature:'old'},
            recoveryReason:'waiting for completion'
        };
        let attempts=0;
        const ctx=makeContext({
            persistState:async()=>{attempts++;throw Error('storage interrupted');},
            clearRecovery:next=>{next.recoveryReason=null;}
        });
        evaluate(ctx);
        await assert.rejects(
            ctx.commitTerminalResponseOutcome(state,{
                kind:'RESPONSE',signature:'assistant-new'
            }),/storage interrupted/
        );
        assert.equal(attempts,1);
        assert.equal(state.status,'RUNNING');
        assert.equal(state.phase,'WAITING');
        assert.equal(state.lastAttemptOutcome.kind,'RESPONSE_CANDIDATE');
        assert.equal(state.recoveryReason,'waiting for completion');
        assert.deepEqual([...state.queue],['possibly answered','next']);
    });

    await test('Terminal error write failure preserves original response evidence',async()=>{
        const state={status:'RUNNING',phase:'WAITING',runEpoch:'owner',
            queue:['errored','remaining'],
            lastAttemptOutcome:{kind:'ERROR_CANDIDATE',text:'Temporary'},
            recoveryReason:'checking terminal error'};
        const ctx=makeContext({
            persistState:async()=>{throw Error('disk unavailable');},
            clearRecovery:next=>{next.recoveryReason=null;}
        });
        evaluate(ctx);
        await assert.rejects(
            ctx.commitTerminalResponseOutcome(state,{
                kind:'ERROR',text:'Final error'
            }),/disk unavailable/
        );
        assert.equal(state.lastAttemptOutcome.kind,'ERROR_CANDIDATE');
        assert.equal(state.lastAttemptOutcome.text,'Temporary');
        assert.equal(state.recoveryReason,'checking terminal error');
        assert.deepEqual([...state.queue],['errored','remaining']);
    });

    await test('Terminal response and error commits publish only after durable acceptance',async()=>{
        for(const outcome of [
            {kind:'RESPONSE',signature:'accepted'},
            {kind:'ERROR',text:'terminal error'}
        ]) {
            let persisted;
            const state={status:'RUNNING',phase:'WAITING',runEpoch:'owner',
                queue:['in progress','next'],lastAttemptOutcome:null,
                recoveryReason:'in progress'};
            const ctx=makeContext({
                persistState:async next=>{
                    assert.equal(state.lastAttemptOutcome,null);
                    assert.equal(next.lastAttemptOutcome.kind,outcome.kind);
                    assert.equal(next.recoveryReason,null);
                    persisted={...next};
                    return true;
                },
                clearRecovery:next=>{next.recoveryReason=null;}
            });
            evaluate(ctx);
            assert.equal(await ctx.commitTerminalResponseOutcome(state,outcome),true);
            assert.equal(persisted.lastAttemptOutcome.kind,outcome.kind);
            assert.equal(state.lastAttemptOutcome.kind,outcome.kind);
            assert.deepEqual([...state.queue],['in progress','next']);
        }
    });

    await test('Stale terminal outcome cannot advance a stopped or superseded worker',async()=>{
        const state={status:'RUNNING',phase:'WAITING',runEpoch:'old',
            queue:['pending','next'],lastAttemptOutcome:null};
        const ctx=makeContext({
            persistState:async candidate=>{
                candidate.status='STOPPED';return false;
            },
            clearRecovery:()=>{}
        });
        evaluate(ctx);
        assert.equal(await ctx.commitTerminalResponseOutcome(state,{
            kind:'RESPONSE',signature:'stale'
        }),false);
        assert.equal(state.status,'STOPPED');
        assert.equal(state.phase,'WAITING');
        assert.equal(state.lastAttemptOutcome,null);
        assert.deepEqual([...state.queue],['pending','next']);
    });


    await test('Unkeyed legacy persistence cannot overwrite a newer canonical epoch',async()=>{
        const saved={
            automationRunEpoch:'successor',automationUserStop:false,
            automationState:{status:'RUNNING',runEpoch:'successor',queue:['new']}
        };
        let writes=0;
        const ctx=makeContext({
            storageMutationChain:Promise.resolve(),
            redundantMessageCacheRemoved:true,
            chrome:{storage:{local:{
                get:async()=>saved,
                set:async()=>{writes++;throw Error('stale write must not execute');}
            }}}
        });
        evaluate(ctx,
            between('function serializedStorageMutation(', 'function durableStateFingerprint('),
            between('function durableStateFingerprint(', 'let offscreenCreating ='));
        const old={status:'RUNNING',phase:'READY',queue:['old']};
        assert.equal(await ctx.persistState(old,true),false);
        assert.equal(old.status,'STOPPED');
        assert.equal(writes,0);
        assert.deepEqual([...saved.automationState.queue],['new']);
    });

    await test('Unkeyed legacy persistence remains compatible without a competing epoch',async()=>{
        const saved={automationRunEpoch:null,automationUserStop:false};
        let writes=0;
        const ctx=makeContext({
            storageMutationChain:Promise.resolve(),redundantMessageCacheRemoved:true,
            lastStateFingerprint:null,lastStateWrittenAt:0,
            chrome:{storage:{local:{
                get:async()=>saved,
                set:async values=>{writes++;Object.assign(saved,values);}
            }}}
        });
        evaluate(ctx,
            between('function serializedStorageMutation(', 'function durableStateFingerprint('),
            between('function durableStateFingerprint(', 'let offscreenCreating ='));
        const legacy={status:'RUNNING',phase:'READY',queue:['pending']};
        assert.equal(await ctx.persistState(legacy,true),true);
        assert.equal(writes,1);
        assert.equal(saved.automationState.queue[0],'pending');
    });


    await test('Unkeyed legacy worker cannot overwrite keyed saved state when epoch mirror is lost',async()=>{
        const saved={
            automationRunEpoch:null, automationUserStop:false,
            automationState:{status:'RUNNING',runEpoch:'new',
                startedAt:567,queue:['new prompt']}
        };
        let writes=0;
        const ctx=makeContext({
            storageMutationChain:Promise.resolve(),redundantMessageCacheRemoved:true,
            chrome:{storage:{local:{
                get:async()=>saved,
                set:async()=>{writes++;throw Error('must not write');}
            }}}
        });
        evaluate(ctx,
            between('function serializedStorageMutation(', 'function durableStateFingerprint('),
            between('function durableStateFingerprint(', 'let offscreenCreating ='));
        const obsolete={status:'RUNNING',phase:'READY',startedAt:123,
            queue:['obsolete prompt']};
        assert.equal(await ctx.persistState(obsolete,true),false);
        assert.equal(obsolete.status,'STOPPED');
        assert.equal(writes,0);
        assert.equal(saved.automationState.queue[0],'new prompt');
    });

    await test('Legacy state with mismatched startedAt cannot replace another unkeyed saved run',async()=>{
        const saved={automationRunEpoch:null,automationUserStop:false,
            automationState:{status:'RUNNING',startedAt:567,queue:['current']}};
        let writes=0;
        const ctx=makeContext({
            storageMutationChain:Promise.resolve(),
            chrome:{storage:{local:{
                get:async()=>saved,
                set:async()=>{writes++;}
            }}}
        });
        evaluate(ctx,
            between('function serializedStorageMutation(', 'function durableStateFingerprint('),
            between('function durableStateFingerprint(', 'let offscreenCreating ='));
        const obsolete={status:'RUNNING',startedAt:123,queue:['old']};
        assert.equal(await ctx.persistState(obsolete,true),false);
        assert.equal(writes,0);
    });

    await test('Keyed caller rejects contradictory saved owner even when mirror matches',async()=>{
        const saved={automationRunEpoch:'old',automationUserStop:false,
            automationState:{status:'RUNNING',runEpoch:'new',queue:['new']}};
        let writes=0;
        const ctx=makeContext({
            storageMutationChain:Promise.resolve(),
            chrome:{storage:{local:{
                get:async()=>saved,
                set:async()=>{writes++;}
            }}}
        });
        evaluate(ctx,
            between('function serializedStorageMutation(', 'function durableStateFingerprint('),
            between('function durableStateFingerprint(', 'let offscreenCreating ='));
        assert.equal(await ctx.persistState({
            status:'RUNNING',runEpoch:'old',queue:['obsolete']
        },true),false);
        assert.equal(writes,0);
    });


    await test('Unknown phase with latched possible Send stays held without resetting to READY or replay',async()=>{
        let retain=0,attempts=0,saves=0;
        const ctx=makeContext({
            isRunning:true,
            retainExpiredIntentForReview:async state=>{
                retain++;
                assert.equal(state.phase,'CORRUPTED_LEGACY_PHASE');
                assert.equal(state.submissionClickLatchedAt,101);
                return false; // simulate rejected/absent durable hold receipt
            },
            persistState:async()=>{saves++;return true;},
            reconcileOrSubmit:async()=>{attempts++;throw Error('Must not replay uncertain Send');}
        });
        evaluate(ctx,queueRunner);
        // Source extraction also declares a real, storage-backed retention
        // routine. Bind the rejection fault injection AFTER source load.
        ctx.retainExpiredIntentForReview=async state=>{
            retain++;
            assert.equal(state.phase,'CORRUPTED_LEGACY_PHASE');
            return false;
        };
        const state={status:'RUNNING',phase:'CORRUPTED_LEGACY_PHASE',
            queue:['possibly sent','next'],currentMessage:'possibly sent',
            submissionClickLatchedAt:101,submittedUserTurnCommitted:false};
        // Native control state is already durably committed BEFORE this
        // restored controller is allowed to inspect a possibly-clicked Send.
        // Model the actual two independent Stop stores, not a bypass.
        state.runEpoch='G16-frozen-restore-owner';
        const storedControl={
            isRunning:true,automationUserStop:false,
            automationRunEpoch:state.runEpoch,
            automationState:structuredClone(state),
            skipeonStopPriorityIntentV1:null
        };
        ctx.chrome={storage:{
            local:{get:async()=>structuredClone(storedControl)},
            session:{get:async()=>({skipeonStopRecoveryFenceV1:null})}
        }};
        // Source-exact serializer comparator, never a lax test substitute.
        vm.runInContext(between('function sameDurableSerializedOwners(', '\n}\n')+'\n}',ctx);
        assert.equal(ctx.hasUnconfirmedLatchedOccurrence(state),true);
        await ctx.processQueue(state);
        assert.equal(retain,1);
        assert.equal(attempts,0);
        assert.equal(saves,0);
        assert.equal(state.phase,'CORRUPTED_LEGACY_PHASE');
        assert.deepEqual([...state.queue],['possibly sent','next']);
    });

    await test('Unknown phase with committed user turn resumes WAITING not resend',async()=>{
        let savedPhase=null, observations=0, durableControl=null;
        const ctx=makeContext({
            isRunning:true,chrome:{storage:{
                local:{get:async()=>structuredClone(durableControl)},
                session:{get:async()=>({skipeonStopRecoveryFenceV1:null})}
            }},
            persistState:async candidate=>{savedPhase=candidate.phase;durableControl.automationState=structuredClone(candidate);return true;},
            waitForResponse:async state=>{observations++;state.status='STOPPED';}
        });
        evaluate(ctx,queueRunner);
        const state={status:'RUNNING',phase:'UNRECOGNIZED',
            queue:['already sent'],currentMessage:'already sent',
            submittedUserTurnCommitted:true,submittedUserTurnKey:'turn-123',
            sendAttempt:1,userTurnKeysBefore:['turn-122'],runEpoch:'run-1'};
        durableControl={
            isRunning:true,automationUserStop:false,automationRunEpoch:state.runEpoch,
            automationState:structuredClone(state),skipeonStopPriorityIntentV1:null
        };
        // Reject absent physical attempt, fallback key, and duplicate pre-Send key.
        for (const weaker of [
            {...state,sendAttempt:0},
            {...state,submittedUserTurnKey:'fallback-turn-forged'},
            {...state,userTurnKeysBefore:['turn-123']}
        ]) {
            const rejected=ctx.classifyRecoveredQueuePhase(weaker);
            assert.equal(rejected.phase,'SUBMITTING');
            assert.equal(rejected.holdUnbound,true);
        }
        assert.equal(ctx.classifyRecoveredQueuePhase(state).phase,'WAITING');
        assert.equal(ctx.classifyRecoveredQueuePhase(state).holdUnbound,false);
        await ctx.processQueue(state);
        assert.equal(savedPhase,'WAITING');
        assert.equal(observations,1);
        assert.deepEqual([...state.queue],['already sent']);
    });

    await test('Failed phase repair cannot overwrite in-memory Send state',async()=>{
        const ctx=makeContext({
            isRunning:true,
            persistState:async candidate=>{
                throw Error('storage unavailable');
            }
        });
        evaluate(ctx,queueRunner);
        const state={status:'RUNNING',phase:'UNKNOWN',
            queue:['pending'],currentMessage:'pending',
            submissionClickLatchedAt:101,runEpoch:'G16-error-owner'};
        const localControl={
            isRunning:true,automationUserStop:false,
            automationRunEpoch:state.runEpoch,
            automationState:structuredClone(state),
            skipeonStopPriorityIntentV1:null
        };
        ctx.chrome={storage:{
            local:{get:async()=>structuredClone(localControl)},
            session:{get:async()=>({skipeonStopRecoveryFenceV1:null})}
        }};
        await assert.rejects(ctx.processQueue(state),/storage unavailable/);
        assert.equal(state.phase,'UNKNOWN');
        assert.equal(state.submissionClickLatchedAt,101);
        assert.deepEqual([...state.queue],['pending']);
    });


    await test('Loaded image-only assistant reply counts as terminal content without text',async()=>{
        const media={tagName:'IMG',complete:true,naturalWidth:1024,
            naturalHeight:768,currentSrc:'https://chatgpt.com/media/finished'};
        const assistant={
            innerText:'',textContent:'',parentElement:null,
            querySelector:()=>null,
            querySelectorAll:selector=>selector === 'img, canvas, video, audio'
                ? [media] : []
        };
        const main={querySelectorAll:()=>[]};
        const ctx=makeContext({
            document:{
                body:main,querySelector:x=>x==='main'?main:null,
                querySelectorAll:x=>x==='[data-message-author-role="assistant"]'
                    ? [assistant]:[]
            },
            location:{href:'https://chatgpt.com/c/exact'},
            window:{getComputedStyle:()=>({
                display:'block',visibility:'visible',opacity:'1'
            })},
            chrome:{scripting:{executeScript:async({func,args})=>[
                {result:await func(...args)}
            ]}}
        });
        evaluate(ctx,between('async function inspectConversation(',
            'async function waitForSafeSubmissionWindow('));
        const snapshot=await ctx.inspectConversation(33,'next prompt');
        assert.equal(snapshot.latestAssistantHasContent,true);
        assert.equal(snapshot.latestAssistantPostResponseAction,false);
        assert.ok(snapshot.latestAssistantSignature.includes('::ready=1'));
        assert.ok(snapshot.latestAssistantSignature.includes('::mediaSignature='));
        assert.equal(snapshot.latestAssistantSignature.includes('finished'),false,
            'never persist signed URL or media source tokens');
        media.currentSrc='data:image/png;base64,'+'A'.repeat(200000);
        const dataUrlResult=await ctx.inspectConversation(33,'next prompt');
        assert.ok(dataUrlResult.latestAssistantSignature.length<300,
            'huge inline media sources cannot inflate durable response fingerprints');
        assert.equal(dataUrlResult.latestAssistantSignature.includes('base64'),false);
    });

    await test('Loading image placeholders cannot prematurely unblock queued Send',async()=>{
        const media={tagName:'IMG',complete:false,naturalWidth:0,
            naturalHeight:0,currentSrc:'https://chatgpt.com/media/loading'};
        const assistant={
            innerText:'',textContent:'',parentElement:null,
            querySelector:()=>null,
            querySelectorAll:x=>x==='img, canvas, video, audio'?[media]:[]
        };
        const main={querySelectorAll:()=>[]};
        const ctx=makeContext({
            document:{
                body:main,querySelector:x=>x==='main'?main:null,
                querySelectorAll:x=>x==='[data-message-author-role="assistant"]'
                    ?[assistant]:[]
            },
            location:{href:'https://chatgpt.com/c/exact'},
            window:{getComputedStyle:()=>({
                display:'block',visibility:'visible',opacity:'1'
            })},
            chrome:{scripting:{executeScript:async({func,args})=>[
                {result:await func(...args)}
            ]}}
        });
        evaluate(ctx,between('async function inspectConversation(',
            'async function waitForSafeSubmissionWindow('));
        const loading=await ctx.inspectConversation(33,'next prompt');
        assert.equal(loading.latestAssistantHasContent,false);
        media.complete=true;media.naturalWidth=1024;media.naturalHeight=768;
        const ready=await ctx.inspectConversation(33,'next prompt');
        assert.equal(ready.latestAssistantHasContent,true);
        assert.notEqual(ready.latestAssistantSignature,loading.latestAssistantSignature);
    });


    await test('WAITING never attributes a re-rendered older assistant to the latest unanswered user',async()=>{
        const makeTurn=(role,text)=>({
            parentElement:null,innerText:text,textContent:text,
            getAttribute:key=>key==='data-message-author-role'?role:null,
            closest:()=>null,querySelector:()=>null,querySelectorAll:()=>[]
        });
        const oldAssistant=makeTurn('assistant','Old completed answer');
        const unansweredUser=makeTurn('user','Queued prompt');
        const roles=[oldAssistant,unansweredUser];
        const main={querySelectorAll:()=>[]};
        const ctx=makeContext({
            document:{
                body:main,
                querySelector:key=>key==='main'?main:null,
                querySelectorAll:key=>{
                    if(key==='[data-message-author-role]')return roles;
                    if(key==='[data-message-author-role="assistant"]')return [oldAssistant];
                    return [];
                }
            },
            window:{getComputedStyle:()=>({
                display:'block',visibility:'visible',opacity:'1'
            })},
            chrome:{scripting:{executeScript:async({func,args})=>[
                {result:await func(...args)}
            ]}}
        });
        evaluate(ctx,responseObserver);
        const pending=await ctx.observeResponse({
            tabId:33,currentMessage:'Queued prompt',
            submittedUserTurnCommitted:true,assistantCountBefore:0
        });
        assert.equal(pending.foreignUserTurn,false);
        assert.equal(pending.ownedTurnExists,false);
        assert.equal(pending.hasContent,false);
    });

    await test('WAITING ignores unloaded assistant media until actual readiness',async()=>{
        const media={tagName:'IMG',complete:false,naturalWidth:0,naturalHeight:0,
            currentSrc:'https://chatgpt.com/media/incomplete'};
        const assistant={innerText:'',textContent:'',parentElement:null,
            querySelector:()=>null,
            querySelectorAll:selector=>selector==='img, canvas, video, audio'?[media]:[]};
        const main={querySelectorAll:()=>[]};
        const ctx=makeContext({
            document:{
                body:main,querySelector:x=>x==='main'?main:null,
                querySelectorAll:x=>x==='[data-message-author-role="assistant"]'?[assistant]:[]
            },
            location:{href:'https://chatgpt.com/c/exact'},
            window:{getComputedStyle:()=>({
                display:'block',visibility:'visible',opacity:'1'
            })},
            chrome:{scripting:{executeScript:async({func,args})=>[
                {result:await func(...args)}
            ]}}
        });
        evaluate(ctx,responseObserver);
        const pending=await ctx.observeResponse({tabId:33,assistantCountBefore:0});
        assert.equal(pending.ownedTurnExists,true);
        assert.equal(pending.hasContent,false,
            'a placeholder must never certify response completion');
        media.complete=true;media.naturalWidth=1024;media.naturalHeight=768;
        const ready=await ctx.observeResponse({tabId:33,assistantCountBefore:0});
        assert.equal(ready.hasContent,true);
        assert.notEqual(ready.signature,pending.signature,
            'actual media readiness must reset the response stability clock');
        assert.ok(ready.signature.includes('::ready=1'));
        media.currentSrc='data:image/png;base64,'+'S'.repeat(200000);
        const longSource=await ctx.observeResponse({tabId:33,assistantCountBefore:0});
        assert.ok(longSource.signature.length<300,
            'do not persist large or signed media sources');
        assert.equal(longSource.signature.includes('base64'),false);
    });

    await test('WAITING text with stalled media uses conservative stable-response fallback',async()=>{
        const media={tagName:'VIDEO',readyState:0,width:640,height:480,
            currentSrc:'https://chatgpt.com/media/video'};
        const assistant={innerText:'Text is displayed',textContent:'Text is displayed',
            parentElement:null,querySelector:()=>null,
            querySelectorAll:s=>s==='img, canvas, video, audio'?[media]:[]};
        const main={querySelectorAll:()=>[]};
        const ctx=makeContext({
            document:{
                body:main,querySelector:x=>x==='main'?main:null,
                querySelectorAll:x=>x==='[data-message-author-role="assistant"]'?[assistant]:[]
            },
            window:{getComputedStyle:()=>({
                display:'block',visibility:'visible',opacity:'1'
            })},
            chrome:{scripting:{executeScript:async({func,args})=>[
                {result:await func(...args)}
            ]}}
        });
        evaluate(ctx,responseObserver);
        const partial=await ctx.observeResponse({tabId:33,assistantCountBefore:0});
        assert.equal(partial.hasContent,true,
            'stable text must remain recoverable even when an attachment never loads');
        assert.equal(partial.postResponseAction,false,
            'pending media may not use the short terminal action window');
        media.readyState=3;
        const finished=await ctx.observeResponse({tabId:33,assistantCountBefore:0});
        assert.equal(finished.hasContent,true);
        assert.notEqual(partial.signature,finished.signature);
    });

    await test('Previous assistant text cannot certify a reply to a newer unanswered user turn',async()=>{
        const assistant={
            innerText:'Old answer',textContent:'Old answer',parentElement:null,
            getAttribute:k=>k==='data-message-author-role'?'assistant':null,
            closest:()=>null,querySelector:()=>null,querySelectorAll:()=>[]
        };
        const user={
            innerText:'New unanswered prompt',textContent:'New unanswered prompt',
            parentElement:null,
            getAttribute:k=>k==='data-message-author-role'?'user':null,
            closest:()=>null,querySelector:()=>null,querySelectorAll:()=>[]
        };
        const main={querySelectorAll:()=>[]};
        const ctx=makeContext({
            document:{
                body:main,querySelector:s=>s==='main'?main:null,
                querySelectorAll:s=>{
                    if(s==='[data-message-author-role]')return [assistant,user];
                    if(s==='[data-message-author-role="user"]')return [user];
                    if(s==='[data-message-author-role="assistant"]')return [assistant];
                    return [];
                }
            },
            location:{href:'https://chatgpt.com/c/locked'},
            window:{getComputedStyle:()=>({
                display:'block',visibility:'visible',opacity:'1'
            })},
            chrome:{scripting:{executeScript:async({func,args})=>[
                {result:await func(...args)}
            ]}}
        });
        evaluate(ctx,between('async function inspectConversation(',
            'const UNCONFIRMED_PREDECESSOR_SETTLE_MS'));
        const snapshot=await ctx.inspectConversation(33,'next prompt');
        assert.equal(snapshot.latestTurnRole,'user');
        assert.equal(snapshot.latestAssistantHasContent,false);
        assert.equal(snapshot.latestUserText,'New unanswered prompt');
    });

    await test('Deferred unanswered prior user turn qualifies for unattended next prompt only after stable idle',async()=>{
        let clock=120000, observations=0,writes=0,localControl=null;
        class FakeDate extends Date{static now(){return clock;}}
        const snap={
            href:'https://chatgpt.com/c/locked',busy:false,errorText:null,
            composerExists:true,composerText:'',latestTurnRole:'user',
            latestUserText:'Prior unanswered command',latestUserTurnKey:'turn-1',
            latestAssistantHasContent:false,userCount:1,conversationHasTurns:true
        };
        const ctx=makeContext({
            Date:FakeDate,isRunning:true,normalizeText,
            inspectConversation:async()=>{observations++;return {...snap};},
            resolveTargetTab:async()=>({id:33,url:snap.href}),
            reconcileObservedChatTarget:(_state,url)=>url===snap.href,
            persistState:async next=>{
                writes++;localControl.automationState=JSON.parse(JSON.stringify(next));return true;},
            chrome:{storage:{
               local:{get:async()=>JSON.parse(JSON.stringify(localControl))},
               session:{get:async()=>({skipeonStopRecoveryFenceV1:null})}
            }},
            clearRecovery:state=>{state.recoveryReason=null;state.recoveryAttempt=0;},
            sleep:async()=>{clock+=30000;}
        });
        evaluate(ctx,
            between('const UNCONFIRMED_PREDECESSOR_SETTLE_MS',
                'async function waitForSafeSubmissionWindow('),
            between('async function waitForSafeSubmissionWindow(',
                'async function establishSubmissionBaseline('));
        const state={
            status:'RUNNING',phase:'READY',runEpoch:'owner',
            tabId:33,targetUrl:snap.href,
            lastAttemptOutcome:{kind:'DEFERRED_UNCONFIRMED_SEND'},
            queue:['next distinct queued prompt'],
            unresolvedSubmissions:[{
                message:'Prior unanswered command',kind:'UNCONFIRMED_RESPONSE_OUTCOME',
                runEpoch:'owner',recordedAt:1000
            }],runUnresolvedStartCount:0
        };
        localControl={automationState:JSON.parse(JSON.stringify(state)),
            automationRunEpoch:state.runEpoch,automationUserStop:false,
            skipeonStopPriorityIntentV1:null,isRunning:true};
        const window=await ctx.waitForSafeSubmissionWindow(state);
        assert.equal(window.kind,'DEFERRED_IDLE');
        assert.equal(state.lastPreSubmissionOutcome.kind,'DEFERRED_PREDECESSOR_IDLE');
        assert.equal(state.queue[0],'next distinct queued prompt');
        assert.equal(state.unresolvedSubmissions.length,1);
        assert.ok(observations>=3);
        assert.ok(writes>=3);
    });

    await test('Direct 45-minute timeout enters the same stable-idle recovery contract as the legacy fallback',async()=>{
        let now=200000;
        class Clock extends Date{static now(){return now;}}
        const ctx=makeContext({
            Date:Clock,normalizeText,isRunning:true,
            persistState:async()=>true,notifyPopup:()=>{}
        });
        evaluate(ctx,waitSafe);
        const state={
            status:'RUNNING',phase:'WAITING',runEpoch:'owner',
            queue:['previous prompt','next distinct prompt'],
            currentMessage:'previous prompt',errorTextBefore:null,
            unresolvedSubmissions:[],runUnresolvedStartCount:0
        };
        assert.equal(await ctx.commitNextQueuedOccurrence(state,{
            kind:'RESPONSE_UNOBSERVABLE_TIMEOUT',
            reason:'Confirmed idle deadline on exact submitted turn',
            possibleSubmission:true
        }),true);
        assert.equal(state.status,'RUNNING');
        assert.equal(state.phase,'READY');
        assert.equal(state.queue[0],'next distinct prompt');
        assert.equal(state.unresolvedSubmissions[0].kind,'RESPONSE_UNOBSERVABLE_TIMEOUT');
        assert.equal(state.unresolvedSubmissions[0].replayAllowed,false);
        const snap={busy:false,errorText:null,composerExists:true,
            composerText:'',latestTurnRole:'user',
            latestUserText:'previous prompt',latestUserTurnKey:'turn-A',
            latestAssistantHasContent:false,userCount:1};
        assert.equal(ctx.deferredIdleContinuationCandidate(state,snap),null,
            'an unresolved timed-out turn cannot bypass settling');
        now+=65000;
        const proof=ctx.deferredIdleContinuationCandidate(state,snap);
        assert.ok(proof);
        assert.equal(proof.repeated,false);
        state.queue[0]='previous prompt';
        assert.equal(ctx.repeatedUnansweredQueuedOccurrence(state),true);
        assert.equal(ctx.deferredIdleContinuationCandidate(state,snap),null,
            'same occurrence cannot be replayed merely because its content matches');
    });

    await test('Inherited exact pre-Send error permits timeout continuation but changed or unbound banners do not',async()=>{
        let now=200000;
        class Clock extends Date{static now(){return now;}}
        const ctx=makeContext({
            Date:Clock,normalizeText,isRunning:true,
            persistState:async()=>true,notifyPopup:()=>{}
        });
        evaluate(ctx,waitSafe);
        const old='Message delivery timed out. Please try again.';
        const state={
            status:'RUNNING',phase:'WAITING',runEpoch:'owner',
            queue:['previous prompt','next distinct prompt'],
            currentMessage:'previous prompt',
            errorTextBefore:old,unresolvedSubmissions:[],
            runUnresolvedStartCount:0
        };
        await ctx.commitNextQueuedOccurrence(state,{
            kind:'RESPONSE_UNOBSERVABLE_TIMEOUT',
            reason:'Inherited platform banner was unchanged',
            possibleSubmission:true
        });
        assert.equal(state.unresolvedSubmissions[0].preSendErrorText,old);
        now+=65000;
        const snap={busy:false,errorText:old,composerExists:true,
            composerText:'',latestTurnRole:'user',
            latestUserText:'previous prompt',latestUserTurnKey:'turn-A',
            latestAssistantHasContent:false,userCount:1};
        assert.ok(ctx.deferredIdleContinuationCandidate(state,snap));
        assert.equal(ctx.deferredIdleContinuationCandidate(state,{
            ...snap,errorText:'New failure'
        }),null);
        assert.equal(ctx.deferredIdleContinuationCandidate(state,{
            ...snap,busy:true
        }),null);
        delete state.unresolvedSubmissions[0].preSendErrorText;
        assert.equal(ctx.deferredIdleContinuationCandidate(state,snap),null,
            'old unbound timeout receipt cannot certify an error banner');
    });

    await test('READY observes a direct timeout predecessor and automatically admits distinct next prompt after stable idle',async()=>{
        let clock=200000,reads=0,writes=0,localControl=null;
        class Clock extends Date{static now(){return clock;}}
        const snap={
            href:'https://chatgpt.com/c/locked',busy:false,errorText:null,
            composerExists:true,composerText:'',latestTurnRole:'user',
            latestUserText:'timed out predecessor',latestUserTurnKey:'turn-old',
            latestAssistantHasContent:false,userCount:1,conversationHasTurns:true
        };
        const ctx=makeContext({
            Date:Clock,isRunning:true,normalizeText,
            inspectConversation:async()=>{reads++;return {...snap};},
            resolveTargetTab:async()=>({id:33,url:snap.href}),
            reconcileObservedChatTarget:()=>true,
            persistState:async next=>{writes++;localControl.automationState=JSON.parse(JSON.stringify(next));return true;},
            chrome:{storage:{
                local:{get:async()=>JSON.parse(JSON.stringify(localControl))},
                session:{get:async()=>({skipeonStopRecoveryFenceV1:null})}
            }},
            clearRecovery:state=>{state.recoveryReason=null;state.recoveryAttempt=0;},
            sleep:async()=>{clock+=30000;}
        });
        evaluate(ctx,waitSafe);
        const state={
            status:'RUNNING',phase:'READY',runEpoch:'owner',
            tabId:33,targetUrl:snap.href,queue:['distinct next'],
            lastAttemptOutcome:{kind:'DEFERRED_UNCONFIRMED_SEND'},
            runUnresolvedStartCount:0,unresolvedSubmissions:[{
                message:'timed out predecessor',
                kind:'RESPONSE_UNOBSERVABLE_TIMEOUT',
                runEpoch:'owner',recordedAt:1000,possibleSubmission:true,
                replayAllowed:false
            }]
        };
        localControl={automationState:JSON.parse(JSON.stringify(state)),
            automationRunEpoch:state.runEpoch,automationUserStop:false,
            skipeonStopPriorityIntentV1:null,isRunning:true};
        const ready=await ctx.waitForSafeSubmissionWindow(state);
        assert.equal(ready.kind,'DEFERRED_IDLE');
        assert.ok(reads>=3);
        assert.ok(writes>=3);
        assert.equal(state.queue[0],'distinct next');
        assert.equal(state.lastPreSubmissionOutcome.kind,'DEFERRED_PREDECESSOR_IDLE');
    });

    await test('READY recognizes an unchanged pre-Send delivery banner on a directly timed-out predecessor',async()=>{
        let clock=200000,reads=0,localControl=null;
        class Clock extends Date{static now(){return clock;}}
        const old='Message delivery timed out. Please try again.';
        const snap={
            href:'https://chatgpt.com/c/locked',busy:false,errorText:old,
            composerExists:true,composerText:'',latestTurnRole:'user',
            latestUserText:'timed out predecessor',latestUserTurnKey:'turn-old',
            latestAssistantHasContent:false,userCount:1,conversationHasTurns:true
        };
        const ctx=makeContext({
            Date:Clock,isRunning:true,normalizeText,
            inspectConversation:async()=>{reads++;return {...snap};},
            resolveTargetTab:async()=>({id:33,url:snap.href}),
            reconcileObservedChatTarget:()=>true,
            persistState:async next=>{localControl.automationState=JSON.parse(JSON.stringify(next));return true;},
            chrome:{storage:{
                local:{get:async()=>JSON.parse(JSON.stringify(localControl))},
                session:{get:async()=>({skipeonStopRecoveryFenceV1:null})}
            }},
            clearRecovery:state=>{state.recoveryReason=null;state.recoveryAttempt=0;},
            sleep:async()=>{clock+=30000;}
        });
        evaluate(ctx,waitSafe);
        const state={
            status:'RUNNING',phase:'READY',runEpoch:'owner',
            tabId:33,targetUrl:snap.href,queue:['distinct next'],
            lastAttemptOutcome:{kind:'DEFERRED_UNCONFIRMED_SEND'},
            runUnresolvedStartCount:0,unresolvedSubmissions:[{
                message:'timed out predecessor',
                kind:'RESPONSE_UNOBSERVABLE_TIMEOUT',
                preSendErrorText:old,
                runEpoch:'owner',recordedAt:1000,possibleSubmission:true,
                replayAllowed:false
            }]
        };
        localControl={automationState:JSON.parse(JSON.stringify(state)),
            automationRunEpoch:state.runEpoch,automationUserStop:false,
            skipeonStopPriorityIntentV1:null,isRunning:true};
        const ready=await ctx.waitForSafeSubmissionWindow(state);
        assert.equal(ready.kind,'DEFERRED_IDLE');
        assert.ok(reads>=3);
        assert.equal(state.queue[0],'distinct next');
    });

    await test('Idle recovery never bypasses wrong turn, draft, active generation or inherited uncertainty',async()=>{
        let now=120000;
        class FakeDate extends Date{static now(){return now;}}
        const ctx=makeContext({Date:FakeDate,normalizeText});
        evaluate(ctx,between('const UNCONFIRMED_PREDECESSOR_SETTLE_MS',
            'async function waitForSafeSubmissionWindow('));
        const state={status:'RUNNING',phase:'READY',runEpoch:'owner',queue:['next'],
            lastAttemptOutcome:{kind:'DEFERRED_UNCONFIRMED_SEND'},
            runUnresolvedStartCount:0,
            unresolvedSubmissions:[{message:'Prior',kind:'UNCONFIRMED_RESPONSE_OUTCOME',
                runEpoch:'owner',recordedAt:1000}]};
        const snap={busy:false,errorText:null,composerExists:true,
            composerText:'',latestTurnRole:'user',
            latestUserText:'Prior',latestUserTurnKey:'turn1',
            latestAssistantHasContent:false,userCount:1};
        assert.ok(ctx.deferredIdleContinuationCandidate(state,snap));
        for(const changed of [
            {latestUserText:'Another user message'},
            {composerText:'Unsent user draft'},
            {busy:true},{composerExists:false},
            {latestTurnRole:'assistant'},
            {latestAssistantHasContent:true}
        ]){
            assert.equal(ctx.deferredIdleContinuationCandidate(
                state,{...snap,...changed}),null);
        }
        state.runUnresolvedStartCount=1;
        assert.equal(ctx.deferredIdleContinuationCandidate(state,snap),null);
        state.runUnresolvedStartCount=0;
        state.unresolvedSubmissions[0].runEpoch='other';
        assert.equal(ctx.deferredIdleContinuationCandidate(state,snap),null);
    });

    await test('Idle recovery baseline requires identical preceding user-turn evidence',async()=>{
        const original={busy:false,errorText:null,
            composerExists:true,composerText:'',latestTurnRole:'user',
            latestUserText:'Unanswered prior',latestUserTurnKey:'turn1',
            latestAssistantHasContent:false,userCount:2,
            href:'https://chatgpt.com/c/locked',assistantCount:0,
            assistantSignatureBefore:'',userTurnKeys:['turn1'],
            userTurnOrdinals:[1]};
        let writes=0;
        const ctx=makeContext({
            normalizeText,inspectConversation:async()=>({...original}),
            reconcileObservedChatTarget:()=>true,
            persistState:async()=>{writes++;return true;},
            clearRecovery:()=>{}
        });
        evaluate(ctx,
            between('const UNCONFIRMED_PREDECESSOR_SETTLE_MS',
                'async function waitForSafeSubmissionWindow('),
            between('async function establishSubmissionBaseline(',
                'function adoptSubmissionIdentityBaseline('));
        const state={status:'RUNNING',phase:'READY',runEpoch:'owner',
            tabId:33,targetUrl:original.href,queue:['next prompt'],
            lastAttemptOutcome:{kind:'DEFERRED_UNCONFIRMED_SEND'},
            unresolvedSubmissions:[{message:'Unanswered prior',
                kind:'UNCONFIRMED_RESPONSE_OUTCOME',runEpoch:'owner',
                recordedAt:Date.now()-120000}],
            runUnresolvedStartCount:0,sendAttempt:0};
        const evidence=ctx.deferredIdleContinuationCandidate(state,original);
        original.latestUserText='Different message';
        assert.equal(await ctx.establishSubmissionBaseline(state,{
            kind:'DEFERRED_IDLE',signature:evidence.signature
        }),false);
        assert.equal(writes,0);
        assert.equal(state.phase,'READY');
        assert.equal(state.queue[0],'next prompt');
    });


    await test('Unanswered predecessor never replays identical next queued text',async()=>{
        let clock=180000;
        class FakeDate extends Date{static now(){return clock;}}
        const ctx=makeContext({Date:FakeDate,normalizeText});
        evaluate(ctx,waitSafe);
        const state={status:'RUNNING',phase:'READY',runEpoch:'owner',
            lastAttemptOutcome:{kind:'DEFERRED_UNCONFIRMED_SEND'},
            queue:['same uncertain prompt','different next prompt'],
            unresolvedSubmissions:[{
                kind:'UNCONFIRMED_RESPONSE_OUTCOME',runEpoch:'owner',
                recordedAt:1000,message:'same uncertain prompt'
            }],runUnresolvedStartCount:0};
        const snapshot={busy:false,errorText:null,composerExists:true,
            composerText:'',latestTurnRole:'user',
            latestUserText:'same uncertain prompt',latestUserTurnKey:'owned1',
            latestAssistantHasContent:false,userCount:1};
        assert.equal(ctx.repeatedUnansweredQueuedOccurrence(state),true);
        assert.equal(ctx.deferredIdleContinuationCandidate(state,snapshot),null);
        state.lastAttemptOutcome={kind:'RESPONSE'};
        assert.equal(ctx.repeatedUnansweredQueuedOccurrence(state),false,
            'old unresolved history cannot suppress a prompt after a successful response');
    });

    await test('Repeated unresolved occurrence is archived as unsent and distinct successor continues',async()=>{
        let clock=180000;
        class FakeDate extends Date{static now(){return clock;}}
        let writes=0,sends=0;
        const ctx=makeContext({
            Date:FakeDate,isRunning:true,normalizeText,
            persistState:async()=>{writes++;return true;},
            notifyPopup:()=>{},
            resolveTargetTab:async()=>({id:33}),
            reconcileOrSubmit:async()=>{sends++;throw Error('no duplicate send');}
        });
        evaluate(ctx,waitSafe,queueRunner);
        let idleChecks=0;
        ctx.waitForSafeSubmissionWindow=async()=>
            ++idleChecks===1 ? {kind:'DEFER_REPEATED_UNANSWERED'} : null;
        const state={status:'RUNNING',phase:'READY',runEpoch:'owner',
            queue:['same uncertain prompt','different next prompt'],
            currentMessage:null,submissionClickLatchedAt:null,
            lastAttemptOutcome:{kind:'DEFERRED_UNCONFIRMED_SEND'},
            unresolvedSubmissions:[{
                kind:'UNCONFIRMED_RESPONSE_OUTCOME',runEpoch:'owner',
                recordedAt:1000,message:'same uncertain prompt',
                possibleSubmission:true
            }],runUnresolvedStartCount:0};
        await ctx.processQueue(state);
        assert.equal(sends,0);
        assert.equal(idleChecks,2);
        assert.deepEqual([...state.queue],['different next prompt']);
        assert.equal(state.unresolvedSubmissions.length,2);
        assert.equal(state.unresolvedSubmissions[1].kind,
            'REPEAT_AFTER_UNANSWERED_PREDECESSOR');
        assert.equal(state.unresolvedSubmissions[1].possibleSubmission,false);
        assert.ok(writes>=1);
        assert.equal(ctx.repeatedUnansweredQueuedOccurrence(state),false);
    });

    await test('Duplicate archive keeps original unanswered evidence discoverable for next distinct prompt',async()=>{
        let now=200000;
        class FakeDate extends Date{static now(){return now;}}
        const ctx=makeContext({Date:FakeDate,normalizeText});
        evaluate(ctx,waitSafe);
        const state={status:'RUNNING',phase:'READY',runEpoch:'owner',
            lastAttemptOutcome:{kind:'DEFERRED_UNCONFIRMED_SEND'},
            queue:['different distinct prompt'],
            runUnresolvedStartCount:0,
            unresolvedSubmissions:[{
                kind:'UNCONFIRMED_RESPONSE_OUTCOME',
                runEpoch:'owner',recordedAt:1000,
                message:'uncertain first prompt'
            },{
                kind:'REPEAT_AFTER_UNANSWERED_PREDECESSOR',
                runEpoch:'owner',recordedAt:1200,
                possibleSubmission:false,message:'uncertain first prompt'
            }]};
        const snap={busy:false,errorText:null,composerExists:true,
            composerText:'',latestTurnRole:'user',
            latestUserText:'uncertain first prompt',
            latestUserTurnKey:'key1',
            latestAssistantHasContent:false,userCount:1};
        assert.ok(ctx.deferredIdleContinuationCandidate(state,snap));
        state.unresolvedSubmissions[1].possibleSubmission=true;
        assert.equal(ctx.deferredIdleContinuationCandidate(state,snap),null,
            'a possibly sent newer occurrence must not be skipped');
    });


    await test('Immediate identical repeat archives without a sixty-second idle deadlock',async()=>{
        let now=1050;
        class FakeDate extends Date{static now(){return now;}}
        const ctx=makeContext({Date:FakeDate,normalizeText});
        evaluate(ctx,waitSafe);
        const state={status:'RUNNING',phase:'READY',runEpoch:'owner',
            lastAttemptOutcome:{kind:'DEFERRED_UNCONFIRMED_SEND'},
            queue:['uncertain previous prompt'],
            runUnresolvedStartCount:0,
            unresolvedSubmissions:[{
                kind:'UNCONFIRMED_RESPONSE_OUTCOME',
                runEpoch:'owner',recordedAt:1000,
                message:'uncertain previous prompt'
            }]};
        assert.equal(ctx.repeatedUnansweredQueuedOccurrence(state),true,
            'queued identity comparison must be conservative');
        const snap={busy:false,errorText:null,composerExists:true,
            composerText:'',latestTurnRole:'user',
            latestUserText:'uncertain previous prompt',
            latestUserTurnKey:'turn1',
            latestAssistantHasContent:false,userCount:1};
        assert.equal(ctx.deferredIdleContinuationCandidate(state,snap,true),null,
            'identical repeats cannot be archived until the predecessor settles');
        state.queue[0]='distinct new prompt';
        assert.equal(ctx.deferredIdleContinuationCandidate(state,snap),null,
            'a DIFFERENT new command still requires the full settled-idle window');
        now=63000;
        assert.ok(ctx.deferredIdleContinuationCandidate(state,snap));
        state.queue[0]='uncertain previous prompt';
        const repeated=ctx.deferredIdleContinuationCandidate(state,snap,true);
        assert.equal(repeated.repeated,true);
        assert.equal(ctx.deferredIdleContinuationCandidate(state,snap),null);
        assert.equal(ctx.deferredIdleContinuationCandidate(
            state,{...snap,latestAssistantHasContent:true},true),null,
            'a completed predecessor must not suppress a deliberate repeat');
    });


    await test('Paused legacy click latch without message identity resumes as in-flight, not READY',async()=>{
        const old={schema:5,status:'ATTENTION_REQUIRED',
            phase:'REVIEW_REQUIRED',runEpoch:'same-owner',
            startedAt:900,queue:['potentially sent','later'],
            currentMessage:null,submissionClickLatchedAt:1234,
            requiresReview:true};
        const store={automationState:old,automationUserStop:false,
            automationRunEpoch:'same-owner',isRunning:false};
        let started=0;
        const ctx=makeContext({
            isRunning:false,executionPromise:null,restoreInFlight:false,
            serializedStorageMutation:fn=>fn(),
            startHeartbeat:async()=>{},
            awaitPostRebootQuiescence:async()=>{},
            runState:()=>{started++;},
            notifyPopup:()=>{},
            chrome:{storage:{local:{
                get:async()=>store,
                set:async values=>{Object.assign(store,values);}
            }}}
        });
        evaluate(ctx,between('async function migrateLegacyQueueSchema(', 'function runState('));
        ctx.ensureExecution();
        await new Promise(resolve=>setImmediate(resolve));
        assert.equal(started,1);
        assert.equal(store.automationState.status,'RUNNING');
        assert.equal(store.automationState.phase,'SUBMITTING');
        assert.equal(store.automationState.currentMessage,null);
        assert.equal(store.automationState.submissionClickLatchedAt,1234);
        assert.deepEqual([...store.automationState.queue],
            ['potentially sent','later']);
        assert.equal(old.status,'ATTENTION_REQUIRED');
    });

    await test('Paused migration storage failure keeps precommit record unchanged',async()=>{
        const original={schema:5,status:'ATTENTION_REQUIRED',
            phase:'REVIEW_REQUIRED',runEpoch:'same-owner',
            startedAt:900,queue:['not lost'],
            submissionClickLatchedAt:44};
        const store={automationState:original,
            automationUserStop:false,automationRunEpoch:'same-owner',
            isRunning:false};
        let attempted=0,started=0;
        const ctx=makeContext({
            isRunning:false,executionPromise:null,restoreInFlight:false,
            serializedStorageMutation:fn=>fn(),
            startHeartbeat:async()=>{started++;},
            chrome:{storage:{local:{
                get:async()=>store,
                set:async()=>{
                    attempted++;
                    throw Error('injected unavailable storage');
                }
            }}},
            console:{...console,error:()=>{}}
        });
        evaluate(ctx,between('async function migrateLegacyQueueSchema(', 'function runState('));
        ctx.ensureExecution();
        await new Promise(resolve=>setImmediate(resolve));
        assert.equal(attempted,1);
        assert.equal(started,0);
        assert.equal(original.status,'ATTENTION_REQUIRED');
        assert.equal(original.phase,'REVIEW_REQUIRED');
        assert.equal(original.submissionClickLatchedAt,44);
        assert.equal(store.automationState,original);
    });

    await test('Unidentifiable previously latched Send commits unresolved and never clicks',async()=>{
        let clicks=0,commits=0,latest=null;
        const ctx=makeContext({
            isRunning:true,normalizeText,
            persistState:async candidate=>{
                commits++;
                latest={...candidate};
                return true;
            },
            notifyPopup:()=>{},
            resolveTargetTab:async()=>{
                throw Error('must not inspect tab for unidentified click');
            },
            clickOrConfirmSubmission:async()=>{clicks++;throw Error('must not Send');}
        });
        evaluate(ctx,
            between('async function deferUnconfirmedSubmission(',
                'async function commitSubmissionIntent('),
            between('async function reconcileOrSubmit(',
                'async function observeResponse('));
        const state={status:'RUNNING',phase:'SUBMITTING',runEpoch:'owner',
            queue:['possibly clicked','distinct next'],
            currentMessage:null,submissionClickLatchedAt:120,
            unresolvedSubmissions:[],runUnresolvedStartCount:0};
        await ctx.reconcileOrSubmit(state);
        assert.equal(clicks,0);
        assert.equal(commits,1);
        assert.deepEqual([...state.queue],['distinct next']);
        assert.equal(state.unresolvedSubmissions.length,1);
        assert.equal(state.unresolvedSubmissions[0].kind,
            'UNIDENTIFIABLE_LATCHED_SEND');
        assert.equal(state.unresolvedSubmissions[0].possibleSubmission,true);
        assert.equal(state.unresolvedSubmissions[0].replayAllowed,false);
        assert.equal(latest.queue[0],'distinct next');
        assert.equal(state.phase,'READY');
    });

    await test('Unidentifiable click storage failure preserves original queue and latch',async()=>{
        let clicks=0,localControl=null;
        const ctx=makeContext({
            chrome:{storage:{
                local:{get:async()=>structuredClone(localControl)},
                session:{get:async()=>({skipeonStopRecoveryFenceV1:null})}
            }},
            isRunning:true,normalizeText,
            persistState:async()=>{throw Error('storage unavailable');},
            notifyPopup:()=>{},
            clickOrConfirmSubmission:async()=>{clicks++;}
        });
        evaluate(ctx,
            between('async function deferUnconfirmedSubmission(',
                'async function commitSubmissionIntent('),
            between('async function reconcileOrSubmit(',
                'async function observeResponse('));
        const state={status:'RUNNING',phase:'SUBMITTING',runEpoch:'exact-uncertain-owner',tabId:33,targetUrl:'https://chatgpt.com/c/a',
            queue:['possibly clicked','distinct next'],currentMessage:null,
            submissionClickLatchedAt:123,unresolvedSubmissions:[]};
        localControl={automationState:structuredClone(state),
            automationRunEpoch:state.runEpoch,automationUserStop:false,
            skipeonStopPriorityIntentV1:null,isRunning:true};
        await assert.rejects(ctx.reconcileOrSubmit(state),/storage unavailable/);
        assert.equal(clicks,0);
        assert.deepEqual([...state.queue],['possibly clicked','distinct next']);
        assert.equal(state.submissionClickLatchedAt,123);
        assert.equal(state.unresolvedSubmissions.length,0);
        assert.equal(state.phase,'SUBMITTING');
    });


    await test('Missing submission message with prior attempt but no click latch is preserved unresolved',async()=>{
        let commits=0,clicks=0;
        const ctx=makeContext({
            isRunning:true,normalizeText,
            persistState:async()=>{commits++;return true;},
            notifyPopup:()=>{},
            clickOrConfirmSubmission:async()=>{clicks++;throw Error('unsafe send');}
        });
        evaluate(ctx,
            between('async function deferUnconfirmedSubmission(',
                'async function commitSubmissionIntent('),
            between('async function reconcileOrSubmit(',
                'async function observeResponse('));
        const state={status:'RUNNING',phase:'SUBMITTING',
            runEpoch:'owner',queue:['possibly sent','next'],
            currentMessage:null,sendAttempt:1,
            submissionClickLatchedAt:null,
            unresolvedSubmissions:[],runUnresolvedStartCount:0};
        await ctx.reconcileOrSubmit(state);
        assert.equal(clicks,0);
        assert.equal(commits,1);
        assert.deepEqual([...state.queue],['next']);
        assert.equal(state.unresolvedSubmissions.length,1);
        assert.equal(state.unresolvedSubmissions[0].kind,'UNIDENTIFIABLE_LATCHED_SEND');
        assert.equal(state.unresolvedSubmissions[0].possibleSubmission,true);
        assert.equal(state.unresolvedSubmissions[0].replayAllowed,false);
    });

    await test('Untouched missing-message baseline automatically reconstructs READY before Send',async()=>{
        let commits=0,inspections=0;
        const ctx=makeContext({
            isRunning:true,normalizeText,
            persistState:async candidate=>{
                commits++;
                assert.equal(candidate.phase,'READY');
                return true;
            },
            resolveTargetTab:async()=>{inspections++;throw Error('no inspection yet');}
        });
        evaluate(ctx,between('async function reconcileOrSubmit(',
            'async function observeResponse('));
        const state={status:'RUNNING',phase:'SUBMITTING',runEpoch:'owner',
            queue:['untouched prompt','later'],currentMessage:null,
            sendAttempt:0,submissionClickLatchedAt:null,
            lastAttemptOutcome:null};
        await ctx.reconcileOrSubmit(state);
        assert.equal(commits,1);
        assert.equal(inspections,0);
        assert.equal(state.phase,'READY');
        assert.deepEqual([...state.queue],['untouched prompt','later']);
    });


    await test('Pre-v3 schema recognizes a durable Send attempt without currentMessage',async()=>{
        const ctx=makeContext();
        evaluate(ctx,between('function legacyInFlightNeedsReview(',
            'function ensureExecution('));
        assert.equal(ctx.legacyInFlightNeedsReview({
            schema:2,status:'RUNNING',phase:'READY',queue:['possibly sent'],
            currentMessage:null,submissionClickLatchedAt:null,
            sendAttempt:1
        }),true);
        assert.equal(ctx.legacyInFlightNeedsReview({
            schema:2,status:'RUNNING',phase:'READY',queue:['possibly sent'],
            currentMessage:null,submissionClickLatchedAt:null,
            lastAttemptOutcome:{kind:'SUBMISSION_INTENT_PENDING'}
        }),true);
        assert.equal(ctx.legacyInFlightNeedsReview({
            schema:2,status:'RUNNING',phase:'READY',queue:['untouched'],
            currentMessage:null,submissionClickLatchedAt:null,
            sendAttempt:0
        }),false);
    });

    await test('Pre-v3 restored queued attempt is never reset to READY by schema migration',async()=>{
        const old={schema:2,status:'RUNNING',phase:'READY',
            runEpoch:'existing',startedAt:1000,tabId:33,targetUrl:'https://chatgpt.com/c/a',
            queue:['possibly sent','later'],currentMessage:null,
            sendAttempt:1,submissionClickLatchedAt:null};
        const store={automationState:old,automationUserStop:false,
            automationRunEpoch:'existing',isRunning:true};
        let observed=null;
        const ctx=makeContext({
            isRunning:false,executionPromise:null,restoreInFlight:false,
            serializedStorageMutation:fn=>fn(),
            persistState:async next=>{store.automationState=structuredClone(next);return true;},
            startHeartbeat:async()=>{},
            awaitPostRebootQuiescence:async()=>{},
            runState:state=>{observed=state;},
            chrome:{storage:{local:{
                get:async()=>store,
                set:async values=>Object.assign(store,values)
            },session:{get:async()=>({skipeonStopRecoveryFenceV1:null})}}}
        });
        // The original fixture extracts migration without its actual
        // canonical owner helper. Restore the exact source dependency:
        // no mocked ownership, removed assertion, or production rewrite.
        vm.runInContext(between('function sameCanonicalPromptArray(',
            'async function commitPreparedSubmissionIntent('),ctx);
        vm.runInContext(between('function verifiedRebootTabOwnerShape(', '\n}\n')+'\n}',ctx);
        evaluate(ctx,
            between('function legacyInFlightNeedsReview(',
                'function ensureExecution('),
            between('async function migrateLegacyQueueSchema(', 'function runState('));
        ctx.ensureExecution();
        for(let settle=0;settle<24;settle++) await new Promise(resolve=>setImmediate(resolve));
        assert.ok(observed);
        assert.equal(observed.schema,5);
        assert.equal(observed.phase,'SUBMITTING');
        assert.equal(observed.sendAttempt,1);
        assert.equal(observed.currentMessage,null);
        assert.deepEqual([...observed.queue],['possibly sent','later']);
    });


    await test('Legacy schema migration storage exception leaves in-flight Send intact',async()=>{
        const state={schema:2,status:'RUNNING',phase:'READY',
            queue:['possibly sent','later'],currentMessage:null,
            sendAttempt:1,submissionClickLatchedAt:null,
            lastAttemptOutcome:{kind:'SUBMISSION_INTENT_PENDING'}};
        const ctx=makeContext({
            persistState:async()=>{throw Error('migration disk unavailable');}
        });
        evaluate(ctx,between('function legacyInFlightNeedsReview(',
            'function ensureExecution('));
        await assert.rejects(ctx.migrateLegacyQueueSchema(state),
            /migration disk unavailable/);
        assert.equal(state.schema,2);
        assert.equal(state.phase,'READY');
        assert.equal(state.currentMessage,null);
        assert.equal(state.sendAttempt,1);
        assert.equal(state.lastAttemptOutcome.kind,'SUBMISSION_INTENT_PENDING');
        assert.deepEqual([...state.queue],['possibly sent','later']);
    });

    await test('Legacy schema migration saves candidate before publishing SEND reconciliation',async()=>{
        const state={schema:2,status:'RUNNING',phase:'READY',
            queue:['possibly sent','later'],currentMessage:null,
            submissionClickLatchedAt:900,sendAttempt:1};
        let wrote=0;
        const ctx=makeContext({
            persistState:async candidate=>{
                wrote++;
                assert.equal(state.schema,2);
                assert.equal(state.phase,'READY');
                assert.equal(state.submissionClickLatchedAt,900);
                assert.equal(candidate.schema,4);
                assert.equal(candidate.phase,'SUBMITTING');
                return true;
            }
        });
        evaluate(ctx,between('function legacyInFlightNeedsReview(',
            'function ensureExecution('));
        assert.equal(await ctx.migrateLegacyQueueSchema(state),true);
        assert.equal(wrote,1);
        assert.equal(state.schema,4);
        assert.equal(state.phase,'SUBMITTING');
        assert.equal(state.submissionClickLatchedAt,900);
        assert.deepEqual([...state.queue],['possibly sent','later']);
    });

    await test('Schema-three migration refused by stopped epoch cannot modify original',async()=>{
        const state={schema:3,status:'RUNNING',phase:'WAITING',
            runEpoch:'old',queue:['pending'],submittedUserTurnCommitted:true,
            submittedUserTurnKey:'turn-one'};
        const ctx=makeContext({
            persistState:async candidate=>{
                candidate.status='STOPPED';return false;
            }
        });
        evaluate(ctx,between('function legacyInFlightNeedsReview(',
            'function ensureExecution('));
        assert.equal(await ctx.migrateLegacyQueueSchema(state),false);
        assert.equal(state.schema,3);
        assert.equal(state.status,'RUNNING');
        assert.equal(state.phase,'WAITING');
        assert.equal(state.submittedUserTurnKey,'turn-one');
    });

    await test('Unknown phase with pending intent-only evidence preserves unresolved Send without replay',async()=>{
        let retain=0,attempts=0,writes=0;
        const ctx=makeContext({
            isRunning:true,
            retainExpiredIntentForReview:async state=>{
                retain++;
                assert.equal(state.phase,'UNKNOWN_AFTER_CRASH');
                return false;
            },
            persistState:async()=>{writes++;return true;},
            reconcileOrSubmit:async()=>{attempts++;throw Error('Must not replay uncertain Send');}
        });
        evaluate(ctx,queueRunner);
        ctx.retainExpiredIntentForReview=async state=>{
            retain++;
            assert.equal(state.phase,'UNKNOWN_AFTER_CRASH');
            return false;
        };
        const state={schema:5,status:'RUNNING',phase:'UNKNOWN_AFTER_CRASH',
            queue:['possibly sent','later'],
            currentMessage:null,submissionClickLatchedAt:null,
            sendAttempt:1,lastAttemptOutcome:{kind:'SUBMISSION_INTENT_PENDING'}};
        // Native control state is already durably committed BEFORE this
        // restored controller is allowed to inspect a possibly-clicked Send.
        // Model the actual two independent Stop stores, not a bypass.
        state.runEpoch='G16-frozen-restore-owner';
        const storedControl={
            isRunning:true,automationUserStop:false,
            automationRunEpoch:state.runEpoch,
            automationState:structuredClone(state),
            skipeonStopPriorityIntentV1:null
        };
        ctx.chrome={storage:{
            local:{get:async()=>structuredClone(storedControl)},
            session:{get:async()=>({skipeonStopRecoveryFenceV1:null})}
        }};
        // Source-exact serializer comparator, never a lax test substitute.
        vm.runInContext(between('function sameDurableSerializedOwners(', '\n}\n')+'\n}',ctx);
        assert.equal(ctx.hasUnconfirmedLatchedOccurrence(state),true);
        await ctx.processQueue(state);
        assert.equal(retain,1);
        assert.equal(attempts,0);
        assert.equal(writes,0);
        assert.equal(state.phase,'UNKNOWN_AFTER_CRASH');
        assert.deepEqual([...state.queue],['possibly sent','later']);
    });

    await test('Legacy epoch enrollment commits state and mirror in the same write',async()=>{
        const original={schema:4,status:'RUNNING',phase:'READY',
            startedAt:505,tabId:33,targetUrl:'https://chatgpt.com/c/a',queue:['pending'],runEpoch:null};
        const store={automationState:original,automationUserStop:false,
            automationRunEpoch:null,isRunning:true};
        let writes=0,launches=0;
        const ctx=makeContext({
            isRunning:false,executionPromise:null,restoreInFlight:false,
            crypto:{randomUUID:()=> 'fresh-epoch'},
            serializedStorageMutation:fn=>fn(),
            startHeartbeat:async()=>{},
            awaitPostRebootQuiescence:async()=>{},
            runState:()=>{launches++;},
            chrome:{storage:{local:{
                get:async()=>store,
                set:async values=>{
                    writes++;
                    assert.equal(values.automationState.schema,5);
                    assert.equal(values.automationState.runEpoch,'fresh-epoch');
                    assert.equal(values.automationRunEpoch,'fresh-epoch');
                    assert.equal(original.runEpoch,null,
                        'candidate must not mutate legacy readback before write');
                    Object.assign(store,values);
                }
            },session:{get:async()=>({skipeonStopRecoveryFenceV1:null})}}}
        });
        evaluate(ctx,between('function verifiedRebootTabOwnerShape(', '\n}\n')+'\n}');
        evaluate(ctx,between('async function migrateLegacyQueueSchema(',
            'function runState('));
        ctx.ensureExecution();
        for(let settle=0;settle<24;settle++) await new Promise(resolve=>setImmediate(resolve));
        assert.equal(launches,1);
        assert.equal(writes,1);
        assert.equal(store.automationRunEpoch,'fresh-epoch');
        assert.equal(store.automationState.schema,5);
        assert.equal(original.runEpoch,null);
    });

    await test('Interrupted epoch enrollment leaves owner and mirror both unmodified',async()=>{
        const original={schema:4,status:'RUNNING',phase:'READY',
            startedAt:507,queue:['pending'],runEpoch:null};
        const store={automationState:original,automationUserStop:false,
            automationRunEpoch:null,isRunning:true};
        let attempts=0,launches=0;
        const ctx=makeContext({
            isRunning:false,executionPromise:null,restoreInFlight:false,
            crypto:{randomUUID:()=> 'new-epoch'},
            serializedStorageMutation:fn=>fn(),
            startHeartbeat:async()=>{launches++;},
            console:{...console,error:()=>{}},
            chrome:{storage:{local:{
                get:async()=>store,
                set:async()=>{
                    attempts++;
                    throw Error('Chrome storage interrupted');
                }
            }}}
        });
        evaluate(ctx,between('async function migrateLegacyQueueSchema(',
            'function runState('));
        ctx.ensureExecution();
        await new Promise(resolve=>setImmediate(resolve));
        assert.equal(attempts,1);
        assert.equal(launches,0);
        assert.equal(original.schema,4);
        assert.equal(original.runEpoch,null);
        assert.equal(store.automationRunEpoch,null);
        assert.equal(store.automationState,original);
    });


    await test('Automatic legacy review retains unacknowledged click evidence until durable write',async()=>{
        const state={status:'RUNNING',phase:'REVIEW_REQUIRED',queue:['unknown send','next'],
            currentMessage:null,submissionClickLatchedAt:222,sendAttempt:1,
            recoveryReason:'old reason',lastAttemptOutcome:{kind:'SUBMISSION_INTENT_PENDING'},
            automaticRecoveryCount:1};
        const ctx=makeContext({
            persistState:async()=>{throw Error('storage rejected');},
            sleep:async()=>{},notifyPopup:()=>{}
        });
        evaluate(ctx,between('async function requireManualReview(',
            'function normalizeChatTargetUrl('));
        await assert.rejects(ctx.requireManualReview(state,'retry'),/storage rejected/);
        assert.equal(state.phase,'REVIEW_REQUIRED');
        assert.equal(state.submissionClickLatchedAt,222);
        assert.equal(state.lastAttemptOutcome.kind,'SUBMISSION_INTENT_PENDING');
        assert.equal(state.recoveryReason,'old reason');
        assert.equal(state.automaticRecoveryCount,1);
        assert.deepEqual([...state.queue],['unknown send','next']);
    });

    await test('Legacy review restores SUBMITTING for click latch or send attempt without a message',async()=>{
        for(const evidence of [{submissionClickLatchedAt:9},{sendAttempt:1},
            {lastAttemptOutcome:{kind:'SUBMISSION_INTENT_PENDING'}}]) {
            let saved=null;
            const state={status:'RUNNING',phase:'REVIEW_REQUIRED',
                queue:['not resend'],currentMessage:null,
                automaticRecoveryCount:0,runEpoch:'G16-review-owner',...evidence};
            const localControl={
                isRunning:true,automationUserStop:false,
                automationRunEpoch:state.runEpoch,
                automationState:structuredClone(state),
                skipeonStopPriorityIntentV1:null
            };
            const ctx=makeContext({
                persistState:async candidate=>{
                    assert.equal(state.phase,'REVIEW_REQUIRED');
                    saved={...candidate};
                    localControl.automationState=structuredClone(candidate);
                    return true;
                },
                chrome:{storage:{
                    local:{get:async()=>structuredClone(localControl)},
                    session:{get:async()=>({skipeonStopRecoveryFenceV1:null})}
                }},
                sleep:async()=>{},notifyPopup:()=>{}
            });
            evaluate(ctx,between('async function requireManualReview(',
                'function normalizeChatTargetUrl('));
            assert.equal(await ctx.requireManualReview(state,'auto recovery'),true);
            assert.equal(saved.phase,'SUBMITTING');
            assert.equal(state.phase,'SUBMITTING');
            assert.deepEqual([...state.queue],['not resend']);
        }
    });

    await test('Unaccepted standard recovery preserves original reason and attempt counter',async()=>{
        const state={status:'RUNNING',phase:'WAITING',
            queue:['possibly accepted'],recoveryAttempt:4,recoveryReason:'old'},
              ctx=makeContext({persistState:async()=>{throw Error('failed storage');},
                sleep:async()=>{},notifyPopup:()=>{}});
        evaluate(ctx,between('async function enterRecovery(', 'function clearRecovery('));
        await assert.rejects(ctx.enterRecovery(state,'new'),/failed storage/);
        assert.equal(state.recoveryReason,'old');
        assert.equal(state.recoveryAttempt,4);
        assert.equal(state.phase,'WAITING');
        assert.deepEqual([...state.queue],['possibly accepted']);
    });

    await test('Durable standard recovery commits counter before reporting and waiting',async()=>{
        let saved=0,notices=0,sleeps=0;
        const state={status:'RUNNING',phase:'SUBMITTING',
            queue:['prompt'],recoveryReason:null,recoveryAttempt:0};
        const ctx=makeContext({
            persistState:async candidate=>{
                assert.equal(state.recoveryAttempt,0);
                assert.equal(candidate.recoveryAttempt,1);
                saved++;return true;
            },
            notifyPopup:()=>{
                assert.equal(saved,1);notices++;
            },
            sleep:async()=>{
                assert.equal(state.recoveryAttempt,1);sleeps++;
            }
        });
        evaluate(ctx,between('async function enterRecovery(', 'function clearRecovery('));
        assert.equal(await ctx.enterRecovery(state,'transient'),true);
        assert.equal(saved,1);assert.equal(notices,1);assert.equal(sleeps,1);
        assert.equal(state.recoveryReason,'transient');
    });


    await test('Post-click receipt storage failure preserves the prior durable Send latch',async()=>{
        const state={status:'RUNNING',phase:'SUBMITTING',runEpoch:'owner',
            queue:['possibly clicked','next'],currentMessage:'possibly clicked',
            submissionClickLatchedAt:101,submissionClickSawBusy:false,
            lastAttemptOutcome:{kind:'SUBMISSION_INTENT_PENDING'}};
        const ctx=makeContext({
            persistState:async candidate=>{
                assert.equal(candidate.submissionClickLatchedAt,222);
                assert.equal(state.submissionClickLatchedAt,101);
                throw Error('click receipt storage failed');
            }
        });
        evaluate(ctx);
        await assert.rejects(ctx.commitPageClickObservation(state,{
            clicked:true,clickedAt:222,busyAfterClick:true
        }),/click receipt storage failed/);
        assert.equal(state.submissionClickLatchedAt,101);
        assert.equal(state.submissionClickSawBusy,false);
        assert.equal(state.lastAttemptOutcome.kind,'SUBMISSION_INTENT_PENDING');
        assert.deepEqual([...state.queue],['possibly clicked','next']);
    });

    await test('Positive click receipt saves detached candidate before publishing',async()=>{
        const state={status:'RUNNING',phase:'SUBMITTING',queue:['pending'],
            submissionClickLatchedAt:101,responseBusySeen:false,
            submissionClickSawBusy:false};
        let committed=null;
        const ctx=makeContext({
            persistState:async candidate=>{
                assert.equal(state.submissionClickLatchedAt,101);
                assert.equal(candidate.submissionClickLatchedAt,222);
                committed={...candidate};return true;
            }
        });
        evaluate(ctx);
        assert.equal(await ctx.commitPageClickObservation(state,{
            clicked:true,clickedAt:222,busyAfterClick:true
        }),true);
        assert.equal(committed.responseBusySeen,true);
        assert.equal(state.responseBusySeen,true);
        assert.equal(state.submissionClickLatchedAt,222);
    });

    await test('Uncertain no-click observation cannot clear pre-click intent',async()=>{
        let writes=0;
        const ctx=makeContext({persistState:async()=>{writes++;return true;}});
        evaluate(ctx);
        const state={status:'RUNNING',phase:'SUBMITTING',
            submissionClickLatchedAt:101,
            lastAttemptOutcome:{kind:'SUBMISSION_INTENT_PENDING'},
            queue:['pending']};
        assert.equal(await ctx.commitPageClickObservation(state,{
            clicked:false,uncertain:true,
            reason:'Generation restarted at final pre-click check'
        }),false);
        assert.equal(writes,0);
        assert.equal(state.submissionClickLatchedAt,101);
        assert.equal(state.lastAttemptOutcome.kind,'SUBMISSION_INTENT_PENDING');
    });

    await test('Certain no-click releases durable intent before allowing retry',async()=>{
        let saved=null;
        const ctx=makeContext({
            persistState:async candidate=>{
                assert.equal(candidate.submissionClickLatchedAt,null);
                saved={...candidate};return true;
            }
        });
        evaluate(ctx);
        const state={status:'RUNNING',phase:'SUBMITTING',
            queue:['pending'],submissionClickLatchedAt:101,
            submissionClickSawBusy:true,
            lastAttemptOutcome:{kind:'SUBMISSION_INTENT_PENDING'}};
        assert.equal(await ctx.commitPageClickObservation(state,{
            clicked:false,uncertain:false,
            reason:'No enabled send button'
        }),true);
        assert.equal(saved.lastAttemptOutcome.kind,'EXPLICIT_NO_CLICK');
        assert.equal(state.submissionClickLatchedAt,null);
        assert.equal(state.submissionClickSawBusy,false);
    });

    await test('Fenced click receipt cannot publish a stale state to active worker',async()=>{
        const ctx=makeContext({
            persistState:async candidate=>{
                candidate.status='STOPPED';return false;
            }
        });
        evaluate(ctx);
        const state={status:'RUNNING',phase:'SUBMITTING',runEpoch:'old',
            queue:['pending'],submissionClickLatchedAt:101};
        assert.equal(await ctx.commitPageClickObservation(state,{
            clicked:true,clickedAt:222
        }),false);
        assert.equal(state.status,'STOPPED');
        assert.equal(state.phase,'SUBMITTING');
        assert.equal(state.submissionClickLatchedAt,101);
    });


    await test('Fresh response timer write failure cannot mutate active WAITING state',async()=>{
        const state={status:'RUNNING',phase:'WAITING',queue:['in flight'],
            responseStartedAt:null,submissionClickLatchedAt:null};
        let writes=0;
        const ctx=makeContext({
            isRunning:true,
            persistState:async candidate=>{
                writes++;
                assert.ok(candidate.responseStartedAt>0);
                assert.equal(state.responseStartedAt,null);
                throw Error('response clock disk failure');
            }
        });
        evaluate(ctx,between('async function waitForResponse(',
            'async function completeQueueOnce('));
        await assert.rejects(ctx.waitForResponse(state),
            /response clock disk failure/);
        assert.equal(writes,1);
        assert.equal(state.responseStartedAt,null);
        assert.equal(state.phase,'WAITING');
        assert.deepEqual([...state.queue],['in flight']);
    });

    await test('New response timing baseline is committed before active-worker publication',async()=>{
        const state={status:'RUNNING',phase:'WAITING',queue:['in flight'],
            responseStartedAt:null};
        let durable=null,writes=0;
        const ctx=makeContext({
            isRunning:true,
            persistState:async candidate=>{
                writes++;
                assert.equal(state.responseStartedAt,null);
                durable=candidate.responseStartedAt;
                ctx.isRunning=false;
                return true;
            }
        });
        evaluate(ctx,between('async function waitForResponse(',
            'async function completeQueueOnce('));
        await ctx.waitForResponse(state);
        assert.equal(writes,1);
        assert.equal(state.responseStartedAt,durable);
        assert.ok(durable>0);
    });

    await test('Resumed response preserves existing durable timeout clock unchanged',async()=>{
        const ctx=makeContext({isRunning:false,
            persistState:async()=>{
                throw Error('existing timer must not be re-persisted');
            }});
        evaluate(ctx,between('async function waitForResponse(',
            'async function completeQueueOnce('));
        const state={status:'RUNNING',phase:'WAITING',
            responseStartedAt:111,queue:['in flight']};
        await ctx.waitForResponse(state);
        assert.equal(state.responseStartedAt,111);
    });


    await test('Rejected pre-send active-generation write preserves previous readiness metadata',async()=>{
        class Clock extends Date{static now(){return 3*60*60*1000;}}
        const oldOutcome={kind:'PREVIOUS'};
        const state={status:'RUNNING',phase:'READY',tabId:9,
            readyWaitStartedAt:1000,readyStableSince:500,
            readyStableSignature:'old',lastPreSubmissionOutcome:oldOutcome,
            queue:['next']};
        const ctx=makeContext({
            Date:Clock,isRunning:true,
            resolveTargetTab:async()=>({id:9}),
            inspectConversation:async()=>({
                busy:true,href:'https://chatgpt.com/c/a'
            }),
            persistState:async candidate=>{
                assert.equal(candidate.lastPreSubmissionOutcome.kind,'PRE_SUBMISSION_ACTIVE_STALL');
                assert.equal(state.lastPreSubmissionOutcome.kind,'PREVIOUS');
                assert.equal(state.readyStableSignature,'old');
                throw Error('active-generation receipt refused');
            },
            sleep:async()=>{throw Error('must not sleep after rejected write');}
        });
        evaluate(ctx,waitSafe);
        await assert.rejects(ctx.waitForSafeSubmissionWindow(state),
            /active-generation receipt refused/);
        assert.equal(state.lastPreSubmissionOutcome,oldOutcome);
        assert.equal(state.readyStableSignature,'old');
        assert.equal(state.readyStableSince,500);
        assert.deepEqual([...state.queue],['next']);
    });

    await test('Rejected new pre-send terminal signature cannot publish a phantom ready window',async()=>{
        const state={status:'RUNNING',phase:'READY',tabId:9,
            readyWaitStartedAt:1000,readyStableSince:500,
            readyStableSignature:'old',queue:['next']};
        const ctx=makeContext({
            isRunning:true,resolveTargetTab:async()=>({id:9}),
            inspectConversation:async()=>({
                busy:false,href:'https://chatgpt.com/c/a',
                conversationHasTurns:true,latestAssistantHasContent:true,
                latestAssistantSignature:'new-answer',
                latestAssistantPostResponseAction:true,errorText:null
            }),
            persistState:async candidate=>{
                assert.equal(candidate.readyStableSignature,'ASSISTANT::new-answer');
                assert.equal(state.readyStableSignature,'old');
                throw Error('terminal signature refused');
            }
        });
        evaluate(ctx,waitSafe);
        await assert.rejects(ctx.waitForSafeSubmissionWindow(state),
            /terminal signature refused/);
        assert.equal(state.readyStableSignature,'old');
        assert.equal(state.readyStableSince,500);
        assert.equal(state.lastPreSubmissionOutcome,undefined);
    });

    await test('Expired post-reboot marker cannot bypass an unready ChatGPT tab',async()=>{
        let now=250000,probes=0,removals=0;
        class Clock extends Date{static now(){return now;}}
        const state={status:'RUNNING',phase:'READY',
            runEpoch:'owner',queue:['pending'],recoveryReason:'restart probe'};
        const ctx=makeContext({
            Date:Clock,POST_REBOOT_MAX_MS:120000,
            POST_REBOOT_PROBE_MS:5000,POST_REBOOT_STABLE_MS:10000,
            resolveTargetTab:async()=>{probes++;return null;},
            persistState:async()=>true,
            chrome:{storage:{local:{
                get:async()=>({postRebootRecoveryUntil:10000,
                    postRebootRecoveryStartedAt:1}),
                remove:async()=>{removals++;}
            }}},
            sleep:async()=>{now+=5000;}
        });
        evaluate(ctx,between('async function awaitPostRebootQuiescence(',
            'async function findTargetChatTab('));
        bindRealRebootDurableReadback(ctx);
        const ready=await ctx.awaitPostRebootQuiescence(state);
        assert.equal(ready,false,'expired marker is not proof of structural readiness');
        assert.ok(probes>=2,'expired marker still attempts bounded recovery');
        assert.equal(removals,0,'never clear marker on an unready tab');
        assert.equal(state.status,'RUNNING');
        assert.deepEqual([...state.queue],['pending']);
    });

    await test('Expired post-reboot marker resumes automatically after independently stable readiness',async()=>{
        let now=250000,probes=0,removals=0,commits=0;
        class Clock extends Date{static now(){return now;}}
        const state={status:'RUNNING',phase:'READY',runEpoch:'owner',
            queue:['pending'],recoveryReason:'restart probe'};
        const ctx=makeContext({
            Date:Clock,POST_REBOOT_MAX_MS:120000,
            POST_REBOOT_PROBE_MS:5000,POST_REBOOT_STABLE_MS:10000,
            resolveTargetTab:async()=>({id:5}),
            lightweightTabReadiness:async()=>{
                probes++;
                return {href:'https://chatgpt.com/c/a',
                    readyState:'complete',hasMain:true,hasComposer:true,
                    stopVisible:false};
            },
            persistState:async()=>{commits++;return true;},
            chrome:{storage:{local:{
                get:async()=>({postRebootRecoveryUntil:10000,
                    postRebootRecoveryStartedAt:1}),
                remove:async()=>{removals++;}
            }}},
            sleep:async()=>{now+=5000;}
        });
        evaluate(ctx,between('async function awaitPostRebootQuiescence(',
            'async function findTargetChatTab('));
        bindRealRebootDurableReadback(ctx);
        assert.equal(await ctx.awaitPostRebootQuiescence(state),true);
        assert.ok(probes>=3,'readiness is stable across separate probes');
        assert.ok(commits>=2,'readiness evidence was committed');
        assert.equal(removals,1,'clear the marker only after ready receipt');
        assert.equal(state.recoveryReason,null);
        assert.deepEqual([...state.queue],['pending']);
    });

    await test('Expired post-reboot marker cannot bypass an unready ChatGPT tab',async()=>{
        let now=250000,probes=0,removals=0;
        class Clock extends Date{static now(){return now;}}
        const state={status:'RUNNING',phase:'READY',
            runEpoch:'owner',queue:['pending'],recoveryReason:'restart probe'};
        const ctx=makeContext({
            Date:Clock,POST_REBOOT_MAX_MS:120000,
            POST_REBOOT_PROBE_MS:5000,POST_REBOOT_STABLE_MS:10000,
            resolveTargetTab:async()=>{probes++;return null;},
            persistState:async()=>true,
            chrome:{storage:{local:{
                get:async()=>({postRebootRecoveryUntil:10000,
                    postRebootRecoveryStartedAt:1}),
                remove:async()=>{removals++;}
            }}},
            sleep:async()=>{now+=5000;}
        });
        evaluate(ctx,between('async function awaitPostRebootQuiescence(',
            'async function findTargetChatTab('));
        bindRealRebootDurableReadback(ctx);
        const ready=await ctx.awaitPostRebootQuiescence(state);
        assert.equal(ready,false,'expired marker is not proof of structural readiness');
        assert.ok(probes>=2,'expired marker still attempts bounded recovery');
        assert.equal(removals,0,'never clear marker on an unready tab');
        assert.equal(state.status,'RUNNING');
        assert.deepEqual([...state.queue],['pending']);
    });

    await test('Expired post-reboot marker resumes automatically after independently stable readiness',async()=>{
        let now=250000,probes=0,removals=0,commits=0;
        class Clock extends Date{static now(){return now;}}
        const state={status:'RUNNING',phase:'READY',runEpoch:'owner',
            queue:['pending'],recoveryReason:'restart probe'};
        const ctx=makeContext({
            Date:Clock,POST_REBOOT_MAX_MS:120000,
            POST_REBOOT_PROBE_MS:5000,POST_REBOOT_STABLE_MS:10000,
            resolveTargetTab:async()=>({id:5}),
            lightweightTabReadiness:async()=>{
                probes++;
                return {href:'https://chatgpt.com/c/a',
                    readyState:'complete',hasMain:true,hasComposer:true,
                    stopVisible:false};
            },
            persistState:async()=>{commits++;return true;},
            chrome:{storage:{local:{
                get:async()=>({postRebootRecoveryUntil:10000,
                    postRebootRecoveryStartedAt:1}),
                remove:async()=>{removals++;}
            }}},
            sleep:async()=>{now+=5000;}
        });
        evaluate(ctx,between('async function awaitPostRebootQuiescence(',
            'async function findTargetChatTab('));
        bindRealRebootDurableReadback(ctx);
        assert.equal(await ctx.awaitPostRebootQuiescence(state),true);
        assert.ok(probes>=3,'readiness is stable across separate probes');
        assert.ok(commits>=2,'readiness evidence was committed');
        assert.equal(removals,1,'clear the marker only after ready receipt');
        assert.equal(state.recoveryReason,null);
        assert.deepEqual([...state.queue],['pending']);
    });

    await test('Far-future reboot timestamp cannot strand the controller in an unbounded probe loop',async()=>{
        let now=1000,probes=0,removed=0;
        class Clock extends Date {static now(){return now;}}
        const ctx=makeContext({
            Date:Clock,POST_REBOOT_PROBE_MS:5000,
            POST_REBOOT_STABLE_MS:10000,POST_REBOOT_MAX_MS:120000,
            resolveTargetTab:async()=>{probes++;return null;},
            persistState:async()=>true,
            chrome:{storage:{local:{
                get:async()=>({postRebootRecoveryUntil:99999999999999,
                    postRebootRecoveryStartedAt:999999999999}),
                remove:async()=>{removed++;}
            }}},
            sleep:async()=>{now+=5000;if(probes>30)
                throw Error('unbounded reboot probe');}
        });
        evaluate(ctx,between('async function awaitPostRebootQuiescence(',
            'async function findTargetChatTab('));
        bindRealRebootDurableReadback(ctx);
        const state={status:'RUNNING',phase:'READY',queue:['pending']};
        assert.equal(await ctx.awaitPostRebootQuiescence(state),false);
        assert.ok(probes>=2 && probes<=30);
        assert.equal(removed,0);
        assert.deepEqual([...state.queue],['pending']);
    });

    await test('Malformed but present reboot marker requires actual structural readiness',async()=>{
        let now=250000,probes=0,removed=0;
        class Clock extends Date {static now(){return now;}}
        const ctx=makeContext({
            Date:Clock,POST_REBOOT_PROBE_MS:5000,
            POST_REBOOT_STABLE_MS:10000,POST_REBOOT_MAX_MS:120000,
            resolveTargetTab:async()=>{probes++;return null;},
            persistState:async()=>true,
            chrome:{storage:{local:{
                get:async()=>({postRebootRecoveryUntil:'not-a-time'}),
                remove:async()=>{removed++;}
            }}},
            sleep:async()=>{now+=5000;if(probes>30)
                throw Error('unbounded reboot probe');}
        });
        evaluate(ctx,between('async function awaitPostRebootQuiescence(',
            'async function findTargetChatTab('));
        bindRealRebootDurableReadback(ctx);
        const state={status:'RUNNING',phase:'READY',queue:['pending']};
        assert.equal(await ctx.awaitPostRebootQuiescence(state),false);
        assert.ok(probes>=2 && probes<=30);
        assert.equal(removed,0);
    });

    await test('No reboot marker bypasses only the absent reboot gate without starting probes',async()=>{
        let probes=0;
        const ctx=makeContext({
            chrome:{storage:{local:{get:async()=>({})}}},
            resolveTargetTab:async()=>{probes++;return null;}
        });
        evaluate(ctx,between('async function awaitPostRebootQuiescence(',
            'async function findTargetChatTab('));
        bindRealRebootDurableReadback(ctx);
        const state={status:'RUNNING',phase:'READY',queue:['pending']};
        assert.equal(await ctx.awaitPostRebootQuiescence(state),true);
        assert.equal(probes,0);
    });

    await test('Post-reboot marker survives a rejected queue-ready storage receipt',async()=>{
        let now=1000,removals=0;
        class Clock extends Date{static now(){return now;}}
        const state={status:'RUNNING',phase:'READY',
            queue:['pending'],recoveryReason:'Checking restart',
            recoveryAttempt:4};
        let rejected=0;
        const ctx=makeContext({
            Date:Clock,isRunning:true,
            POST_REBOOT_MAX_MS:120000,POST_REBOOT_PROBE_MS:5000,
            POST_REBOOT_STABLE_MS:10000,
            resolveTargetTab:async()=>({id:5}),
            lightweightTabReadiness:async()=>({
                href:'https://chatgpt.com/c/a',readyState:'complete',
                hasMain:true,hasComposer:true,stopVisible:false
            }),
            persistState:async candidate=>{
                if(candidate.recoveryReason===null){
                    rejected++;assert.equal(state.recoveryReason===null,false);
                    throw Error('restart-ready receipt refused');
                }
                return true;
            },
            chrome:{storage:{local:{
                get:async()=>({postRebootRecoveryUntil:50000,
                    postRebootRecoveryStartedAt:1}),
                remove:async()=>{removals++;}
            }}},
            sleep:async()=>{now+=5000;}
        });
        evaluate(ctx,between('async function awaitPostRebootQuiescence(',
            'async function findTargetChatTab('));
        bindRealRebootDurableReadback(ctx);
        await assert.rejects(ctx.awaitPostRebootQuiescence(state),
            /restart-ready receipt refused/);
        assert.equal(rejected,1);
        assert.equal(removals,0);
        assert.equal(state.recoveryReason===null,false);
        assert.equal(state.recoveryAttempt,4);
        assert.deepEqual([...state.queue],['pending']);
    });

    await test('Rejected post-reboot receipt returns false while retaining the recovery marker',async()=>{
        let now=1000,removals=0,writes=0;
        class Clock extends Date{static now(){return now;}}
        const state={status:'RUNNING',phase:'READY',queue:['pending'],
            recoveryReason:'before restart',recoveryAttempt:2};
        const ctx=makeContext({
            Date:Clock,POST_REBOOT_MAX_MS:120000,
            POST_REBOOT_PROBE_MS:5000,POST_REBOOT_STABLE_MS:10000,
            resolveTargetTab:async()=>({id:5}),
            lightweightTabReadiness:async()=>({
                href:'https://chatgpt.com/c/a',readyState:'complete',
                hasMain:true,hasComposer:true,stopVisible:false
            }),
            persistState:async()=>{
                writes++;return false;
            },
            chrome:{storage:{local:{
                get:async()=>({postRebootRecoveryUntil:50000,
                    postRebootRecoveryStartedAt:1}),
                remove:async()=>{removals++;}
            }}},
            sleep:async()=>{now+=5000;}
        });
        evaluate(ctx,between('async function awaitPostRebootQuiescence(',
            'async function findTargetChatTab('));
        bindRealRebootDurableReadback(ctx);
        assert.equal(await ctx.awaitPostRebootQuiescence(state),false);
        assert.equal(writes,1);
        assert.equal(removals,0);
        assert.equal(state.status,'RUNNING');
        assert.equal(state.recoveryReason,'before restart');
        assert.deepEqual([...state.queue],['pending']);
    });

    await test('Watchdog restore never launches RUNNING worker after rejected reboot readiness',async()=>{
        let launches=0,checks=0;
        const state={schema:5,status:'RUNNING',phase:'READY',
            runEpoch:'owner',startedAt:1000,tabId:33,targetUrl:'https://chatgpt.com/c/a',
            queue:['pending'],repeatContinuously:true,
            repeatSequence:['pending']};
        const store={automationState:state,automationUserStop:false,
            automationRunEpoch:'owner',isRunning:true};
        const ctx=makeContext({
            isRunning:false,executionPromise:null,restoreInFlight:false,
            startInFlight:false,
            AUTOMATION_STATE_KEY:'automationState',
            AUTOMATION_STOP_KEY:'automationUserStop',
            AUTOMATION_EPOCH_KEY:'automationRunEpoch',
            serializedStorageMutation:fn=>fn(),
            startHeartbeat:async()=>{},
            awaitPostRebootQuiescence:async()=>{checks++;return false;},
            runState:()=>{launches++;},
            chrome:{storage:{local:{
                get:async()=>store,
                set:async value=>Object.assign(store,value)
            },session:{get:async()=>({skipeonStopRecoveryFenceV1:null})}}}
        });
        evaluate(ctx,between('function verifiedRebootTabOwnerShape(', '\n}\n')+'\n}');
        evaluate(ctx,between('async function migrateLegacyQueueSchema(',
            'function runState('));
        ctx.ensureExecution();
        for(let settle=0;settle<24;settle++) await new Promise(resolve=>setImmediate(resolve));
        assert.equal(checks,1);
        assert.equal(launches,0);
        assert.equal(state.status,'RUNNING');
        assert.deepEqual([...state.queue],['pending']);
        assert.equal(ctx.restoreInFlight,false);
    });

    await test('Watchdog restore proceeds when reboot readiness was accepted',async()=>{
        let launches=0;
        const state={schema:5,status:'RUNNING',phase:'READY',
            runEpoch:'owner',startedAt:1000,tabId:33,targetUrl:'https://chatgpt.com/c/a',
            queue:['pending'],repeatContinuously:true,
            repeatSequence:['pending']};
        const store={automationState:state,automationUserStop:false,
            automationRunEpoch:'owner',isRunning:true};
        const ctx=makeContext({
            isRunning:false,executionPromise:null,restoreInFlight:false,
            startInFlight:false,
            AUTOMATION_STATE_KEY:'automationState',
            AUTOMATION_STOP_KEY:'automationUserStop',
            AUTOMATION_EPOCH_KEY:'automationRunEpoch',
            serializedStorageMutation:fn=>fn(),
            startHeartbeat:async()=>{},
            awaitPostRebootQuiescence:async()=>true,
            runState:()=>{launches++;},
            chrome:{storage:{local:{
                get:async()=>store,
                set:async value=>Object.assign(store,value)
            },session:{get:async()=>({skipeonStopRecoveryFenceV1:null})}}}
        });
        evaluate(ctx,between('function verifiedRebootTabOwnerShape(', '\n}\n')+'\n}');
        evaluate(ctx,between('async function migrateLegacyQueueSchema(',
            'function runState('));
        ctx.ensureExecution();
        for(let settle=0;settle<24;settle++) await new Promise(resolve=>setImmediate(resolve));
        assert.equal(launches,1);
        assert.equal(state.status,'RUNNING');
        assert.deepEqual([...state.queue],['pending']);
    });

    await test('Fresh Start never launches queue worker when reboot readiness is rejected',async()=>{
        const store={isRunning:false,automationUserStop:true,
            automationState:null};
        let launches=0,checks=0;
        const ctx=makeContext({
            executionPromise:null,isRunning:false,
            restoreInFlight:false,startInFlight:false,
            stopRequestRevision:0,
            normalizeChatTargetUrl:value=>value,
            durableStateFingerprint:()=> 'frozen',
            serializedStorageMutation:fn=>fn(),
            startHeartbeat:async()=>{},
            awaitPostRebootQuiescence:async()=>{checks++;return false;},
            runState:()=>{launches++;},
            ensureExecution:()=>{},
            AUTOMATION_STATE_KEY:'automationState',
            AUTOMATION_STOP_KEY:'automationUserStop',
            AUTOMATION_EPOCH_KEY:'automationRunEpoch',
            chrome:{tabs:{get:async()=>({
                id:44,url:'https://chatgpt.com/c/locked'
            })},storage:{local:{
                get:async()=>store,
                set:async update=>Object.assign(store,update)
            }}}
        });
        evaluate(ctx,between('async function startSequence(',
            'async function stopSequence('));
        await ctx.startSequence({tabId:44,messages:['pending','next']});
        await new Promise(resolve=>setImmediate(resolve));
        await new Promise(resolve=>setImmediate(resolve));
        assert.equal(checks,1);
        assert.equal(launches,0);
        assert.equal(store.automationState.status,'RUNNING');
        assert.deepEqual([...store.automationState.queue],['pending','next']);
    });

    await test('Post-reboot marker is cleared only after durable queue-ready receipt',async()=>{
        let now=1000;
        class Clock extends Date{static now(){return now;}}
        const order=[];
        const state={status:'RUNNING',phase:'READY',
            // Bind the legacy mocked case to a real canonical run owner.
            runEpoch:'owner',tabId:5,targetUrl:'https://chatgpt.com/c/a',
            sendAttempt:0,submissionClickLatchedAt:null,
            queue:['pending'],recoveryReason:'Checking restart',
            recoveryAttempt:4};
        const ctx=makeContext({
            Date:Clock,isRunning:true,
            POST_REBOOT_MAX_MS:120000,POST_REBOOT_PROBE_MS:5000,
            POST_REBOOT_STABLE_MS:10000,
            resolveTargetTab:async()=>({id:5}),
            lightweightTabReadiness:async()=>({
                href:'https://chatgpt.com/c/a',readyState:'complete',
                hasMain:true,hasComposer:true,stopVisible:false
            }),
            persistState:async candidate=>{
                if(candidate.recoveryReason===null)order.push('durable-ready');
                return true;
            },
            chrome:{storage:{local:{
                get:async()=>({postRebootRecoveryUntil:50000,
                    postRebootRecoveryStartedAt:1}),
                remove:async()=>{order.push('clear-marker');}
            }}},
            sleep:async()=>{now+=5000;}
        });
        evaluate(ctx,between('async function awaitPostRebootQuiescence(',
            'async function findTargetChatTab('));
        bindRealRebootDurableReadback(ctx);
        await ctx.awaitPostRebootQuiescence(state);
        assert.deepEqual(order,['durable-ready','clear-marker']);
        assert.equal(state.recoveryReason,null);
        assert.equal(state.recoveryAttempt,0);
        assert.deepEqual([...state.queue],['pending']);
    });

    await test('Pre-send timer storage failure never publishes an uncommitted clock',async()=>{
        const ctx=makeContext({
            isRunning:true,
            persistState:async candidate=>{
                assert.ok(candidate.readyWaitStartedAt>0);
                throw Error('timer write interrupted');
            }
        });
        evaluate(ctx,waitSafe);
        const state={status:'RUNNING',phase:'READY',queue:['pending'],
            readyWaitStartedAt:null,readyStableSignature:null};
        await assert.rejects(
            ctx.waitForSafeSubmissionWindow(state),/timer write interrupted/);
        assert.equal(state.readyWaitStartedAt,null);
        assert.equal(state.readyStableSignature,null);
    });

    await test('New chat readiness save failure cannot publish terminal status',async()=>{
        let writes=0;
        const ctx=makeContext({
            isRunning:true,normalizeText,clearRecovery:()=>{},
            resolveTargetTab:async()=>({id:4}),
            inspectConversation:async()=>({
                href:'https://chatgpt.com/c/a',busy:false,
                conversationHasTurns:false,errorText:null
            }),
            persistState:async()=>{
                writes++;
                throw Error('new-chat readiness write failed');
            }
        });
        evaluate(ctx,waitSafe);
        const state={status:'RUNNING',phase:'READY',tabId:4,
            targetUrl:'https://chatgpt.com/c/a',queue:['first'],
            readyWaitStartedAt:111,readyStableSignature:'PREVIOUS'};
        await assert.rejects(
            ctx.waitForSafeSubmissionWindow(state),
            /new-chat readiness write failed/);
        assert.equal(writes,1);
        assert.equal(state.readyStableSignature,'PREVIOUS');
        assert.equal(state.phase,'READY');
    });

    await test('Pre-send final terminal acknowledgment remains unchanged if write fails',async()=>{
        class FakeDate extends Date{static now(){return 200000;}}
        const signature='ERROR::Something went wrong';
        const state={status:'RUNNING',phase:'READY',tabId:4,
            targetUrl:'https://chatgpt.com/c/a',queue:['next'],
            readyWaitStartedAt:100000,readyStableSince:180000,
            readyStableSignature:signature,
            lastPreSubmissionOutcome:{kind:'PREVIOUS'}};
        let writes=0;
        const ctx=makeContext({
            Date:FakeDate,isRunning:true,normalizeText,clearRecovery:()=>{},
            resolveTargetTab:async()=>({id:4}),
            inspectConversation:async()=>({
                href:'https://chatgpt.com/c/a',busy:false,
                errorText:'Something went wrong',
                conversationHasTurns:true
            }),
            persistState:async candidate=>{
                writes++;
                assert.equal(candidate.lastPreSubmissionOutcome.kind,'ERROR');
                assert.equal(state.lastPreSubmissionOutcome.kind,'PREVIOUS');
                throw Error('terminal receipt refused');
            }
        });
        evaluate(ctx,waitSafe);
        await assert.rejects(
            ctx.waitForSafeSubmissionWindow(state),
            /terminal receipt refused/);
        assert.equal(writes,1);
        assert.equal(state.lastPreSubmissionOutcome.kind,'PREVIOUS');
        assert.equal(state.readyStableSignature,signature);
        assert.deepEqual([...state.queue],['next']);
    });

    await test('Delivery timeout red Retry card outside main is detected without replaying quoted content',async()=>{
        const dimensions={width:280,height:30};
        const card={
            innerText:'Message delivery timed out. Please try again. Retry',
            textContent:'Message delivery timed out. Please try again. Retry',
            closest:()=>null,
            parentElement:null,
            getBoundingClientRect:()=>dimensions
        };
        const retry={
            innerText:'Retry',textContent:'Retry',
            parentElement:card,
            getBoundingClientRect:()=>dimensions,
            getAttribute:()=>null
        };
        const main={querySelectorAll:()=>[]};
        const doc={
            body:main,
            querySelector:s=>s==='main'?main:null,
            querySelectorAll:s=>s==='body button, body [role="button"]'?[retry]:[]
        };
        const ctx=makeContext({
            document:doc,
            window:{getComputedStyle:()=>({
                display:'block',visibility:'visible',opacity:'1'
            })},
            chrome:{scripting:{executeScript:async({func,args})=>[
                {result:await func(...args)}
            ]}}
        });
        evaluate(ctx,between('async function inspectConversation(',
            'const UNCONFIRMED_PREDECESSOR_SETTLE_MS'),responseObserver);
        const waitingState={
            tabId:33,currentMessage:'exact submitted prompt',
            assistantCountBefore:0,submittedUserTurnCommitted:true
        };
        const expected='Message delivery timed out. Please try again.';
        assert.equal((await ctx.inspectConversation(33,'next prompt')).errorText,expected);
        assert.equal((await ctx.observeResponse(waitingState)).errorText,expected);
        // A copied platform-error phrase inside ordinary message markdown
        // must not be treated as a live failure.
        card.closest=selector=>selector.includes('.markdown')?{kind:'quoted'}:null;
        assert.equal((await ctx.inspectConversation(33,'next prompt')).errorText,null);
        assert.equal((await ctx.observeResponse(waitingState)).errorText,null);
        card.closest=()=>null;
        card.innerText='An unrelated Retry button';
        card.textContent=card.innerText;
        assert.equal((await ctx.inspectConversation(33,'next prompt')).errorText,null);
        assert.equal((await ctx.observeResponse(waitingState)).errorText,null);
        card.innerText='Message delivery timed out. Please try again. Retry';
        card.textContent=card.innerText;
        retry.getBoundingClientRect=()=>({width:0,height:0});
        assert.equal((await ctx.inspectConversation(33,'next prompt')).errorText,null);
        assert.equal((await ctx.observeResponse(waitingState)).errorText,null);
    });

    await test('Full-chat banner is detected in both observers but ignored inside user or assistant turns',async()=>{
        const dims={width:300,height:30};
        const notice={
            innerText:"You've reached the maximum length for this conversation, but you can keep talking by starting a new chat.",
            textContent:"You've reached the maximum length for this conversation, but you can keep talking by starting a new chat.",
            closest:()=>null,getBoundingClientRect:()=>dims
        };
        const main={querySelectorAll:()=>[]};
        const doc={
            body:main,
            querySelector:s=>s==='main'?main:null,
            querySelectorAll:s=>s.startsWith('main div, main p')?[notice]:[]
        };
        const ctx=makeContext({
            document:doc,
            window:{getComputedStyle:()=>({
                display:'block',visibility:'visible',opacity:'1'
            })},
            chrome:{scripting:{executeScript:async({func,args})=>[
                {result:await func(...args)}
            ]}}
        });
        evaluate(ctx,
            between('async function inspectConversation(',
                'const UNCONFIRMED_PREDECESSOR_SETTLE_MS'),
            responseObserver);
        const ready=await ctx.inspectConversation(14,'next command');
        const waiting=await ctx.observeResponse({
            tabId:14,currentMessage:'prior command',
            assistantCountBefore:0
        });
        assert.equal(ready.conversationLengthLimit,true);
        assert.equal(waiting.conversationLengthLimit,true);
        for (const role of ['user', 'assistant']) {
            notice.closest=()=>({getAttribute:()=>role});
            assert.equal((await ctx.inspectConversation(14,'next command')).conversationLengthLimit,false);
            assert.equal((await ctx.observeResponse({
                tabId:14,currentMessage:'prior command',assistantCountBefore:0
            })).conversationLengthLimit,false);
        }
        // Pasting the exact warning into the ordinary composer is NOT an
        // actual red platform warning and must never trigger rollover.
        notice.closest=selector=>
            selector.includes('contenteditable') ||
            selector.includes('composer') || selector.includes('form')
                ? {role:'composer'} : null;
        assert.equal((await ctx.inspectConversation(14,'next command')).conversationLengthLimit,false);
        assert.equal((await ctx.observeResponse({
            tabId:14,currentMessage:'prior command',assistantCountBefore:0
        })).conversationLengthLimit,false);
    });

    await test('Stale saved rollover with no visible full-chat warning opens no tab and resumes old chat',async()=>{
        let created=0;
        const tabs=new Map([[41,{id:41,url:'https://chatgpt.com/c/old'}]]);
        const ctx=makeContext({
            inspectConversation:async()=>({
                conversationLengthLimit:false,busy:false,
                href:'https://chatgpt.com/c/old'
            }),
            persistState:async()=>true,sleep:async()=>{},notifyPopup:()=>{},
            chrome:{tabs:{
                get:async id=>tabs.get(id)||null,
                create:async()=>{created++;
                    const tab={id:99,url:'https://chatgpt.com/'};
                    tabs.set(99,tab);return tab;}
            }}
        });
        evaluate(ctx,waitSafe);
        const state={status:'RUNNING',phase:'READY',runEpoch:'stale',
            tabId:41,targetUrl:'https://chatgpt.com/c/old',
            queue:['next command'],currentMessage:null,
            conversationRollover:{runEpoch:'stale',sourceTabId:41,
                sourceUrl:'https://chatgpt.com/c/old',newTabId:null,requestedAt:100}
        };
        assert.equal(await ctx.completeConversationLengthRollover(state),true);
        assert.equal(created,0);
        assert.equal(state.conversationRollover,null);
        assert.equal(state.tabId,41);
        assert.deepEqual([...state.queue],['next command']);
    });

    await test('Confirmed full-chat READY rollover opens an inactive new tab without closing old chat',async()=>{
        const opened=[],closed=[],writes=[];
        const tabs=new Map([[41,{id:41,url:'https://chatgpt.com/c/old'}]]);
        const ctx=makeContext({
            isRunning:true,
            inspectConversation:async()=>({
                conversationLengthLimit:true,busy:false,
                href:'https://chatgpt.com/c/old'
            }),
            resolveTargetTab:async()=>tabs.get(41),
            persistState:async next=>{
                writes.push({tabId:next.tabId,
                    staged:Boolean(next.conversationRollover)});
                return true;
            },
            sleep:async()=>{},
            notifyPopup:()=>{},
            chrome:{tabs:{
                get:async id=>tabs.get(id)||null,
                create:async opts=>{
                    opened.push(opts);
                    const tab={id:99,url:'https://chatgpt.com/'};
                    tabs.set(99,tab);
                    return tab;
                },
                remove:async id=>closed.push(id)
            }}
        });
        evaluate(ctx,waitSafe);
        const state={
            status:'RUNNING',phase:'READY',tabId:41,
            targetUrl:'https://chatgpt.com/c/old',
            runEpoch:'epoch-41',queue:['next queued command'],
            currentMessage:null
        };
        const window=await ctx.waitForSafeSubmissionWindow(state);
        assert.equal(window.kind,'CONVERSATION_LENGTH_LIMIT');
        assert.equal(opened.length,0,'must not create before durable intent');
        assert.equal(await ctx.stageConversationLengthRollover(state),true);
        assert.equal(writes.at(-1).staged,true);
        assert.equal(opened.length,0);
        assert.equal(await ctx.completeConversationLengthRollover(state),true);
        assert.equal(opened.length,1);
        assert.equal(opened[0].active,true);
        assert.equal(opened[0].openerTabId,41);
        assert.deepEqual(closed,[]);
        assert.equal(tabs.has(41),true);
        assert.equal(state.tabId,99);
        assert.equal(state.targetUrl,'https://chatgpt.com/');
        assert.deepEqual([...state.queue],['next queued command']);
        assert.equal(state.conversationRollover,null);
        assert.equal(state.lastConversationRollover.sourceTabId,41);
        assert.equal(writes.at(-1).tabId,99);
    });

    await test('Confirmed full-chat rollover survives independently verified disappearance of original tab',async()=>{
        const old='https://chatgpt.com/c/full';
        let created=0,scans=0,checks=0;
        const tabs=new Map();
        const ctx=makeContext({
            isRunning:true,
            inspectConversation:async()=>{scans++;throw Error('old tab is closed');},
            persistState:async()=>true,sleep:async()=>{},notifyPopup:()=>{},
            chrome:{tabs:{
                get:async id=>{if(id===21)checks++;return tabs.get(id)||null;},
                query:async()=>[...tabs.values()],
                create:async options=>{
                    assert.equal(options.active,true);created++;
                    const t={id:88,url:'https://chatgpt.com/'};
                    tabs.set(88,t);return t;
                }
            }}
        });
        evaluate(ctx,waitSafe);
        const state={status:'RUNNING',phase:'READY',runEpoch:'owner',
            tabId:21,targetUrl:old,queue:['next untouched'],sendAttempt:0,
            currentMessage:null,submissionClickLatchedAt:null,
            conversationRollover:{runEpoch:'owner',sourceTabId:21,
                sourceUrl:old,requestedAt:123,newTabId:null}};
        assert.equal(await ctx.completeConversationLengthRollover(state),true);
        assert.ok(checks>=2);
        assert.equal(scans,0);
        assert.equal(created,1);
        assert.equal(state.tabId,88);
        assert.equal(state.queue[0],'next untouched');
        assert.equal(state.conversationRollover,null);
    });

    await test('Closed full-chat recovery rejects uncertain disappearance and any Send attempt evidence',async()=>{
        const old='https://chatgpt.com/c/full';
        let created=0;
        let mode='inventory-missing';
        const ctx=makeContext({
            isRunning:true,
            persistState:async()=>true,sleep:async()=>{},
            chrome:{tabs:{
                get:async()=>null,
                query:async()=>{
                    if(mode==='inventory-missing') return [{id:21,url:old}];
                    return [];
                },
                create:async()=>{created++;throw Error('not authorized');}
            }}
        });
        evaluate(ctx,waitSafe);
        const make=()=>({status:'RUNNING',phase:'READY',runEpoch:'owner',
            tabId:21,targetUrl:old,queue:['untouched'],sendAttempt:0,
            currentMessage:null,conversationRollover:{
                runEpoch:'owner',sourceTabId:21,sourceUrl:old,
                requestedAt:123,newTabId:null
            }});
        assert.equal(await ctx.completeConversationLengthRollover(make()),false);
        mode='absent';
        const withAttempt=make();
        withAttempt.sendAttempt=1;
        assert.equal(await ctx.completeConversationLengthRollover(withAttempt),false);
        const noReceipt=make();
        noReceipt.conversationRollover.requestedAt=null;
        assert.equal(await ctx.completeConversationLengthRollover(noReceipt),false);
        const badReason=make();
        badReason.conversationRollover.reason='UNVERIFIED_GENERIC';
        assert.equal(await ctx.completeConversationLengthRollover(badReason),false);
        assert.equal(created,0);
    });

    await test('Persisted pending rollover reuses exactly the new tab after worker restart',async()=>{
        let creations=0;
        const ctx=makeContext({
            chrome:{tabs:{
                get:async id=>id===77?{id,url:'https://chatgpt.com/'}:
                    {id:6,url:'https://chatgpt.com/c/old'},
                create:async()=>{creations++;throw Error('duplicate tab')}
            }},
            persistState:async()=>true,
            notifyPopup:()=>{}
        });
        evaluate(ctx,waitSafe);
        const state={
            status:'RUNNING',phase:'READY',runEpoch:'epoch',
            tabId:6,targetUrl:'https://chatgpt.com/c/old',
            queue:['command'],currentMessage:null,
            conversationRollover:{
                runEpoch:'epoch',sourceTabId:6,
                sourceUrl:'https://chatgpt.com/c/old',newTabId:77
            }
        };
        assert.equal(await ctx.completeConversationLengthRollover(state),true);
        assert.equal(creations,0);
        assert.equal(state.tabId,77);
    });

    await test('Persisted new-chat tab redirected to a non-chat page is released for automatic rollover recovery',async()=>{
        let writes=0,creates=0;
        const ctx=makeContext({
            isRunning:true,persistState:async()=>{writes++;return true;},
            sleep:async()=>{},notifyPopup:()=>{},
            chrome:{tabs:{
                get:async id=>id===77
                    ? {id:77,url:'https://chatgpt.com/settings'}
                    : {id:6,url:'https://chatgpt.com/c/old'},
                create:async()=>{creates++;throw Error('do not create another until requalified');}
            }}
        });
        evaluate(ctx,waitSafe);
        const state={
            status:'RUNNING',phase:'READY',runEpoch:'epoch',
            tabId:6,targetUrl:'https://chatgpt.com/c/old',
            queue:['next prompt'],currentMessage:null,
            conversationRollover:{
                runEpoch:'epoch',sourceTabId:6,
                sourceUrl:'https://chatgpt.com/c/old',
                newTabId:77,requestedAt:100
            }
        };
        assert.equal(await ctx.completeConversationLengthRollover(state),false);
        assert.equal(state.tabId,6);
        assert.equal(state.conversationRollover.newTabId,null,
            'invalid created target must not trap rollover on the same tab');
        assert.equal(writes,1);
        assert.equal(creates,0);
        assert.deepEqual([...state.queue],['next prompt']);
    });

    await test('Pending navigation away from a staged new-chat tab never authorizes the next Send',async()=>{
        let writes=0;
        const ctx=makeContext({
            isRunning:true,persistState:async()=>{writes++;return true;},
            sleep:async()=>{},notifyPopup:()=>{},
            chrome:{tabs:{
                get:async id=>id===77
                    ? {id:77,url:'https://chatgpt.com/',
                        pendingUrl:'https://chatgpt.com/settings'}
                    : {id:6,url:'https://chatgpt.com/c/old'}
            }}
        });
        evaluate(ctx,waitSafe);
        const state={status:'RUNNING',phase:'READY',runEpoch:'epoch',
            tabId:6,targetUrl:'https://chatgpt.com/c/old',
            queue:['next prompt'],currentMessage:null,
            conversationRollover:{runEpoch:'epoch',sourceTabId:6,
                sourceUrl:'https://chatgpt.com/c/old',
                newTabId:77,requestedAt:100}};
        assert.equal(await ctx.completeConversationLengthRollover(state),false);
        assert.equal(state.tabId,6);
        assert.equal(state.conversationRollover.newTabId,null);
        assert.equal(writes,1);
        assert.deepEqual([...state.queue],['next prompt']);
    });

    await test('Rejected storage write cannot clear a wrong-route rollover tab binding in live memory',async()=>{
        let writes=0;
        const ctx=makeContext({
            isRunning:true,persistState:async candidate=>{
                writes++;
                assert.equal(candidate.conversationRollover.newTabId,null);
                throw Error('canonical storage unavailable');
            },
            sleep:async()=>{},notifyPopup:()=>{},
            enterRecovery:async()=>{},
            chrome:{tabs:{get:async id=>id===77
                ? {id:77,url:'https://chatgpt.com/library'}
                : {id:6,url:'https://chatgpt.com/c/old'}}}
        });
        evaluate(ctx,waitSafe);
        const state={status:'RUNNING',phase:'READY',runEpoch:'epoch',
            tabId:6,targetUrl:'https://chatgpt.com/c/old',
            queue:['next'],currentMessage:null,
            conversationRollover:{runEpoch:'epoch',sourceTabId:6,
                sourceUrl:'https://chatgpt.com/c/old',newTabId:77}};
        assert.equal(await ctx.completeConversationLengthRollover(state),false);
        assert.equal(writes,1);
        assert.equal(state.tabId,6);
        assert.equal(state.conversationRollover.newTabId,77);
        assert.deepEqual([...state.queue],['next']);
    });

    await test('Initial about:blank new-chat tab preserves its binding until the target URL actually loads',async()=>{
        let writes=0;
        const ctx=makeContext({
            isRunning:true,persistState:async()=>{writes++;return true;},
            sleep:async()=>{},notifyPopup:()=>{},
            chrome:{tabs:{get:async id=>id===77
                ? {id:77,url:'about:blank',
                    pendingUrl:'https://chatgpt.com/'}
                : {id:6,url:'https://chatgpt.com/c/old'}}}
        });
        evaluate(ctx,waitSafe);
        const state={status:'RUNNING',phase:'READY',runEpoch:'epoch',
            tabId:6,targetUrl:'https://chatgpt.com/c/old',
            queue:['next'],currentMessage:null,
            conversationRollover:{runEpoch:'epoch',sourceTabId:6,
                sourceUrl:'https://chatgpt.com/c/old',newTabId:77}};
        assert.equal(await ctx.completeConversationLengthRollover(state),false);
        assert.equal(writes,0);
        assert.equal(state.conversationRollover.newTabId,77);
        assert.equal(state.tabId,6);
    });

    await test('Pending new-chat tab with no resolved URL retains its durable binding while it loads',async()=>{
        let writes=0;
        const ctx=makeContext({
            isRunning:true,persistState:async()=>{writes++;return true;},
            sleep:async()=>{},notifyPopup:()=>{},
            chrome:{tabs:{
                get:async id=>id===77?{id:77,url:null,pendingUrl:null}:
                    {id:6,url:'https://chatgpt.com/c/old'}
            }}
        });
        evaluate(ctx,waitSafe);
        const state={status:'RUNNING',phase:'READY',runEpoch:'epoch',
            tabId:6,targetUrl:'https://chatgpt.com/c/old',
            queue:['next prompt'],currentMessage:null,
            conversationRollover:{
                runEpoch:'epoch',sourceTabId:6,
                sourceUrl:'https://chatgpt.com/c/old',
                newTabId:77,requestedAt:100
            }};
        assert.equal(await ctx.completeConversationLengthRollover(state),false);
        assert.equal(state.conversationRollover.newTabId,77,
            'loading tab is not proof of wrong-route navigation');
        assert.equal(writes,0);
        assert.equal(state.tabId,6);
    });

    await test('Rollover storage refusal leaves original queued binding unchanged',async()=>{
        let creations=0;
        const ctx=makeContext({
            persistState:async()=>false,
            chrome:{tabs:{create:async()=>{creations++;}}}
        });
        evaluate(ctx,waitSafe);
        const state={
            status:'RUNNING',phase:'READY',runEpoch:'epoch',
            tabId:4,targetUrl:'https://chatgpt.com/c/old',
            currentMessage:null,queue:['still pending']
        };
        assert.equal(await ctx.stageConversationLengthRollover(state),false);
        assert.equal(creations,0);
        assert.equal(state.tabId,4);
        assert.equal(state.conversationRollover,undefined);
        assert.deepEqual([...state.queue],['still pending']);
    });

    await test('WAITING confirmation stores full-chat receipt without replaying submitted command',async()=>{
        let reads=0;
        const ctx=makeContext({
            isRunning:true,
            resolveTargetTab:async()=>({id:5}),
            observeResponse:async()=>{
                reads++;
                return {href:'https://chatgpt.com/c/old',
                    busy:false,foreignUserTurn:false,
                    conversationLengthLimit:true,
                    ownedTurnExists:false,ownedTurnIsLatest:false};
            },
            persistState:async()=>true,
            clearRecovery:()=>{},
            notifyPopup:()=>{},
            sleep:async()=>{}
        });
        evaluate(ctx,waitResponse);
        const state={
            status:'RUNNING',phase:'WAITING',tabId:5,
            targetUrl:'https://chatgpt.com/c/old',
            currentMessage:'previous sent command',
            submittedUserTurnCommitted:true,
            runEpoch:'epoch',queue:['previous sent command','next command']
        };
        await ctx.waitForResponse(state);
        assert.ok(reads>=2);
        assert.equal(state.lastAttemptOutcome.kind,'CONVERSATION_LENGTH_LIMIT');
        assert.equal(state.phase,'WAITING');
        assert.equal(state.submittedUserTurnCommitted,true);
        assert.deepEqual([...state.queue],['previous sent command','next command']);
        // The controller may only consume it through a durable unresolved
        // ledger entry and a paired new-chat intent.
        evaluate(ctx,queueRunner);
        ctx.completeConversationLengthRollover=async s=>{
            s.status='STOPPED';return false;
        };
        await ctx.processQueue(state);
        assert.equal(state.unresolvedSubmissions.length,1);
        assert.equal(state.unresolvedSubmissions[0].kind,'CONVERSATION_LENGTH_LIMIT');
        assert.equal(state.unresolvedSubmissions[0].possibleSubmission,true);
        assert.equal(state.conversationRollover.sourceTabId,5);
        assert.deepEqual([...state.queue],['next command']);
    });

    await test('SUBMITTING with a confirmed full-chat notice preserves a never-clicked head item',async()=>{
        const ctx=makeContext({
            isRunning:true,normalizeText,
            resolveTargetTab:async()=>({id:11}),
            inspectConversation:async()=>({
                href:'https://chatgpt.com/c/old',
                conversationLengthLimit:true,busy:false,
                userTurnKeys:[],userTurnOrdinals:[],userTexts:[],userCount:0
            }),
            persistState:async()=>true,
            notifyPopup:()=>{},
            sleep:async()=>{}
        });
        evaluate(ctx,between('async function reconcileOrSubmit(',
            'async function observeResponse('));
        const state={
            status:'RUNNING',phase:'SUBMITTING',runEpoch:'e1',
            tabId:11,targetUrl:'https://chatgpt.com/c/old',
            queue:['unsent','next'],currentMessage:'unsent',
            userTurnKeysBefore:[],sendAttempt:1,
            submissionClickLatchedAt:null
        };
        await ctx.reconcileOrSubmit(state);
        assert.equal(state.phase,'READY');
        assert.equal(state.currentMessage,null);
        assert.deepEqual([...state.queue],['unsent','next']);
        assert.equal(state.conversationRollover.sourceTabId,11);
        assert.equal(state.unresolvedSubmissions,undefined);
    });

    await test('SUBMITTING with a latched possible Send defers only ambiguous occurrence before rollover',async()=>{
        const ctx=makeContext({
            isRunning:true,normalizeText,
            resolveTargetTab:async()=>({id:11}),
            inspectConversation:async()=>({
                href:'https://chatgpt.com/c/old',
                conversationLengthLimit:true,busy:false,
                userTurnKeys:[],userTurnOrdinals:[],userTexts:[],userCount:0
            }),
            persistState:async()=>true,
            notifyPopup:()=>{},
            sleep:async()=>{}
        });
        evaluate(ctx,between('async function reconcileOrSubmit(',
            'async function observeResponse('));
        const state={
            status:'RUNNING',phase:'SUBMITTING',runEpoch:'e1',
            tabId:11,targetUrl:'https://chatgpt.com/c/old',
            queue:['maybe sent','next'],currentMessage:'maybe sent',
            userTurnKeysBefore:[],sendAttempt:1,
            submissionClickLatchedAt:1234,
            unresolvedSubmissions:[]
        };
        await ctx.reconcileOrSubmit(state);
        assert.equal(state.phase,'READY');
        assert.deepEqual([...state.queue],['next']);
        assert.equal(state.unresolvedSubmissions.length,1);
        assert.equal(state.unresolvedSubmissions[0].kind,
            'CONVERSATION_LENGTH_LIMIT_UNCERTAIN_CLICK');
        assert.equal(state.unresolvedSubmissions[0].possibleSubmission,true);
        assert.equal(state.conversationRollover.sourceTabId,11);
    });

    await test('Continuous cycle atomically restarts original ordered commands at final advancement',async()=>{
        const writes=[],events=[];
        const ctx=makeContext({
            crypto:{randomUUID:()=> 'test-run-epoch',
                subtle:require('node:crypto').webcrypto.subtle},
            TextEncoder:require('node:util').TextEncoder,
            clearRecovery:s=>{s.recoveryReason=null;},
            notifyPopup:(kind,data)=>events.push({kind,data}),
            persistState:async next=>{
                writes.push({
                    queue:[...next.queue],
                    cycles:next.cyclesCompleted,
                    phase:next.phase
                });
                return true;
            }
        });
        evaluate(ctx);
        const startedAt=Date.now()-2000;
        const target='https://chatgpt.com/c/a';
        const state={
            status:'RUNNING',phase:'WAITING',runEpoch:'loop-epoch',
            tabId:33,targetUrl:target,
            queue:['second'],currentMessage:'second',
            sourceSequence:['first','second'],
            repeatContinuously:true,cycleCoverageComplete:true,
            repeatSequence:['first','second'],
            cyclesCompleted:6,currentCycleVerifiedResponses:1,
            submittedUserTurnCommitted:true,
            submittedUserTurnKey:'second-physical-turn',
            sendAttempt:2,responseStartedAt:startedAt,
            userTurnKeysBefore:['first-physical-turn'],
            lastAttemptOutcome:{kind:'RESPONSE',runEpoch:'loop-epoch',
                sourceTabId:33,targetUrl:target,responseStartedAt:startedAt,
                observedAt:Date.now()-1000,sendAttempt:2,
                submittedUserTurnKey:'second-physical-turn'}
        };
        const exactSourceBefore=structuredClone(state);
        assert.equal(await ctx.commitNextQueuedOccurrence(state),true);
        assert.deepEqual([...state.queue],['first','second']);
        assert.equal(state.cyclesCompleted,7);
        assert.equal(state.phase,'READY');
        assert.equal(state.currentMessage,null);
        assert.equal(state.submittedUserTurnCommitted,false);
        assert.equal(writes.length,1);
        assert.deepEqual(writes[0].queue,['first','second']);
        assert.equal(writes[0].cycles,7);
        assert.equal(events.length,1);
        assert.match(events[0].data.message,/cycle 7/);
        // Repeat-cycle credit and queue replenishment require the EXACT
        // physically committed terminal owner. Neither a mismatched outcome
        // nor a forged physical user key can replenish the queue.
        const forgedOwners=[
            ['foreign epoch',v=>{v.lastAttemptOutcome.runEpoch='foreign';}],
            ['wrong tab',v=>{v.lastAttemptOutcome.sourceTabId=999;}],
            ['wrong conversation',v=>{v.lastAttemptOutcome.targetUrl='https://chatgpt.com/c/foreign';}],
            ['wrong response clock',v=>{v.lastAttemptOutcome.responseStartedAt+=1;}],
            ['wrong Send attempt',v=>{v.lastAttemptOutcome.sendAttempt+=1;}],
            ['forged physical user turn',v=>{v.lastAttemptOutcome.submittedUserTurnKey='foreign-turn';}],
            ['fallback physical turn',v=>{v.submittedUserTurnKey='fallback-turn-1';
                v.lastAttemptOutcome.submittedUserTurnKey='fallback-turn-1';}],
            ['uncommitted physical Send',v=>{v.submittedUserTurnCommitted=false;
                delete v.submittedUserTurnKey;}],
            ['untouched READY',v=>{v.phase='READY';}],
            ['modified pending head',v=>{v.queue[0]='other';}]
        ];
        for (const [label,mutate] of forgedOwners) {
            const unsafe=structuredClone(exactSourceBefore);
            mutate(unsafe);
            const frozen=JSON.stringify(unsafe);
            const writeCount=writes.length;
            const notificationCount=events.length;
            assert.equal(await ctx.commitNextQueuedOccurrence(unsafe),false,
                'refuse '+label);
            assert.equal(JSON.stringify(unsafe),frozen,
                'preserve queue and owner '+label);
            assert.equal(writes.length,writeCount,'no storage write '+label);
            assert.equal(events.length,notificationCount,'no false cycle notice '+label);
        }

    });

    await test('Continuous cycle rejected write cannot consume final pending command',async()=>{
        let writeAttempts=0;
        const ctx=makeContext({
            crypto:{randomUUID:()=> 'test-run-epoch',
                subtle:require('node:crypto').webcrypto.subtle},
            TextEncoder:require('node:util').TextEncoder,
            clearRecovery:()=>{},notifyPopup:()=>{},
            persistState:async next=>{
                writeAttempts++;
                assert.deepEqual([...next.queue],['first','last']);
                assert.equal(next.cyclesCompleted,3);
                assert.equal(next.phase,'READY');
                throw Error('cycle write declined');
            }
        });
        evaluate(ctx);
        const startedAt=Date.now()-2000;
        const target='https://chatgpt.com/c/a';
        const state={
            status:'RUNNING',phase:'WAITING',runEpoch:'epoch',
            tabId:33,targetUrl:target,
            queue:['last'],currentMessage:'last',
            sourceSequence:['first','last'],
            repeatContinuously:true,cycleCoverageComplete:true,
            repeatSequence:['first','last'],
            cyclesCompleted:2,currentCycleVerifiedResponses:1,
            submittedUserTurnCommitted:true,
            submittedUserTurnKey:'last-physical-turn',
            sendAttempt:2,responseStartedAt:startedAt,
            userTurnKeysBefore:['first-physical-turn'],
            lastAttemptOutcome:{kind:'RESPONSE',runEpoch:'epoch',
                sourceTabId:33,targetUrl:target,responseStartedAt:startedAt,
                observedAt:Date.now()-1000,sendAttempt:2,
                submittedUserTurnKey:'last-physical-turn'}
        };
        await assert.rejects(ctx.commitNextQueuedOccurrence(state),
            /cycle write declined/);
        assert.deepEqual([...state.queue],['last']);
        assert.equal(state.currentMessage,'last');
        assert.equal(state.cyclesCompleted,2);
        assert.equal(writeAttempts,1);
        assert.equal(state.phase,'WAITING');
        assert.equal(state.submittedUserTurnCommitted,true);
    });

    await test('Full-chat rollover on final command carries full next cycle into a new tab',async()=>{
        const ctx=makeContext({
            clearRecovery:()=>{},notifyPopup:()=>{},
            persistState:async()=>true
        });
        evaluate(ctx);
        const state={
            status:'RUNNING',phase:'WAITING',runEpoch:'epoch',
            tabId:18,targetUrl:'https://chatgpt.com/c/full',
            queue:['last'],currentMessage:'last',
            repeatContinuously:true,
            repeatSequence:['first','last'],
            cyclesCompleted:0,unresolvedSubmissions:[]
        };
        assert.equal(await ctx.commitNextQueuedOccurrence(state,{
            kind:'CONVERSATION_LENGTH_LIMIT',
            reason:'Full old conversation',
            possibleSubmission:true,
            rollover:true
        }),true);
        assert.deepEqual([...state.queue],['first','last']);
        assert.equal(state.cyclesCompleted,1);
        assert.equal(state.conversationRollover.sourceTabId,18);
        assert.equal(state.unresolvedSubmissions.length,1);
        assert.equal(state.unresolvedSubmissions[0].message,'last');
        assert.equal(state.unresolvedSubmissions[0].replayAllowed,false);
        assert.equal(state.phase,'READY');
    });

    await test('Crash at legacy empty RUNNING boundary replenishes exactly once',async()=>{
        const state={
            status:'RUNNING',phase:'READY',runEpoch:'epoch-resume',
            startedAt:123,queue:[],
            repeatContinuously:true,repeatSequence:['a','b'],
            cyclesCompleted:4,unresolvedSubmissions:[],
            runUnresolvedStartCount:0
        };
        const data={
            automationState:JSON.parse(JSON.stringify(state)),
            automationUserStop:false,
            automationRunEpoch:'epoch-resume',
            successCount:17
        };
        let writes=0;
        const ctx=makeContext({
            serializedStorageMutation:fn=>fn(),
            notifyPopup:()=>{},
            stopHeartbeat:async()=>{throw Error('must remain running')},
            chrome:{storage:{local:{
                get:async()=>({...data}),
                set:async next=>{writes++;Object.assign(data,next)}
            }}}
        });
        vm.runInContext(between('function prepareNextQueuedOccurrence(',
            'async function deferUnconfirmedSubmission('),ctx);
        vm.runInContext(between('async function completeQueueOnce(',
            'async function processQueue('),ctx);
        const resumed=await ctx.completeQueueOnce(state);
        assert.equal(resumed.restarted,true);
        assert.equal(resumed.cycle,5);
        assert.equal(state.status,'RUNNING');
        assert.deepEqual([...state.queue],['a','b']);
        assert.equal(data.isRunning,true);
        assert.equal(data.successCount,17);
        assert.equal(writes,1);
        const replay=await ctx.completeQueueOnce(state);
        assert.equal(replay,null);
        assert.equal(writes,1);
    });

    await test('Legacy empty WAITING boundary resets stale Send evidence before next cycle',async()=>{
        const state={
            status:'RUNNING',phase:'WAITING',runEpoch:'epoch-empty-wait',
            startedAt:123,queue:[],repeatContinuously:true,
            repeatSequence:['first','last'],cyclesCompleted:7,
            currentMessage:'last',sendAttempt:1,
            submittedUserTurnKey:'previous-user-turn',
            submittedUserTurnCommitted:true,
            submissionClickLatchedAt:12345,responseStartedAt:12346,
            lastAttemptOutcome:{kind:'RESPONSE',signature:'old'},
            readyBusyStableSince:123,readyBusyFingerprint:'old-busy'
        };
        const data={
            automationState:{...state},automationUserStop:false,
            automationRunEpoch:'epoch-empty-wait',successCount:12
        };
        let writes=0;
        const ctx=makeContext({
            serializedStorageMutation:fn=>fn(),notifyPopup:()=>{},
            chrome:{storage:{local:{
                get:async()=>({...data}),
                set:async next=>{writes++;Object.assign(data,next);}
            }}}
        });
        vm.runInContext(between('function prepareNextQueuedOccurrence(',
            'async function deferUnconfirmedSubmission('),ctx);
        vm.runInContext(between('async function completeQueueOnce(',
            'async function processQueue('),ctx);
        // An accepted but unsettled occurrence cannot be silently discarded.
        const untouched=JSON.stringify(state);
        assert.equal(await ctx.completeQueueOnce(state),null);
        assert.equal(JSON.stringify(state),untouched);
        assert.equal(writes,0);
        // After independent settlement, the same legacy empty-cycle
        // recovery may replenish once and must clear stale Send metadata.
        Object.assign(state,{
            submittedUserTurnCommitted:false,
            submittedUserTurnKey:null,submissionClickLatchedAt:null
        });
        data.automationState={...state};
        const result=await ctx.completeQueueOnce(state);
        assert.equal(result.restarted,true);
        assert.deepEqual([...state.queue],['first','last']);
        assert.equal(state.cyclesCompleted,8);
        assert.equal(state.phase,'READY');
        assert.equal(state.currentMessage,null);
        assert.equal(state.sendAttempt,0);
        assert.equal(state.submittedUserTurnKey,null);
        assert.equal(state.submittedUserTurnCommitted,false);
        assert.equal(state.submissionClickLatchedAt,null);
        assert.equal(state.responseStartedAt,null);
        assert.equal(state.lastAttemptOutcome,null);
        assert.equal(state.readyBusyStableSince,null);
        assert.equal(state.readyBusyFingerprint,null);
        assert.equal(state.runEpoch,'epoch-empty-wait');
        assert.equal(data.isRunning,true);
        assert.equal(data.successCount,12);
        assert.equal(writes,1);
    });

    await test('Rejected crash-boundary cycle commit leaves old owner and evidence intact',async()=>{
        const state={status:'RUNNING',phase:'WAITING',runEpoch:'old-run',
            queue:[],repeatContinuously:true,repeatSequence:['one'],
            cyclesCompleted:3,currentMessage:'previous',sendAttempt:1,
            submittedUserTurnCommitted:true,lastAttemptOutcome:{kind:'RESPONSE'}};
        const baseline=JSON.stringify(state);
        let writes=0;
        const store={automationState:{...state},automationUserStop:false,
            automationRunEpoch:'old-run'};
        const ctx=makeContext({
            serializedStorageMutation:fn=>fn(),
            chrome:{storage:{local:{
                get:async()=>({...store}),
                set:async()=>{writes++;throw Error('storage write rejected');}
            }}}
        });
        vm.runInContext(between('function prepareNextQueuedOccurrence(',
            'async function deferUnconfirmedSubmission('),ctx);
        vm.runInContext(between('async function completeQueueOnce(',
            'async function processQueue('),ctx);
        // Accepted but unsettled Sends cannot reach a cycle write.
        assert.equal(await ctx.completeQueueOnce(state),null);
        assert.equal(JSON.stringify(state),baseline);
        assert.equal(JSON.stringify(store.automationState),baseline);
        assert.equal(writes,0);
        // For a legitimately settled predecessor, rejection must preserve
        // both state and the source storage record without phantom cycle.
        Object.assign(state,{submittedUserTurnCommitted:false});
        store.automationState={...state};
        const settledBaseline=JSON.stringify(state);
        await assert.rejects(ctx.completeQueueOnce(state),/storage write rejected/);
        assert.equal(JSON.stringify(state),settledBaseline);
        assert.equal(JSON.stringify(store.automationState),settledBaseline);
        assert.equal(writes,1);
    });

    await test('Explicit user Stop fences empty-queue cycle recovery',async()=>{
        const state={
            status:'RUNNING',phase:'READY',runEpoch:'stopped',
            queue:[],repeatContinuously:true,repeatSequence:['only'],
            cyclesCompleted:1
        };
        let writes=0;
        const ctx=makeContext({
            serializedStorageMutation:fn=>fn(),
            chrome:{storage:{local:{
                get:async()=>({
                    automationState:{...state},
                    automationUserStop:true,
                    automationRunEpoch:'stopped'
                }),
                set:async()=>{writes++}
            }}}
        });
        vm.runInContext(between('async function completeQueueOnce(',
            'async function processQueue('),ctx);
        assert.equal(await ctx.completeQueueOnce(state),null);
        assert.equal(writes,0);
        assert.deepEqual([...state.queue],[]);
    });

    await test('Previously active queue enrolls the pending suffix once with owner fence',async()=>{
        const state={
            status:'RUNNING',phase:'READY',runEpoch:'old-active',
            tabId:12,startedAt:101,queue:['pending-2','pending-3']
        };
        const stored={
            automationState:{...state},
            automationUserStop:false,
            automationRunEpoch:'old-active'
        };
        let writes=0;
        const ctx=makeContext({
            serializedStorageMutation:fn=>fn(),
            chrome:{storage:{local:{
                get:async()=>({...stored}),
                set:async update=>{writes++;Object.assign(stored,update)}
            }}}
        });
        vm.runInContext(between('async function enrollActiveContinuousCycle(',
            'function prepareNextQueuedOccurrence('),ctx);
        const enrolled=await ctx.enrollActiveContinuousCycle(state);
        assert.equal(enrolled.repeatContinuously,true);
        assert.deepEqual([...enrolled.repeatSequence],
            ['pending-2','pending-3']);
        assert.equal(enrolled.cyclesCompleted,0);
        assert.equal(writes,1);
        const again=await ctx.enrollActiveContinuousCycle(enrolled);
        assert.equal(again,enrolled);
        assert.equal(writes,1);
        stored.automationUserStop=true;
        const revoked=await ctx.enrollActiveContinuousCycle(state);
        assert.equal(revoked,null);
        assert.equal(writes,1);
    });

    await test('Superseded pre-click SUBMITTING worker retires after rejected no-transition reconciliation',async()=>{
        let reconciles=0,reads=0,delays=0;
        const state={status:'RUNNING',phase:'SUBMITTING',
            runEpoch:'stale-owner',queue:['possible send','next'],
            currentMessage:'possible send',submissionClickLatchedAt:null};
        const ctx=makeContext({
            isRunning:true,serializedStorageMutation:async fn=>fn(),
            reconcileOrSubmit:async()=>{reconciles++;},
            sleep:async()=>{delays++;throw Error('stale worker must not retry');},
            chrome:{storage:{local:{get:async()=>{reads++;return {
                automationState:{...state,runEpoch:'new-owner'},
                automationRunEpoch:'new-owner',automationUserStop:false
            };}}}}
        });
        evaluate(ctx,queueRunner);
        assert.equal(ctx.hasUnconfirmedLatchedOccurrence(state),false);
        await ctx.processQueue(state);
        assert.equal(reconciles,1);
        assert.equal(reads,1);
        assert.equal(delays,0);
        assert.equal(state.phase,'SUBMITTING');
        assert.deepEqual([...state.queue],['possible send','next']);
        assert.equal(state.submissionClickLatchedAt,null);
    });

    await test('Same-owner pre-click SUBMITTING no-transition reconciliation backs off without duplicate dispatch',async()=>{
        let reconciles=0,reads=0,delays=0;
        const state={status:'RUNNING',phase:'SUBMITTING',
            runEpoch:'live-owner',queue:['possible send','next'],
            currentMessage:'possible send',submissionClickLatchedAt:null};
        const ctx=makeContext({
            isRunning:true,serializedStorageMutation:async fn=>fn(),
            recoveryDelay:()=>2000,
            reconcileOrSubmit:async()=>{reconciles++;},
            sleep:async ms=>{
                delays++;assert.ok(ms>=2000);
                ctx.isRunning=false;
            },
            chrome:{storage:{local:{get:async()=>{reads++;return {
                automationState:{...state},
                automationRunEpoch:'live-owner',automationUserStop:false
            };}}}}
        });
        evaluate(ctx,queueRunner);
        assert.equal(ctx.hasUnconfirmedLatchedOccurrence(state),false);
        await ctx.processQueue(state);
        assert.equal(reconciles,1);
        assert.equal(reads,1);
        assert.equal(delays,1);
        assert.equal(state.status,'RUNNING');
        assert.equal(state.phase,'SUBMITTING');
        assert.deepEqual([...state.queue],['possible send','next']);
    });

    await test('Pre-click SUBMITTING worker retires when durable latch or queue head changes',async()=>{
        for(const altered of [
            {submissionClickLatchedAt:999},
            {queue:['different prompt','next']},
            {phase:'WAITING'},
            {status:'COMPLETED'}
        ]) {
            let reconciles=0,delays=0;
            const state={status:'RUNNING',phase:'SUBMITTING',
                runEpoch:'live-owner',queue:['original prompt','next'],
                currentMessage:'original prompt',submissionClickLatchedAt:null};
            const ctx=makeContext({
                isRunning:true,serializedStorageMutation:async fn=>fn(),
                reconcileOrSubmit:async()=>{reconciles++;},
                sleep:async()=>{delays++;throw Error('stale worker cannot retry');},
                chrome:{storage:{local:{get:async()=>({
                    automationState:{...state,...altered},
                    automationRunEpoch:'live-owner',automationUserStop:false
                })}}}
            });
            evaluate(ctx,queueRunner);
            assert.equal(ctx.hasUnconfirmedLatchedOccurrence(state),false);
            await ctx.processQueue(state);
            assert.equal(reconciles,1);
            assert.equal(delays,0);
            assert.equal(state.phase,'SUBMITTING');
            assert.deepEqual([...state.queue],['original prompt','next']);
        }
    });

    await test('Explicit durable Stop retires pre-click SUBMITTING reconciliation without a Send',async()=>{
        let reconciles=0,backoffs=0;
        const state={status:'RUNNING',phase:'SUBMITTING',
            runEpoch:'live-owner',queue:['pending','next'],
            currentMessage:'pending',submissionClickLatchedAt:null};
        const ctx=makeContext({
            isRunning:true,serializedStorageMutation:async fn=>fn(),
            reconcileOrSubmit:async()=>{reconciles++;},
            sleep:async()=>{backoffs++;throw Error('user stopped; no retry');},
            chrome:{storage:{local:{get:async()=>({
                automationState:{...state},
                automationRunEpoch:'live-owner',
                automationUserStop:true
            })}}}
        });
        evaluate(ctx,queueRunner);
        assert.equal(ctx.hasUnconfirmedLatchedOccurrence(state),false);
        await ctx.processQueue(state);
        assert.equal(reconciles,1);
        assert.equal(backoffs,0);
        assert.deepEqual([...state.queue],['pending','next']);
    });

    await test('Pre-click legacy unkeyed SUBMITTING retry bounded across changed durable owner',async()=>{
        let backoffs=0;
        const state={status:'RUNNING',phase:'SUBMITTING',
            startedAt:42,queue:['pending','next'],
            currentMessage:'pending',submissionClickLatchedAt:null};
        let legacyOwner=42;
        const ctx=makeContext({
            isRunning:true,serializedStorageMutation:async fn=>fn(),
            reconcileOrSubmit:async()=>{},
            recoveryDelay:()=>2000,
            sleep:async ms=>{
                assert.equal(ms,2000);backoffs++;
                if(backoffs===1) legacyOwner=43;
            },
            chrome:{storage:{local:{get:async()=>({
                automationState:{...state,startedAt:legacyOwner},
                automationRunEpoch:null,automationUserStop:false
            })}}}
        });
        evaluate(ctx,queueRunner);
        assert.equal(ctx.hasUnconfirmedLatchedOccurrence(state),false);
        await ctx.processQueue(state);
        assert.equal(backoffs,1);
        assert.equal(state.startedAt,42);
        assert.deepEqual([...state.queue],['pending','next']);
    });

    await test('Incomplete rollover with no possible Send repairs phase before tab creation',async()=>{
        const writes=[];
        const ctx=makeContext({
            persistState:async next=>{writes.push({...next});return true}
        });
        evaluate(ctx,between(
            'async function repairPendingRolloverState(',
            'async function completeConversationLengthRollover('
        ));
        const state={
            status:'RUNNING',phase:'UNKNOWN',runEpoch:'e',
            queue:['safe next'],sendAttempt:0,
            currentMessage:null,submissionClickLatchedAt:null,
            conversationRollover:{runEpoch:'e',sourceTabId:2}
        };
        assert.equal(await ctx.repairPendingRolloverState(state),true);
        assert.equal(writes.length,1);
        assert.equal(writes[0].phase,'READY');
        assert.equal(state.phase,'READY');
        assert.deepEqual([...state.queue],['safe next']);
        assert.equal(state.conversationRollover.sourceTabId,2);
    });

    await test('Possible Send inside invalid rollover is preserved and retries with backoff, not a CPU spin',async()=>{
        let recoveries=0,attemptedRollover=0;
        const ctx=makeContext({
            isRunning:true,
            sleep:async()=>{},
            persistState:async()=>true,
            enterRecovery:async()=>{
                recoveries++;
                ctx.isRunning=false;
                return true;
            },
            completeConversationLengthRollover:async()=>{
                attemptedRollover++;
                throw Error('Must not send or create tab')
            }
        });
        evaluate(ctx,between(
            'async function repairPendingRolloverState(',
            'async function completeConversationLengthRollover('
        ),queueRunner);
        const state={
            status:'RUNNING',phase:'WAITING',runEpoch:'e',
            tabId:9,targetUrl:'https://chatgpt.com/c/full',
            queue:['later'],
            currentMessage:'uncertain',
            submissionClickLatchedAt:1000,
            submittedUserTurnCommitted:true,
            sendAttempt:1,
            conversationRollover:{
                runEpoch:'e',sourceTabId:9,
                sourceUrl:'https://chatgpt.com/c/full'
            }
        };
        await ctx.processQueue(state);
        assert.equal(recoveries,1);
        assert.equal(attemptedRollover,0);
        assert.deepEqual([...state.queue],['later']);
        assert.equal(state.currentMessage,'uncertain');
    });

    await test('Interrupted rollover archives identifiable in-flight command and continues without a duplicate Send',async()=>{
        const writes=[];
        const ctx=makeContext({
            persistState:async next=>{
                writes.push({queue:[...next.queue],
                    unresolved:(next.unresolvedSubmissions||[]).length,
                    rollover:Boolean(next.conversationRollover)});
                return true;
            },
            clearRecovery:()=>{},
            notifyPopup:()=>{}
        });
        evaluate(ctx,between('async function repairPendingRolloverState(',
            'async function completeConversationLengthRollover('));
        const state={
            status:'RUNNING',phase:'WAITING',runEpoch:'recovered',
            tabId:17,targetUrl:'https://chatgpt.com/c/full',
            queue:['possibly sent','next'],currentMessage:'possibly sent',
            submittedUserTurnCommitted:true,
            submissionClickLatchedAt:100,
            sendAttempt:1,
            unresolvedSubmissions:[],
            conversationRollover:{
                runEpoch:'recovered',
                sourceTabId:17,
                sourceUrl:'https://chatgpt.com/c/full'
            }
        };
        const result=await ctx.repairPendingRolloverState(state);
        assert.equal(result,true);
        assert.equal(writes.length,1);
        assert.deepEqual([...state.queue],['next']);
        assert.equal(state.phase,'READY');
        assert.equal(state.currentMessage,null);
        assert.equal(state.conversationRollover.sourceTabId,17);
        assert.equal(state.unresolvedSubmissions.length,1);
        assert.equal(state.unresolvedSubmissions[0].message,'possibly sent');
        assert.equal(state.unresolvedSubmissions[0].replayAllowed,false);
        assert.equal(state.unresolvedSubmissions[0].kind,
            'ROLLOVER_INTERRUPTED_IN_FLIGHT');
    });

    await test('Rollover retries an unacknowledged newly created tab after transient storage failure',async()=>{
        let createdCount=0,pendingWrites=0;
        const tabs=new Map([[10,{
            id:10,url:'https://chatgpt.com/c/full',windowId:6
        }]]);
        const ctx=makeContext({
            notifyPopup:()=>{},
            enterRecovery:async()=>true,
            inspectConversation:async()=>({
                conversationLengthLimit:true,busy:false,
                href:'https://chatgpt.com/c/full'
            }),
            sleep:async()=>{},
            persistState:async next=>{
                if (next.conversationRollover &&
                    Number.isInteger(next.conversationRollover.newTabId)) {
                    pendingWrites++;
                    if (pendingWrites===1) {
                        throw Error('temporary storage write refused');
                    }
                }
                return true;
            },
            chrome:{tabs:{
                get:async id=>tabs.get(id)||null,
                create:async opts=>{
                    createdCount++;
                    assert.equal(opts.active,true);
                    assert.equal(opts.windowId,6);
                    const tab={id:90,url:'https://chatgpt.com/'};
                    tabs.set(90,tab);
                    return tab;
                }
            }}
        });
        evaluate(ctx,waitSafe);
        const state={
            status:'RUNNING',phase:'READY',runEpoch:'retry-e',
            tabId:10,targetUrl:'https://chatgpt.com/c/full',
            queue:['next'],currentMessage:null,
            conversationRollover:{
                runEpoch:'retry-e',
                sourceTabId:10,
                sourceUrl:'https://chatgpt.com/c/full',
                requestedAt:500,
                newTabId:null
            }
        };
        assert.equal(await ctx.completeConversationLengthRollover(state),false);
        assert.equal(createdCount,1);
        assert.equal(state.tabId,10);
        assert.equal(state.conversationRollover.newTabId,null);
        assert.equal(ctx.rolloverUncommittedTab.tabId,90);
        assert.equal(await ctx.completeConversationLengthRollover(state),true);
        assert.equal(createdCount,1);
        assert.equal(pendingWrites,2);
        assert.equal(state.tabId,90);
        assert.equal(ctx.rolloverUncommittedTab,null);
        assert.equal(tabs.has(10),true);
    });

    await test('WAITING attributes completed accessibility-heading assistant after exact queued user without role tags',async()=>{
        const wrap=(body)=>({
            parentElement:null,innerText:body,textContent:body,
            closest:()=>null,querySelector:()=>null,querySelectorAll:()=>[],
            getAttribute:()=>null
        });
        const prior=wrap('ChatGPT said: Older response');
        const latestUser=wrap('You said: Forensic audit command');
        const latestAssistant=wrap('ChatGPT said: Final classification: complete');
        const head=(text,parent)=>({
            innerText:text,textContent:text,parentElement:parent
        });
        const headings=[
            head('ChatGPT said:',prior),
            head('You said:',latestUser),
            head('ChatGPT said:',latestAssistant)
        ];
        const main={querySelectorAll:()=>[]};
        const ctx=makeContext({
            document:{body:main,
                querySelector:s=>s==='main'?main:null,
                querySelectorAll:s=>s==='h4'?headings:[]},
            window:{getComputedStyle:()=>({
                display:'block',visibility:'visible',opacity:'1'
            })},
            chrome:{scripting:{executeScript:async({func,args})=>[
                {result:await func(...args)}
            ]}}
        });
        evaluate(ctx,responseObserver);
        const answer=await ctx.observeResponse({
            tabId:33,assistantCountBefore:21,
            currentMessage:'Forensic audit command',
            submittedUserTurnCommitted:true
        });
        assert.equal(answer.foreignUserTurn,false);
        assert.equal(answer.ownedTurnExists,true);
        assert.equal(answer.ownedTurnIsLatest,true);
        assert.equal(answer.hasContent,true);
        headings.pop();
        const unanswered=await ctx.observeResponse({
            tabId:33,assistantCountBefore:21,
            currentMessage:'Forensic audit command',
            submittedUserTurnCommitted:true
        });
        assert.equal(unanswered.ownedTurnExists,false,
            'prior reply must never count for an unanswered queued user');
    });

    await test('WAITING accepts the exact saved user-turn key when a long submitted prompt is collapsed',async()=>{
        const turn=(role,text,key)=>({
            parentElement:null,innerText:text,textContent:text,
            getAttribute:name=>name==='data-message-author-role'?role:
                name==='data-turn-key'?key:null,
            closest:selector=>selector==='[data-turn-key]'?{
                getAttribute:()=>key
            }:null,
            querySelector:()=>null,querySelectorAll:()=>[]
        });
        const user=turn('user','Very long prompt (collapsed)...','known-turn-1');
        const assistant=turn('assistant','Final response finished',null);
        const roles=[user,assistant];
        const main={querySelectorAll:()=>[]};
        const ctx=makeContext({
            document:{
                body:main,querySelector:q=>q==='main'?main:null,
                querySelectorAll:q=>q==='[data-message-author-role]'?roles:
                    q==='[data-message-author-role="assistant"]'?[assistant]:[]
            },
            window:{getComputedStyle:()=>({
                display:'block',visibility:'visible',opacity:'1'
            })},
            chrome:{scripting:{executeScript:async({func,args})=>[
                {result:await func(...args)}
            ]}}
        });
        evaluate(ctx,responseObserver);
        const yes=await ctx.observeResponse({
            tabId:7,assistantCountBefore:15,
            currentMessage:'Very long prompt with all details actually submitted',
            submittedUserTurnCommitted:true,submittedUserTurnKey:'known-turn-1'
        });
        assert.equal(yes.foreignUserTurn,false);
        assert.equal(yes.ownedTurnExists,true);
        assert.equal(yes.hasContent,true);
        const no=await ctx.observeResponse({
            tabId:7,assistantCountBefore:15,
            currentMessage:'Very long prompt with all details actually submitted',
            submittedUserTurnCommitted:true,submittedUserTurnKey:'different-turn'
        });
        assert.equal(no.foreignUserTurn,true);
        assert.equal(no.ownedTurnExists,false);
    });

    await test('New-tab first Send promotion with unobservable user text is durably archived and queue rolls over',async()=>{
        let inspections=0,tabChecks=0,writes=0;
        const ctx=makeContext({
            __strictObservedTarget:true,isRunning:true,
            persistState:async()=>{writes++;return true;},
            notifyPopup:()=>{},clearRecovery:()=>{},
            sleep:async()=>{},
            chrome:{tabs:{get:async id=>{
                tabChecks++;
                return {id,url:'https://chatgpt.com/c/new-thread'};
            }}},
            inspectConversation:async()=>{
                inspections++;
                return {href:'https://chatgpt.com/c/new-thread',
                    userCount:1,userTexts:['Collapsed long content'],
                    userTurnKeys:[null],userTurnOrdinals:[null],
                    busy:false,composerText:''};
            }
        });
        evaluate(ctx,between('async function recoverUnverifiedNewChatPromotion(',
            'async function reconcileOrSubmit('));
        const state={
            status:'RUNNING',phase:'SUBMITTING',runEpoch:'run-e',
            tabId:90,targetUrl:'https://chatgpt.com/',
            queue:['First possibly sent','Second command'],
            repeatContinuously:true,
            repeatSequence:['First possibly sent','Second command'],
            currentMessage:'First possibly sent',
            submissionClickLatchedAt:Date.now()-70000,
            sendAttempt:1,userCountBefore:0,userTurnKeysBefore:[],
            unresolvedSubmissions:[],
            lastConversationRollover:{
                sourceTabId:1,newTabId:90,completedAt:Date.now()-90000
            }
        };
        const handled=await ctx.recoverUnverifiedNewChatPromotion(state,{
            href:'https://chatgpt.com/c/new-thread'
        });
        assert.equal(handled,true);
        assert.equal(tabChecks,1);
        assert.equal(inspections,1);
        assert.equal(writes,1);
        assert.deepEqual([...state.queue],['Second command']);
        assert.equal(state.phase,'READY');
        assert.equal(state.targetUrl,'https://chatgpt.com/',
            'unverified conversation identity must not be adopted');
        assert.equal(state.conversationRollover.sourceTabId,90);
        assert.equal(state.unresolvedSubmissions.length,1);
        assert.equal(state.unresolvedSubmissions[0].replayAllowed,false);
        assert.equal(state.unresolvedSubmissions[0].kind,
            'UNVERIFIED_FIRST_SEND_AFTER_NEW_CHAT_PROMOTION');
    });

    await test('New-tab promotion with exact committed user turn binds same tab and enters WAITING',async()=>{
        let writes=0;
        const ctx=makeContext({
            __strictObservedTarget:true,isRunning:true,
            persistState:async()=>{writes++;return true;},
            notifyPopup:()=>{},sleep:async()=>{},
            chrome:{tabs:{get:async id=>({
                id,url:'https://chatgpt.com/c/new-thread'
            })}},
            inspectConversation:async()=>({
                href:'https://chatgpt.com/c/new-thread',
                userCount:1,userTexts:['Exact first prompt'],
                userTurnKeys:[null],userTurnOrdinals:[null],
                busy:true
            })
        });
        evaluate(ctx,between('async function recoverUnverifiedNewChatPromotion(',
            'async function reconcileOrSubmit('));
        const state={
            status:'RUNNING',phase:'SUBMITTING',runEpoch:'e',
            tabId:90,targetUrl:'https://chatgpt.com/',
            queue:['Exact first prompt','Next'],currentMessage:'Exact first prompt',
            submissionClickLatchedAt:Date.now()-70000,
            sendAttempt:1,userCountBefore:0,userTurnKeysBefore:[],
            lastConversationRollover:{sourceTabId:1,newTabId:90}
        };
        assert.equal(await ctx.recoverUnverifiedNewChatPromotion(state,{
            href:'https://chatgpt.com/c/new-thread'
        }),true);
        assert.equal(state.targetUrl,'https://chatgpt.com/c/new-thread');
        assert.equal(state.phase,'WAITING');
        assert.equal(state.submittedUserTurnCommitted,true);
        assert.deepEqual([...state.queue],['Exact first prompt','Next']);
        assert.equal(state.conversationRollover,undefined);
        assert.equal(writes,1);
    });

    await test('Rejected first-Send promotion adoption preserves original URL and click latch',async()=>{
        const latch=Date.now()-70000;
        const state={
            status:'RUNNING',phase:'SUBMITTING',runEpoch:'e',
            tabId:90,targetUrl:'https://chatgpt.com/',
            queue:['Exact first prompt','Next'],
            currentMessage:'Exact first prompt',sendAttempt:1,
            submissionClickLatchedAt:latch,userCountBefore:0,
            userTurnKeysBefore:[],lastConversationRollover:{
                sourceTabId:1,newTabId:90
            }
        };
        let writes=0;
        const ctx=makeContext({
            __strictObservedTarget:true,isRunning:true,sleep:async()=>{},
            chrome:{tabs:{get:async id=>({
                id,url:'https://chatgpt.com/c/new-thread'
            })}},
            inspectConversation:async()=>({
                href:'https://chatgpt.com/c/new-thread',
                userCount:1,userTexts:['Exact first prompt'],
                userTurnKeys:[null],userTurnOrdinals:[null],busy:true
            }),
            persistState:async candidate=>{
                writes++;
                assert.equal(candidate.targetUrl,'https://chatgpt.com/c/new-thread');
                assert.equal(candidate.phase,'WAITING');
                assert.equal(state.targetUrl,'https://chatgpt.com/');
                assert.equal(state.submissionClickLatchedAt,latch);
                throw Error('promotion adoption receipt rejected');
            }
        });
        evaluate(ctx,between('async function recoverUnverifiedNewChatPromotion(',
            'async function reconcileOrSubmit('));
        await assert.rejects(
            ctx.recoverUnverifiedNewChatPromotion(state,{
                href:'https://chatgpt.com/c/new-thread'
            }),/promotion adoption receipt rejected/);
        assert.equal(writes,1);
        assert.equal(state.targetUrl,'https://chatgpt.com/');
        assert.equal(state.phase,'SUBMITTING');
        assert.equal(state.submissionClickLatchedAt,latch);
        assert.deepEqual([...state.queue],['Exact first prompt','Next']);
    });

    await test('Rejected ordinary Send reconciliation does not adopt promoted URL in memory',async()=>{
        const latch=Date.now()-3000;
        const state={
            status:'RUNNING',phase:'SUBMITTING',runEpoch:'e',
            tabId:90,targetUrl:'https://chatgpt.com/',
            queue:['Exact first prompt','Next'],
            currentMessage:'Exact first prompt',sendAttempt:1,
            submissionClickLatchedAt:latch,userCountBefore:0,
            userTurnKeysBefore:[]
        };
        let writes=0,recoveries=0;
        const ctx=makeContext({
            __strictObservedTarget:true,isRunning:true,
            resolveTargetTab:async()=>({id:90}),
            inspectConversation:async()=>({
                href:'https://chatgpt.com/c/new-thread',
                userCount:1,userTexts:['Exact first prompt'],
                userTurnKeys:[null],userTurnOrdinals:[null],busy:false
            }),
            submissionAlreadyObserved:()=>true,
            persistState:async candidate=>{
                writes++;
                assert.equal(candidate.targetUrl,'https://chatgpt.com/c/new-thread');
                assert.equal(candidate.phase,'WAITING');
                assert.equal(state.targetUrl,'https://chatgpt.com/');
                throw Error('reconciliation receipt rejected');
            },
            enterRecovery:async current=>{
                recoveries++;current.status='STOPPED';return false;
            },
            sleep:async()=>{}
        });
        evaluate(ctx,between('async function reconcileOrSubmit(',
            'async function observeResponse('));
        await ctx.reconcileOrSubmit(state);
        assert.equal(writes,1);
        assert.equal(recoveries,1);
        assert.equal(state.targetUrl,'https://chatgpt.com/');
        assert.equal(state.submissionClickLatchedAt,latch);
        assert.equal(state.phase,'SUBMITTING');
        assert.deepEqual([...state.queue],['Exact first prompt','Next']);
    });

    await test('New-tab promotion never bypasses exact tab identity, minimum settle or stable URL',async()=>{
        let archived=0;
        const ctx=makeContext({
            __strictObservedTarget:true,
            chrome:{tabs:{get:async id=>({
                id,url:'https://chatgpt.com/c/different-thread'
            })}},
            inspectConversation:async()=>({
                href:'https://chatgpt.com/c/new-thread'
            }),
            commitNextQueuedOccurrence:async()=>{archived++;return true;},
            sleep:async()=>{}
        });
        evaluate(ctx,between('async function recoverUnverifiedNewChatPromotion(',
            'async function reconcileOrSubmit('));
        const state={
            status:'RUNNING',phase:'SUBMITTING',runEpoch:'e',
            tabId:90,targetUrl:'https://chatgpt.com/',
            queue:['Possibly sent','Next'],currentMessage:'Possibly sent',
            submissionClickLatchedAt:Date.now()-70000,
            sendAttempt:1,userCountBefore:0,userTurnKeysBefore:[],
            lastConversationRollover:{newTabId:90}
        };
        assert.equal(await ctx.recoverUnverifiedNewChatPromotion(state,{
            href:'https://chatgpt.com/c/new-thread'
        }),false);
        assert.equal(archived,0);
        state.lastConversationRollover.newTabId=91;
        assert.equal(await ctx.recoverUnverifiedNewChatPromotion(state,{
            href:'https://chatgpt.com/c/new-thread'
        }),false);
        state.lastConversationRollover.newTabId=90;
        state.submissionClickLatchedAt=Date.now()-1000;
        assert.equal(await ctx.recoverUnverifiedNewChatPromotion(state,{
            href:'https://chatgpt.com/c/new-thread'
        }),false);
        assert.equal(archived,0);
        assert.deepEqual([...state.queue],['Possibly sent','Next']);
    });

    await test('SUBMITTING controller exits wrong-URL retry loop through new-tab rollover owner',async()=>{
        let observations=0,recoveries=0,clicks=0,writes=0;
        const ctx=makeContext({
            __strictObservedTarget:true,isRunning:true,
            resolveTargetTab:async()=>({id:95,url:'https://chatgpt.com/c/promo'}),
            inspectConversation:async()=>{
                observations++;
                return {href:'https://chatgpt.com/c/promo',
                    userCount:1,userTexts:['Rendered abbreviated turn'],
                    userTurnKeys:[null],userTurnOrdinals:[null],
                    busy:false,composerText:''};
            },
            enterRecovery:async()=>{
                recoveries++;
                return true;
            },
            clickOrConfirmSubmission:async()=>{clicks++;return {submitted:true};},
            persistState:async()=>{writes++;return true;},
            clearRecovery:()=>{},notifyPopup:()=>{},sleep:async()=>{},
            chrome:{tabs:{get:async id=>({id,url:'https://chatgpt.com/c/promo'})}}
        });
        evaluate(ctx,between('async function recoverUnverifiedNewChatPromotion(',
            'async function observeResponse('));
        const state={
            status:'RUNNING',phase:'SUBMITTING',runEpoch:'e',
            tabId:95,targetUrl:'https://chatgpt.com/',
            currentMessage:'Exact queued prompt',
            queue:['Exact queued prompt','Still queued'],
            submissionClickLatchedAt:Date.now()-70000,
            sendAttempt:1,userCountBefore:0,userTurnKeysBefore:[],
            unresolvedSubmissions:[],
            lastConversationRollover:{newTabId:95,sourceTabId:2}
        };
        await ctx.reconcileOrSubmit(state);
        assert.equal(observations,2);
        assert.equal(recoveries,0);
        assert.equal(clicks,0);
        assert.equal(writes,1);
        assert.equal(state.phase,'READY');
        assert.deepEqual([...state.queue],['Still queued']);
        assert.equal(state.unresolvedSubmissions.length,1);
        assert.equal(state.conversationRollover.sourceTabId,95);
    });

    await test('Canonical Stop preserves immutable full saved source and pending suffix independently',async()=>{
        const originals=['first','second','third'];
        const live={
            status:'RUNNING',phase:'WAITING',
            queue:['third'],currentMessage:'third',
            sourceSequence:[...originals],repeatSequence:[...originals],
            submissionClickLatchedAt:100,
            submittedUserTurnCommitted:true,
            runEpoch:'old'
        };
        const store={
            automationState:live,automationUserStop:false,isRunning:true,
            automationRunEpoch:'old',messages:['third'],
            sequences:{saved:[...originals]}
        };
        const ctx=makeContext({
            isRunning:true,lockedTabId:8,
            serializedStorageMutation:fn=>fn(),
            stopHeartbeat:async()=>{},notifyPopup:()=>{},
            chrome:{storage:{local:{
                get:async()=>({...store}),
                set:async update=>Object.assign(store,update)
            }}}
        });
        evaluate(ctx,between('async function stopSequence(',
            'async function discardStoppedQueue('));
        await ctx.stopSequence();
        assert.equal(store.automationState.status,'STOPPED');
        assert.deepEqual([...store.automationState.queue],['third']);
        assert.deepEqual([...store.automationState.sourceSequence],originals);
        assert.deepEqual([...store.messages],originals);
        assert.deepEqual([...store.sequences.saved],originals);
        assert.equal(store.automationState.requiresReview,true);
        assert.equal(store.automationState.lastAttemptOutcome.kind,'STOPPED_IN_FLIGHT');
    });

    await test('Restart archives ambiguous predecessor while keeping saved source complete',async()=>{
        const originals=['first','second','third'];
        const prior={
            status:'STOPPED',phase:'STOPPED',runEpoch:'old',
            queue:['third'],currentMessage:'third',
            sourceSequence:[...originals],
            repeatSequence:[...originals],requiresReview:true,
            lastAttemptOutcome:{kind:'STOPPED_IN_FLIGHT'},
            targetUrl:'https://chatgpt.com/c/saved',tabId:42
        };
        const store={
            automationState:prior,automationUserStop:true,
            automationVariables:{},isRunning:false,
            messages:[...originals],sequences:{saved:[...originals]}
        };
        const ctx=makeContext({
            executionPromise:null,isRunning:false,
            restoreInFlight:false,startInFlight:false,
            normalizeChatTargetUrl:v=>v,
            serializedStorageMutation:fn=>fn(),
            durableStateFingerprint:()=> 'fp',
            lastStateFingerprint:null,lastStateWrittenAt:0,
            redundantMessageCacheRemoved:false,
            startHeartbeat:async()=>{},
            awaitPostRebootQuiescence:async()=>{},
            runState:()=>{},
            chrome:{tabs:{get:async()=>({
                id:42,url:'https://chatgpt.com/c/saved'
            })},storage:{local:{
                get:async()=>store,
                set:async update=>Object.assign(store,update)
            }}}
        });
        evaluate(ctx,between('async function startSequence(',
            'async function stopSequence('));
        await ctx.startSequence({tabId:42,messages:[...originals]});
        const restarted=store.automationState;
        assert.deepEqual([...restarted.sourceSequence],originals);
        assert.deepEqual([...restarted.queue],['first','second']);
        assert.deepEqual([...restarted.repeatSequence],['first','second']);
        assert.equal(restarted.unresolvedSubmissions[0].kind,
            'SUPERSEDED_IN_FLIGHT');
        assert.deepEqual([...store.sequences.saved],originals);
        assert.equal(store.automationUserStop,false);
    });

    await test('Restart skips only the uncertain duplicate occurrence identified by original suffix',async()=>{
        const originals=['duplicate','middle','duplicate'];
        const old={
            status:'STOPPED',phase:'STOPPED',runEpoch:'prior',
            queue:['duplicate'],currentMessage:'duplicate',
            sourceSequence:[...originals],
            repeatSequence:[...originals],
            requiresReview:true,
            lastAttemptOutcome:{kind:'STOPPED_IN_FLIGHT'},
            targetUrl:'https://chatgpt.com/c/same',tabId:33
        };
        const store={
            automationUserStop:true,isRunning:false,
            automationState:old,automationVariables:{},
            sequences:{saved:[...originals]}
        };
        const ctx=makeContext({
            executionPromise:null,isRunning:false,
            restoreInFlight:false,startInFlight:false,
            normalizeChatTargetUrl:v=>v,
            serializedStorageMutation:fn=>fn(),
            durableStateFingerprint:()=> 'fp',
            lastStateFingerprint:null,lastStateWrittenAt:0,
            redundantMessageCacheRemoved:false,
            startHeartbeat:async()=>{},
            awaitPostRebootQuiescence:async()=>{},
            runState:()=>{},
            chrome:{tabs:{get:async()=>({id:33,url:'https://chatgpt.com/c/same'})},
                storage:{local:{
                    get:async()=>store,
                    set:async update=>Object.assign(store,update)
                }}}
        });
        evaluate(ctx,between('async function startSequence(',
            'async function stopSequence('));
        await ctx.startSequence({tabId:33,messages:[...originals]});
        assert.deepEqual([...store.automationState.sourceSequence],originals);
        assert.deepEqual([...store.automationState.queue],
            ['duplicate','middle'],
            'first duplicate must remain eligible on explicit full restart');
        assert.deepEqual([...store.automationState.repeatSequence],
            ['duplicate','middle']);
        assert.deepEqual([...store.sequences.saved],originals);
        assert.equal(store.automationState.unresolvedSubmissions[0].message,
            'duplicate');
    });

    await test('WAITING promoted new-chat URL requires same-tab exact user-turn proof',async()=>{
        const url='https://chatgpt.com/c/promoted';
        let writes=0,archived=0;
        const ctx=makeContext({
            __strictObservedTarget:true,
            chrome:{tabs:{get:async id=>({id,url})}},
            observeResponse:async()=>({href:url,busy:false}),
            inspectConversation:async()=>({href:url,userTexts:['exact command']}),
            persistState:async()=>{writes++;return true;},
            sleep:async()=>{},
            commitNextQueuedOccurrence:async()=>{archived++;return true;}
        });
        evaluate(ctx);
        ctx.findSubmissionEvidence=()=>({userTurnKey:'exact'});
        const state={status:'RUNNING',phase:'WAITING',tabId:33,
            targetUrl:'https://chatgpt.com/',queue:['exact command','next'],
            currentMessage:'exact command',submittedUserTurnCommitted:true,
            responseStartedAt:Date.now()-120000};
        assert.equal(await ctx.recoverResponseTargetMismatch(state,{
            href:url,busy:false
        }),'PROMOTED');
        assert.equal(state.targetUrl,url);
        assert.equal(writes,1);
        assert.equal(archived,0);
        assert.deepEqual([...state.queue],['exact command','next']);
    });

    await test('WAITING committed Send navigated to ChatGPT settings archives original and stages safe new chat',async()=>{
        const settings='https://chatgpt.com/settings';
        let observations=0;
        const ctx=makeContext({
            __strictObservedTarget:true,
            chrome:{tabs:{get:async id=>({id,url:settings})}},
            observeResponse:async()=>{observations++;return {
                href:settings,busy:false
            };},
            persistState:async()=>true,
            sleep:async()=>{},notifyPopup:()=>{}
        });
        evaluate(ctx);
        const state={status:'RUNNING',phase:'WAITING',runEpoch:'owner',
            tabId:33,targetUrl:'https://chatgpt.com/c/original',
            queue:['committed original','next'],currentMessage:'committed original',
            submittedUserTurnCommitted:true,
            responseStartedAt:Date.now()-120000,
            unresolvedSubmissions:[]};
        assert.equal(await ctx.recoverResponseTargetMismatch(state,{
            href:settings,busy:false
        }),'DEFERRED');
        assert.equal(observations,1);
        assert.equal(state.phase,'READY');
        assert.equal(state.tabId,33);
        assert.equal(state.queue[0],'next');
        assert.equal(state.unresolvedSubmissions[0].replayAllowed,false);
        assert.equal(state.conversationRollover.reason,'RESPONSE_NAVIGATION_MISMATCH');
        assert.equal(state.conversationRollover.observedUrl,settings);
    });

    await test('WAITING non-ChatGPT navigation cannot be adopted as a new target',async()=>{
        const external='https://evil.example/settings';
        const ctx=makeContext({
            __strictObservedTarget:true,
            chrome:{tabs:{get:async id=>({id,url:external})}},
            observeResponse:async()=>({href:external,busy:false}),
            persistState:async()=>true,sleep:async()=>{}
        });
        evaluate(ctx);
        const state={status:'RUNNING',phase:'WAITING',runEpoch:'owner',
            tabId:33,targetUrl:'https://chatgpt.com/c/original',
            queue:['committed original','next'],currentMessage:'committed original',
            submittedUserTurnCommitted:true,
            responseStartedAt:Date.now()-120000,
            unresolvedSubmissions:[]};
        assert.equal(await ctx.recoverResponseTargetMismatch(state,{
            href:external,busy:false
        }),null);
        assert.equal(state.phase,'WAITING');
        assert.equal(state.unresolvedSubmissions.length,0);
    });

    await test('Saved same-origin Settings navigation intent moves only untouched queue to a fresh chat',async()=>{
        const settings='https://chatgpt.com/settings';
        const tabs=new Map([[33,{id:33,url:settings,windowId:4}]]);
        let creations=0,scans=0;
        const ctx=makeContext({
            isRunning:true,
            inspectConversation:async()=>{scans++;return {href:settings,busy:false};},
            persistState:async()=>true,sleep:async()=>{},notifyPopup:()=>{},
            chrome:{tabs:{
                get:async id=>tabs.get(id)||null,
                create:async opts=>{
                    creations++;
                    assert.equal(opts.active,true);
                    const tab={id:99,url:'https://chatgpt.com/'};
                    tabs.set(tab.id,tab);return tab;
                }
            }}
        });
        evaluate(ctx,waitSafe);
        const state={status:'RUNNING',phase:'READY',runEpoch:'owner',
            tabId:33,targetUrl:'https://chatgpt.com/c/original',
            queue:['next distinct'],currentMessage:null,
            unresolvedSubmissions:[{message:'previous committed',
                kind:'RESPONSE_NAVIGATION_MISMATCH',runEpoch:'owner',
                possibleSubmission:true,replayAllowed:false}],
            conversationRollover:{
                runEpoch:'owner',sourceTabId:33,
                sourceUrl:'https://chatgpt.com/c/original',
                observedUrl:settings,newTabId:null,requestedAt:123,
                reason:'RESPONSE_NAVIGATION_MISMATCH'
            }};
        assert.equal(await ctx.completeConversationLengthRollover(state),true);
        assert.equal(scans,2);
        assert.equal(creations,1);
        assert.equal(state.tabId,99);
        assert.equal(state.targetUrl,'https://chatgpt.com/');
        assert.equal(state.conversationRollover,null);
        assert.equal(tabs.has(33),true);
        assert.equal(state.queue[0],'next distinct');
        assert.equal(state.unresolvedSubmissions[0].replayAllowed,false);
    });

    await test('WAITING persistent wrong conversation archives only committed head and stages separate rollover',async()=>{
        const foreign='https://chatgpt.com/c/foreign';
        const ctx=makeContext({
            __strictObservedTarget:true,
            chrome:{tabs:{get:async id=>({id,url:foreign})}},
            observeResponse:async()=>({href:foreign,busy:false}),
            persistState:async()=>true,
            sleep:async()=>{},notifyPopup:()=>{}
        });
        evaluate(ctx);
        const state={status:'RUNNING',phase:'WAITING',runEpoch:'r',
            tabId:33,targetUrl:'https://chatgpt.com/c/locked',
            queue:['committed prompt','next prompt'],currentMessage:'committed prompt',
            submittedUserTurnCommitted:true,responseStartedAt:Date.now()-120000};
        assert.equal(await ctx.recoverResponseTargetMismatch(state,{
            href:foreign,busy:false
        }),'DEFERRED');
        assert.equal(state.phase,'READY');
        assert.deepEqual([...state.queue],['next prompt']);
        assert.equal(state.unresolvedSubmissions.length,1);
        assert.equal(state.unresolvedSubmissions[0].message,'committed prompt');
        assert.equal(state.unresolvedSubmissions[0].kind,'RESPONSE_NAVIGATION_MISMATCH');
        assert.equal(state.unresolvedSubmissions[0].replayAllowed,false);
        assert.equal(state.conversationRollover.reason,'RESPONSE_NAVIGATION_MISMATCH');
        assert.equal(state.conversationRollover.observedUrl,foreign);
        assert.equal(state.targetUrl,'https://chatgpt.com/c/locked');
    });

    await test('WAITING navigation recovery refuses transient, busy or uncommitted mismatches',async()=>{
        const foreign='https://chatgpt.com/c/foreign';
        let archived=0;
        const ctx=makeContext({
            __strictObservedTarget:true,
            chrome:{tabs:{get:async id=>({id,url:foreign})}},
            observeResponse:async()=>({href:foreign,busy:false}),
            persistState:async()=>true,sleep:async()=>{}
        });
        evaluate(ctx);
        ctx.commitNextQueuedOccurrence=async()=>{archived++;return true;};
        const baseline={status:'RUNNING',phase:'WAITING',tabId:33,
            targetUrl:'https://chatgpt.com/c/locked',queue:['prompt','next'],
            currentMessage:'prompt',submittedUserTurnCommitted:true,
            responseStartedAt:Date.now()-2000};
        assert.equal(await ctx.recoverResponseTargetMismatch({...baseline},
            {href:foreign,busy:false}),null);
        assert.equal(await ctx.recoverResponseTargetMismatch({
            ...baseline,responseStartedAt:Date.now()-120000
        },{href:foreign,busy:true}),null);
        assert.equal(await ctx.recoverResponseTargetMismatch({
            ...baseline,responseStartedAt:Date.now()-120000,
            submittedUserTurnCommitted:false,submittedUserTurnKey:null
        },{href:foreign,busy:false}),null);
        assert.equal(archived,0);
    });

    await test('Unobservable committed turn times out to durable new-chat rollover rather than trapping READY',async()=>{
        let clock=50*60*1000;
        class Clock extends Date {static now(){return clock;}}
        let observations=0;
        const ctx=makeContext({
            Date:Clock,isRunning:true,notifyPopup:()=>{},
            resolveTargetTab:async()=>({id:33}),
            observeResponse:async()=>{observations++;return {
                href:'https://chatgpt.com/c/old',busy:false,
                ownedTurnExists:false,ownedTurnIsLatest:false,
                foreignUserTurn:false,hasContent:false,errorText:null
            };},
            persistState:async()=>true,
            reconcileObservedChatTarget:()=>true,
            sleep:async()=>{}
        });
        evaluate(ctx,waitResponse);
        const state={status:'RUNNING',phase:'WAITING',runEpoch:'r',
            tabId:33,targetUrl:'https://chatgpt.com/c/old',
            queue:['uncertain submitted','safe successor'],
            currentMessage:'uncertain submitted',
            submittedUserTurnCommitted:true,responseStartedAt:1000,
            unresolvedSubmissions:[]};
        await ctx.waitForResponse(state);
        assert.equal(observations,2);
        assert.equal(state.phase,'READY');
        assert.equal(state.queue[0],'safe successor');
        assert.equal(state.conversationRollover.reason,'RESPONSE_UNOBSERVABLE_NO_TURN');
        assert.equal(state.conversationRollover.sourceTabId,33);
        assert.equal(state.unresolvedSubmissions[0].message,'uncertain submitted');
        assert.equal(state.unresolvedSubmissions[0].replayAllowed,false);
        assert.equal(state.unresolvedSubmissions[0].kind,'RESPONSE_UNOBSERVABLE_TIMEOUT');
    });

    await test('An observed committed user turn retains same-chat deferred-idle recovery',async()=>{
        const ctx=makeContext({
            isRunning:true,notifyPopup:()=>{},
            resolveTargetTab:async()=>({id:33}),
            observeResponse:async()=>({
                href:'https://chatgpt.com/c/old',busy:false,
                ownedTurnExists:true,ownedTurnIsLatest:true,
                foreignUserTurn:false,hasContent:false,errorText:null
            }),
            persistState:async()=>true,
            reconcileObservedChatTarget:()=>true,
            sleep:async()=>{}
        });
        evaluate(ctx,waitResponse);
        const state={status:'RUNNING',phase:'WAITING',runEpoch:'r',
            tabId:33,targetUrl:'https://chatgpt.com/c/old',
            queue:['submitted','next'],currentMessage:'submitted',
            responseStartedAt:Date.now()-50*60*1000,
            unresolvedSubmissions:[]};
        await ctx.waitForResponse(state);
        assert.equal(state.phase,'READY');
        assert.equal(state.queue[0],'next');
        assert.equal(state.conversationRollover,undefined);
        assert.equal(state.unresolvedSubmissions[0].kind,'RESPONSE_UNOBSERVABLE_TIMEOUT');
    });

    await test('Unobservable response rollover creates one new tab only after two identical idle checks',async()=>{
        const old='https://chatgpt.com/c/old';
        const tabs=new Map([[33,{id:33,url:old,windowId:4}]]);
        let inspected=0,created=0,removed=0;
        const ctx=makeContext({
            inspectConversation:async()=>{inspected++;return {
                href:old,busy:false,composerExists:true,composerText:'',
                latestUserText:'older different user turn',
                latestAssistantHasContent:true,conversationLengthLimit:false
            };},
            persistState:async()=>true,sleep:async()=>{},
            notifyPopup:()=>{},
            chrome:{tabs:{
                get:async id=>tabs.get(id)||null,
                create:async opts=>{
                    assert.equal(opts.active,true);
                    created++;
                    const tab={id:88,url:'https://chatgpt.com/'};
                    tabs.set(tab.id,tab);return tab;
                },
                remove:async()=>{removed++;}
            }}
        });
        evaluate(ctx,waitSafe);
        const state={status:'RUNNING',phase:'READY',runEpoch:'owner-33',
            tabId:33,targetUrl:old,queue:['next distinct'],currentMessage:null,
            unresolvedSubmissions:[{message:'missing prior',
                kind:'RESPONSE_UNOBSERVABLE_TIMEOUT',
                runEpoch:'owner-33',possibleSubmission:true,replayAllowed:false}],
            conversationRollover:{runEpoch:'owner-33',sourceTabId:33,
                sourceUrl:old,newTabId:null,requestedAt:123,
                reason:'RESPONSE_UNOBSERVABLE_NO_TURN'}};
        assert.equal(await ctx.completeConversationLengthRollover(state),true);
        assert.equal(inspected,2);
        assert.equal(created,1);
        assert.equal(removed,0);
        assert.equal(state.tabId,88);
        assert.equal(state.targetUrl,'https://chatgpt.com/');
        assert.equal(state.conversationRollover,null);
        assert.deepEqual([...state.queue],['next distinct']);
        assert.equal(tabs.has(33),true);
    });

    await test('Unobservable response rollover rejects draft, active generation, old turn reappearance and bad owner',async()=>{
        const old='https://chatgpt.com/c/old';
        const base={href:old,busy:false,composerExists:true,
            composerText:'',latestUserText:'other user',conversationLengthLimit:false};
        const tabs={get:async id=>({id,url:old}),
            create:async()=>{throw Error('must not create an unsafe tab');}};
        const ctx=makeContext({
            inspectConversation:async()=>({...base}),
            persistState:async()=>true,sleep:async()=>{},
            chrome:{tabs}
        });
        evaluate(ctx,waitSafe);
        const template=()=>({status:'RUNNING',phase:'READY',
            runEpoch:'owner-33',tabId:33,targetUrl:old,
            queue:['next'],currentMessage:null,
            unresolvedSubmissions:[{message:'missing prior',
                kind:'RESPONSE_UNOBSERVABLE_TIMEOUT',
                runEpoch:'owner-33',possibleSubmission:true,replayAllowed:false}],
            conversationRollover:{runEpoch:'owner-33',sourceTabId:33,
                sourceUrl:old,newTabId:null,requestedAt:123,
                reason:'RESPONSE_UNOBSERVABLE_NO_TURN'}});
        for(const change of [
            {busy:true},{composerText:'important unsent draft'},
            {latestUserText:'missing prior'},{composerExists:false}
        ]) {
            Object.assign(base,{href:old,busy:false,composerExists:true,
                composerText:'',latestUserText:'other user'},change);
            const s=template();
            assert.equal(await ctx.completeConversationLengthRollover(s),false);
            assert.equal(s.tabId,33);
            assert.deepEqual([...s.queue],['next']);
        }
        Object.assign(base,{href:old,busy:false,composerExists:true,
            composerText:'',latestUserText:'other user'});
        const bad=template();
        bad.unresolvedSubmissions[0].runEpoch='foreign-owner';
        assert.equal(await ctx.completeConversationLengthRollover(bad),false);
    });

    await test('Unacknowledged clicked Send defers once and stages a fenced new-chat handoff',async()=>{
        let writes=0;
        const ctx=makeContext({persistState:async()=>{writes++;return true;},
            notifyPopup:()=>{}});
        evaluate(ctx,between('async function deferUnconfirmedSubmission(',
            'async function commitSubmissionIntent('));
        for(const kind of ['UNCERTAIN_CLICK_TIMEOUT','UNRELATED_USER_TURN']) {
            const state={status:'RUNNING',phase:'SUBMITTING',runEpoch:'owned',
                tabId:42,targetUrl:'https://chatgpt.com/c/old',
                queue:['maybe sent','next'],currentMessage:'maybe sent',
                submissionClickLatchedAt:Date.now()-70000,
                unresolvedSubmissions:[]};
            assert.equal(await ctx.deferUnconfirmedSubmission(state,kind,'Unknown click'),true);
            assert.equal(state.phase,'READY');
            assert.equal(state.queue[0],'next');
            assert.equal(state.conversationRollover.reason,'UNACKNOWLEDGED_SEND_NO_TURN');
            assert.equal(state.conversationRollover.sourceTabId,42);
            assert.equal(state.unresolvedSubmissions[0].kind,kind);
            assert.equal(state.unresolvedSubmissions[0].message,'maybe sent');
            assert.equal(state.unresolvedSubmissions[0].replayAllowed,false);
        }
        assert.equal(writes,2);
    });

    await test('Unacknowledged Send rollover independently qualifies the unchanged idle chat and keeps original tab',async()=>{
        const old='https://chatgpt.com/c/old';
        const tabs=new Map([[42,{id:42,url:old}]]);
        let scans=0,opened=0;
        const ctx=makeContext({
            inspectConversation:async()=>{scans++;return {
                href:old,busy:false,composerExists:true,composerText:'',
                latestUserText:'another user turn'
            };},
            persistState:async()=>true,notifyPopup:()=>{},sleep:async()=>{},
            chrome:{tabs:{
                get:async id=>tabs.get(id)||null,
                create:async opts=>{
                    assert.equal(opts.active,true);opened++;
                    const tab={id:99,url:'https://chatgpt.com/'};
                    tabs.set(99,tab);return tab;
                }
            }}
        });
        evaluate(ctx,waitSafe);
        for(const kind of ['UNCERTAIN_CLICK_TIMEOUT','UNRELATED_USER_TURN']) {
            const state={status:'RUNNING',phase:'READY',runEpoch:'owner',
                tabId:42,targetUrl:old,queue:['next'],currentMessage:null,
                unresolvedSubmissions:[{message:'may have sent',
                    kind,runEpoch:'owner',possibleSubmission:true,
                    replayAllowed:false}],
                conversationRollover:{runEpoch:'owner',sourceTabId:42,
                    sourceUrl:old,newTabId:null,requestedAt:190,
                    reason:'UNACKNOWLEDGED_SEND_NO_TURN'}};
            assert.equal(await ctx.completeConversationLengthRollover(state),true);
            assert.equal(state.tabId,99);
            assert.equal(state.targetUrl,'https://chatgpt.com/');
            assert.equal(state.conversationRollover,null);
            assert.equal(tabs.has(42),true);
        }
        assert.equal(opened,2);
        assert.equal(scans,4);
    });

    await test('Conflicting draft is archived without Send and stages a separate new-chat handoff',async()=>{
        const ctx=makeContext({persistState:async()=>true,notifyPopup:()=>{}});
        evaluate(ctx,between('async function deferUnconfirmedSubmission(',
            'async function commitSubmissionIntent('));
        const state={status:'RUNNING',phase:'SUBMITTING',runEpoch:'owner',
            tabId:42,targetUrl:'https://chatgpt.com/c/old',
            queue:['automated prompt','next'],currentMessage:'automated prompt',
            submissionClickLatchedAt:Date.now()-1000,
            unresolvedSubmissions:[]};
        assert.equal(await ctx.deferUnconfirmedSubmission(
            state,'COMPOSER_DRAFT_CONFLICT','Preserve unrelated draft'),true);
        assert.equal(state.phase,'READY');
        assert.equal(state.queue[0],'next');
        assert.equal(state.conversationRollover.reason,'UNSENT_DRAFT_NEW_CHAT');
        assert.equal(state.unresolvedSubmissions[0].kind,'COMPOSER_DRAFT_CONFLICT');
        assert.equal(state.unresolvedSubmissions[0].replayAllowed,false);
    });

    await test('Durably archived draft conflict moves untouched suffix to inactive chat without inspecting original draft',async()=>{
        const old='https://chatgpt.com/c/old';
        const tabs=new Map([[42,{id:42,url:old}]]);
        let scans=0,created=0;
        const ctx=makeContext({
            inspectConversation:async()=>{scans++;return {
                href:old,busy:false,composerExists:true,
                composerText:'Never overwrite my draft',
                latestUserText:'other user'
            };},
            persistState:async()=>true,notifyPopup:()=>{},sleep:async()=>{},
            chrome:{tabs:{
                get:async id=>tabs.get(id)||null,
                create:async opts=>{
                    assert.equal(opts.active,true);created++;
                    const tab={id:99,url:'https://chatgpt.com/'};
                    tabs.set(99,tab);return tab;
                }
            }}
        });
        evaluate(ctx,waitSafe);
        const state={status:'RUNNING',phase:'READY',runEpoch:'owner',
            tabId:42,targetUrl:old,queue:['next'],currentMessage:null,
            unresolvedSubmissions:[{message:'automated prompt',
                kind:'COMPOSER_DRAFT_CONFLICT',runEpoch:'owner',
                recordedAt:1,possibleSubmission:true,replayAllowed:false}],
            conversationRollover:{runEpoch:'owner',sourceTabId:42,
                sourceUrl:old,newTabId:null,requestedAt:1,
                reason:'UNSENT_DRAFT_NEW_CHAT'}};
        assert.equal(await ctx.completeConversationLengthRollover(state),true);
        assert.equal(scans,0);
        assert.equal(created,1);
        assert.equal(state.tabId,99);
        assert.equal(tabs.has(42),true);
        assert.equal(state.queue[0],'next');
    });

    await test('Invalid draft provenance never authorizes new-tab recovery',async()=>{
        const old='https://chatgpt.com/c/old';
        let created=0,scans=0;
        const ctx=makeContext({
            inspectConversation:async()=>{scans++;
                throw Error('invalid receipt must not inspect old draft');},
            persistState:async()=>true,notifyPopup:()=>{},sleep:async()=>{},
            chrome:{tabs:{
                get:async id=>({id,url:old}),
                create:async()=>{created++;
                    throw Error('invalid receipt cannot open chat');}
            }}
        });
        evaluate(ctx,waitSafe);
        const make=()=>({status:'RUNNING',phase:'READY',runEpoch:'owner',
            tabId:42,targetUrl:old,queue:['next'],currentMessage:null,
            unresolvedSubmissions:[{message:'automated prompt',
                kind:'COMPOSER_DRAFT_CONFLICT',runEpoch:'owner',
                recordedAt:1,possibleSubmission:true,replayAllowed:false}],
            conversationRollover:{runEpoch:'owner',sourceTabId:42,
                sourceUrl:old,newTabId:null,requestedAt:1,
                reason:'UNSENT_DRAFT_NEW_CHAT'}});
        for(const change of [
            s=>{s.unresolvedSubmissions[0].runEpoch='other';},
            s=>{s.unresolvedSubmissions[0].kind='UNCONFIRMED';},
            s=>{s.unresolvedSubmissions[0].replayAllowed=true;},
            s=>{s.unresolvedSubmissions[0].possibleSubmission=false;},
            s=>{s.unresolvedSubmissions[0].recordedAt=123456;},
            s=>{s.unresolvedSubmissions[0].message='';},
            s=>{s.conversationRollover.sourceTabId=1234;},
            s=>{s.conversationRollover.sourceUrl='https://chatgpt.com/c/other';},
            s=>{s.conversationRollover.runEpoch='other';}
        ]) {
            const s=make();change(s);
            assert.equal(await ctx.completeConversationLengthRollover(s),false);
            assert.equal(s.tabId,42);
            assert.deepEqual([...s.queue],['next']);
        }
        assert.equal(created,0);
        assert.equal(scans,0);
    });

    await test('Real archived draft recovery completes after old tab disappears with 148 unresolved receipts',async()=>{
        const old='https://chatgpt.com/c/old';
        const recordedAt=1793322633979;
        const history=Array.from({length:147},(_,i)=>({
            kind:'OLDER_UNRESOLVED',runEpoch:'owner',recordedAt:i,
            replayAllowed:false,message:'previous occurrence '+i
        }));
        history.push({kind:'COMPOSER_DRAFT_CONFLICT',runEpoch:'owner',
            recordedAt,possibleSubmission:true,replayAllowed:false,
            message:'protected original draft'});
        let creations=0,writes=0,inspections=0;
        const tabs=new Map();
        const ctx=makeContext({
            isRunning:true,
            inspectConversation:async()=>{inspections++;
                throw Error('closed original must not be injected');},
            persistState:async()=>{writes++;return true;},
            notifyPopup:()=>{},sleep:async()=>{},
            chrome:{tabs:{
                get:async id=>tabs.get(id)||null,
                create:async opts=>{
                    assert.equal(opts.active,true);
                    assert.equal(opts.url,'https://chatgpt.com/');
                    creations++;
                    const tab={id:99,url:'https://chatgpt.com/'};
                    tabs.set(99,tab);return tab;
                }
            }}
        });
        evaluate(ctx,waitSafe);
        const state={status:'RUNNING',phase:'READY',runEpoch:'owner',
            tabId:42,targetUrl:old,queue:['next never sent'],
            currentMessage:null,sendAttempt:0,unresolvedSubmissions:history,
            conversationRollover:{runEpoch:'owner',sourceTabId:42,
                sourceUrl:old,requestedAt:recordedAt,newTabId:null,
                reason:'UNSENT_DRAFT_NEW_CHAT'}};
        assert.equal(await ctx.completeConversationLengthRollover(state),true);
        assert.equal(inspections,0);
        assert.equal(creations,1);
        assert.ok(writes>=2);
        assert.equal(state.phase,'READY');
        assert.equal(state.tabId,99);
        assert.equal(state.targetUrl,'https://chatgpt.com/');
        assert.equal(state.queue[0],'next never sent');
        assert.equal(state.unresolvedSubmissions.length,148);
        assert.equal(state.unresolvedSubmissions.at(-1).replayAllowed,false);
        assert.equal(state.conversationRollover,null);
    });

    await test('Failed protected-draft rollover publication cannot change the pending queue or old tab',async()=>{
        const old='https://chatgpt.com/c/old';
        const tab=new Map([[42,{id:42,url:old,windowId:3}]]);
        let writes=0,creates=0,scans=0;
        const ctx=makeContext({
            isRunning:true,
            inspectConversation:async()=>{scans++;throw Error('no inspection');},
            persistState:async next=>{
                writes++;
                assert.equal(next.conversationRollover.newTabId,99);
                return false;
            },
            notifyPopup:()=>{},sleep:async()=>{},
            chrome:{tabs:{
                get:async id=>tab.get(id)||null,
                create:async options=>{
                    creates++;assert.equal(options.active,true);
                    const t={id:99,url:'https://chatgpt.com/'};
                    tab.set(99,t);return t;
                }
            }}
        });
        evaluate(ctx,waitSafe);
        const state={status:'RUNNING',phase:'READY',runEpoch:'owner',
            tabId:42,targetUrl:old,queue:['untouched next'],currentMessage:null,
            unresolvedSubmissions:[{kind:'COMPOSER_DRAFT_CONFLICT',
                message:'original',runEpoch:'owner',
                possibleSubmission:true,replayAllowed:false,recordedAt:5}],
            conversationRollover:{runEpoch:'owner',sourceTabId:42,
                sourceUrl:old,requestedAt:5,newTabId:null,
                reason:'UNSENT_DRAFT_NEW_CHAT'}};
        assert.equal(await ctx.completeConversationLengthRollover(state),false);
        assert.equal(writes,1);
        assert.equal(creates,1);
        assert.equal(scans,0);
        assert.equal(state.tabId,42);
        assert.equal(state.conversationRollover.newTabId,null);
        assert.equal(state.queue[0],'untouched next');
        assert.equal(tab.has(42),true);
    });

    await test('Response-navigation rollover verifies changed source tab twice before opening fresh target',async()=>{
        const old='https://chatgpt.com/c/locked';
        const wrong='https://chatgpt.com/c/foreign';
        const tabs=new Map([[33,{id:33,url:wrong}]]);
        let creates=0;
        const ctx=makeContext({
            inspectConversation:async()=>({href:wrong,busy:false,
                conversationLengthLimit:false}),
            persistState:async()=>true,sleep:async()=>{},
            notifyPopup:()=>{},
            chrome:{tabs:{
                get:async id=>tabs.get(id)||null,
                create:async opts=>{
                    creates++;
                    const tab={id:99,url:'https://chatgpt.com/'};
                    tabs.set(99,tab);return tab;
                }
            }}
        });
        evaluate(ctx,waitSafe);
        const original={status:'RUNNING',phase:'READY',runEpoch:'r',
            tabId:33,targetUrl:old,queue:['next prompt'],currentMessage:null,
            conversationRollover:{runEpoch:'r',sourceTabId:33,sourceUrl:old,
                observedUrl:wrong,reason:'RESPONSE_NAVIGATION_MISMATCH',
                newTabId:null,requestedAt:1234}};
        const state={...original,conversationRollover:{...original.conversationRollover}};
        assert.equal(await ctx.completeConversationLengthRollover(state),true);
        assert.equal(creates,1);
        assert.equal(state.tabId,99);
        assert.equal(state.targetUrl,'https://chatgpt.com/');
        assert.equal(state.conversationRollover,null);
        assert.deepEqual([...state.queue],['next prompt']);
        const rejecting={...original,conversationRollover:{...original.conversationRollover}};
        tabs.set(33,{id:33,url:old});
        assert.equal(await ctx.completeConversationLengthRollover(rejecting),false);
        assert.equal(creates,1);
        assert.equal(rejecting.tabId,33);
    });

    await test('WAITING recovers locked named-chat navigation even when tab resolver refuses it',async()=>{
        const foreign='https://chatgpt.com/c/foreign';
        let recoveryCalls=0;
        const ctx=makeContext({
            __strictObservedTarget:true,isRunning:true,
            resolveTargetTab:async()=>null,
            chrome:{tabs:{get:async()=>({id:33,url:foreign})}},
            observeResponse:async()=>({href:foreign,busy:false}),
            sleep:async()=>{},notifyPopup:()=>{},
            enterRecovery:async()=>{recoveryCalls++;throw Error('Must not spin');},
            persistState:async()=>true
        });
        evaluate(ctx,waitResponse);
        const state={status:'RUNNING',phase:'WAITING',runEpoch:'r',
            tabId:33,targetUrl:'https://chatgpt.com/c/locked',
            queue:['committed prompt','next prompt'],currentMessage:'committed prompt',
            submittedUserTurnCommitted:true,responseStartedAt:Date.now()-120000};
        await ctx.waitForResponse(state);
        assert.equal(recoveryCalls,0);
        assert.equal(state.phase,'READY');
        assert.equal(state.queue[0],'next prompt');
        assert.equal(state.unresolvedSubmissions[0].message,'committed prompt');
        assert.equal(state.conversationRollover.reason,'RESPONSE_NAVIGATION_MISMATCH');
    });

    await test('Unchanged busy READY generation stages only untouched head after durable stall',async()=>{
        const chat='https://chatgpt.com/c/original';
        const snapshot={href:chat,busy:true,composerExists:true,composerText:'',
            latestAssistantSignature:'prior response unchanged',userCount:3,
            latestUserTurnKey:'physical-user-3',latestUserText:'prior physical user prompt',observerDocumentId:'document-7',
            assistantCount:3,latestTurnRole:'assistant'};
        let persists=0,created=0;
        let durable=null;
        const ctx=makeContext({
            sleep:async()=>{},
            persistState:async(next)=>{persists++;durable=JSON.parse(JSON.stringify(next));return true;},
            chrome:{tabs:{
                get:async()=>({id:7,url:chat}),
                create:async()=>{created++;throw Error('not in staging');}
            },storage:{
                local:{get:async()=>({
                    isRunning:true,automationUserStop:false,automationRunEpoch:'r',
                    automationState:JSON.parse(JSON.stringify(durable)),
                    skipeonStopPriorityIntentV1:null
                })},
                session:{get:async()=>({skipeonStopRecoveryFenceV1:null})}
            }},
            inspectConversation:async()=>({...snapshot})
        });
        vm.runInContext(between('function sameDurableSerializedOwners(', '\n}\n')+'\n}',ctx);
        evaluate(ctx,waitSafe);
        const state={status:'RUNNING',phase:'READY',runEpoch:'r',
            tabId:7,targetUrl:chat,queue:['unsent'],currentMessage:null,
            sendAttempt:0,submittedUserTurnCommitted:false,
            readyBusyStableSince:Date.now()-11*60*1000};
        state.readyBusyFingerprint=ctx.readyBusyFingerprint(snapshot);
        state.readyBusyTurnFingerprint=ctx.readyBusyTurnFingerprint(snapshot);
        durable=JSON.parse(JSON.stringify(state));
        assert.equal(await ctx.recordBusyReadyObservation(
            state,snapshot),true);
        assert.equal(state.phase,'READY');
        assert.equal(state.queue[0],'unsent');
        assert.equal(state.sendAttempt,0);
        assert.equal(state.conversationRollover.reason,
            'PRE_SEND_UNCHANGED_GENERATION');
        assert.equal(state.conversationRollover.sourceTabId,7);
        assert.equal(created,0);
        assert.equal(persists,1);
    });

    await test('Busy READY recovery rejects recent, changing, drafted and possibly sent work',async()=>{
        const chat='https://chatgpt.com/c/original';
        const shot={href:chat,busy:true,composerExists:true,composerText:'',
            latestAssistantSignature:'original',userCount:3,
            assistantCount:3,latestTurnRole:'assistant'};
        let writes=0;
        const ctx=makeContext({
            sleep:async()=>{},
            persistState:async()=>{writes++;return true;},
            chrome:{tabs:{get:async()=>({id:7,url:chat})}},
            inspectConversation:async()=>({...shot,
                latestAssistantSignature:'changed'})
        });
        evaluate(ctx,waitSafe);
        const base={status:'RUNNING',phase:'READY',runEpoch:'r',
            tabId:7,targetUrl:chat,queue:['unsent'],sendAttempt:0,
            currentMessage:null,submittedUserTurnCommitted:false,
            readyBusyStableSince:Date.now()-11*60*1000};
        base.readyBusyFingerprint=ctx.readyBusyFingerprint(shot);
        assert.equal(await ctx.recordBusyReadyObservation({
            ...base,readyBusyStableSince:Date.now()-1000},shot),false);
        assert.equal(await ctx.recordBusyReadyObservation({
            ...base,readyBusyStableSince:Date.now()-2*60*1000},shot),false,
            'a still-recoverable two-minute generation must not be interrupted');
        assert.equal(await ctx.recordBusyReadyObservation({
            ...base,sendAttempt:1},shot),false);
        assert.equal(await ctx.recordBusyReadyObservation({...base},{
            ...shot,composerText:'user draft'
        }),false);
        assert.equal(await ctx.recordBusyReadyObservation({...base},{
            ...shot,href:'https://chatgpt.com/c/different'
        }),false);
        assert.equal(await ctx.recordBusyReadyObservation(
            {...base},shot),false,
            'second inspection discovered changing assistant output');
        assert.equal(writes,0);
    });

    await test('Changing assistant output retains the owned busy chat without false rollover or Send',async()=>{
        const chat='https://chatgpt.com/c/original';
        const snap={href:chat,busy:true,composerExists:true,composerText:'',
            latestAssistantSignature:'streaming token 2',
            userCount:2,assistantCount:2,latestTurnRole:'assistant',
            latestUserTurnKey:'same-user',latestUserText:'prior message'};
        let writes=0,newTabs=0,clicks=0,localControl=null;
        const ctx=makeContext({
            isRunning:true,persistState:async(next)=>{writes++;localControl.automationState=JSON.parse(JSON.stringify(next));return true;},
            chrome:{storage:{
                local:{get:async()=>JSON.parse(JSON.stringify(localControl))},
                session:{get:async()=>({skipeonStopRecoveryFenceV1:null})}
            },tabs:{
                get:async id=>{assert.equal(id,7);return {id:7,url:chat,status:'complete',windowId:1};},
                create:async()=>{newTabs++;throw Error('False rollover must not create tab');}
            }},
            resolveTargetTab:async()=>({id:7,url:chat}),
            inspectConversation:async()=>({...snap}),sleep:async()=>{},
            clickOrConfirmSubmission:async()=>{clicks++;throw Error('No Send while generating');}
        });
        evaluate(ctx,waitSafe);
        const state={status:'RUNNING',phase:'READY',runEpoch:'r',
            tabId:7,targetUrl:chat,queue:['unsent'],sendAttempt:0,
            currentMessage:null,readyWaitStartedAt:Date.now()-300000,
            readyBusyStableSince:Date.now()-4*60*1000,
            readyBusyTurnFingerprint:ctx.readyBusyTurnFingerprint(snap),
            readyBusyFingerprint:'prior assistant text fingerprint'};
        localControl={automationState:JSON.parse(JSON.stringify(state)),
            automationRunEpoch:state.runEpoch,automationUserStop:false,
            skipeonStopPriorityIntentV1:null,isRunning:true};
        const result=await ctx.waitForSafeSubmissionWindow(state);
        assert.equal(result.kind,'PRE_SEND_OBSERVATION_PENDING');
        assert.ok(writes>=1);
        assert.equal(newTabs,0);
        assert.equal(clicks,0);
        assert.equal(state.status,'RUNNING');
        assert.equal(state.phase,'READY');
        assert.deepEqual([...state.queue],['unsent']);
        assert.equal(state.currentMessage,null);
        assert.equal(state.lastPreSubmissionOutcome.kind,'PRE_SUBMISSION_UNCHANGED_GENERATION');
        assert.equal(state.readyBusyTurnFingerprint,ctx.readyBusyTurnFingerprint(snap));
        assert.equal(state.readyBusyFingerprint,ctx.readyBusyFingerprint(snap));
    });

    await test('Continuously changing assistant output stages a safe untouched rollover',async()=>{
        const chat='https://chatgpt.com/c/original';
        const snap={href:chat,busy:true,composerExists:true,composerText:'',
            latestAssistantSignature:'still streaming 1',userCount:3,
            assistantCount:3,latestTurnRole:'assistant',
            latestUserText:'prior user prompt',latestUserTurnKey:'user123',observerDocumentId:'physical-doc-7'};
        let durable=null;
        const ctx=makeContext({sleep:async()=>{},persistState:async(next)=>{durable=JSON.parse(JSON.stringify(next));return true;},
            chrome:{tabs:{get:async()=>({id:7,url:chat})},storage:{
                local:{get:async()=>({
                    isRunning:true,automationUserStop:false,automationRunEpoch:'r',
                    automationState:JSON.parse(JSON.stringify(durable)),
                    skipeonStopPriorityIntentV1:null
                })},
                session:{get:async()=>({skipeonStopRecoveryFenceV1:null})}
            }},
            inspectConversation:async()=>({...snap,
                latestAssistantSignature:'still streaming 2'})});
        vm.runInContext(between('function sameDurableSerializedOwners(', '\n}\n')+'\n}',ctx);
        evaluate(ctx,waitSafe);
        const state={status:'RUNNING',phase:'READY',runEpoch:'r',
            queue:['unsent'],tabId:7,targetUrl:chat,sendAttempt:0,
            currentMessage:null,submittedUserTurnCommitted:false,
            readyBusyStableSince:Date.now()-4*60*1000,
            readyBusyFingerprint:ctx.readyBusyFingerprint(snap),
            readyBusyTurnFingerprint:ctx.readyBusyTurnFingerprint(snap)};
        durable=JSON.parse(JSON.stringify(state));
        assert.equal(await ctx.recordBusyReadyObservation(state,snap),true);
        assert.equal(state.conversationRollover.reason,
            'PRE_SEND_CONTINUOUS_GENERATION');
        assert.equal(state.queue[0],'unsent');
        assert.equal(state.sendAttempt,0);
        assert.equal(state.currentMessage,null);
    });

    await test('Continuous busy rollover leaves original generation intact and binds new chat',async()=>{
        const chat='https://chatgpt.com/c/original';
        const snap={href:chat,busy:true,composerExists:true,composerText:'',
            latestAssistantSignature:'output changes',userCount:3,
            assistantCount:3,latestTurnRole:'assistant',
            latestUserText:'prior prompt',latestUserTurnKey:'key'};
        const tabs=new Map([[7,{id:7,url:chat}]]);
        let created=0,removed=0;
        const ctx=makeContext({sleep:async()=>{},persistState:async()=>true,
            notifyPopup:()=>{},inspectConversation:async()=>({...snap,
                latestAssistantSignature:'different token '+(++created)}),
            chrome:{tabs:{
                get:async id=>tabs.get(id)||null,
                create:async opts=>{
                    assert.equal(opts.active,true);
                    const tab={id:8,url:'https://chatgpt.com/'};
                    tabs.set(8,tab);return tab;
                },
                remove:async()=>{removed++;}
            }}});
        evaluate(ctx,waitSafe);
        const state={status:'RUNNING',phase:'READY',runEpoch:'r',queue:['unsent'],
            tabId:7,targetUrl:chat,currentMessage:null,sendAttempt:0,
            conversationRollover:{runEpoch:'r',sourceTabId:7,sourceUrl:chat,
                reason:'PRE_SEND_CONTINUOUS_GENERATION',newTabId:null,
                requestedAt:Date.now(),
                busyTurnFingerprint:ctx.readyBusyTurnFingerprint(snap)}};
        assert.equal(await ctx.completeConversationLengthRollover(state),true);
        assert.equal(removed,0);
        assert.ok(tabs.has(7));
        assert.equal(state.tabId,8);
        assert.equal(state.queue[0],'unsent');
        assert.equal(state.targetUrl,'https://chatgpt.com/');
    });

    await test('Continuous busy rollover cancels after a foreign user turn instead of sending',async()=>{
        const chat='https://chatgpt.com/c/original';
        const original={href:chat,busy:true,composerExists:true,
            composerText:'',latestAssistantSignature:'stream',
            userCount:2,assistantCount:2,latestTurnRole:'assistant',
            latestUserText:'old',latestUserTurnKey:'first'};
        let created=0;
        const ctx=makeContext({sleep:async()=>{},persistState:async()=>true,
            inspectConversation:async()=>({...original,
                userCount:3,latestUserText:'foreign',latestUserTurnKey:'second'}),
            chrome:{tabs:{get:async()=>({id:7,url:chat}),
                create:async()=>{created++;throw Error('not allowed');}}}});
        evaluate(ctx,waitSafe);
        const state={status:'RUNNING',phase:'READY',runEpoch:'r',
            queue:['unsent'],tabId:7,targetUrl:chat,sendAttempt:0,
            conversationRollover:{runEpoch:'r',sourceTabId:7,sourceUrl:chat,
                reason:'PRE_SEND_CONTINUOUS_GENERATION',newTabId:null,
                requestedAt:Date.now(),
                busyTurnFingerprint:ctx.readyBusyTurnFingerprint(original)}};
        assert.equal(await ctx.completeConversationLengthRollover(state),true);
        assert.equal(state.conversationRollover,null);
        assert.equal(created,0);
        assert.equal(state.queue[0],'unsent');
    });

    await test('Staged busy rollover preserves old generating tab and changes only destination',async()=>{
        const chat='https://chatgpt.com/c/original';
        const shot={href:chat,busy:true,composerExists:true,composerText:'',
            latestAssistantSignature:'unchanged',userCount:2,
            assistantCount:2,latestTurnRole:'assistant'};
        const tabs=new Map([[7,{id:7,url:chat}]]);
        let created=0,removed=0;
        const ctx=makeContext({
            sleep:async()=>{},persistState:async()=>true,
            notifyPopup:()=>{},
            inspectConversation:async()=>({...shot}),
            chrome:{tabs:{
                get:async id=>tabs.get(id)||null,
                create:async opts=>{
                    assert.equal(opts.active,true);created++;
                    const tab={id:8,url:'https://chatgpt.com/'};
                    tabs.set(8,tab);return tab;
                },
                remove:async()=>{removed++;}
            }}
        });
        evaluate(ctx,waitSafe);
        const state={status:'RUNNING',phase:'READY',runEpoch:'r',
            queue:['unsent'],tabId:7,targetUrl:chat,currentMessage:null,
            sendAttempt:0,conversationRollover:{
                runEpoch:'r',reason:'PRE_SEND_UNCHANGED_GENERATION',
                sourceTabId:7,sourceUrl:chat,
                busyFingerprint:ctx.readyBusyFingerprint(shot),
                requestedAt:Date.now(),newTabId:null
            }};
        assert.equal(await ctx.completeConversationLengthRollover(
            state),true);
        assert.equal(created,1);
        assert.equal(removed,0);
        assert.ok(tabs.has(7));
        assert.equal(state.tabId,8);
        assert.equal(state.targetUrl,'https://chatgpt.com/');
        assert.equal(state.queue[0],'unsent');
        assert.equal(state.currentMessage,null);
    });

    await test('A formerly busy ChatGPT target that becomes idle cancels rollover without tab creation',async()=>{
        const chat='https://chatgpt.com/c/original';
        let creates=0;
        const ctx=makeContext({
            sleep:async()=>{},persistState:async()=>true,
            inspectConversation:async()=>({href:chat,busy:false,
                latestAssistantSignature:'now finished',
                composerExists:true,composerText:''}),
            chrome:{tabs:{
                get:async()=>({id:7,url:chat}),
                create:async()=>{creates++;throw Error('must not create');}
            }}
        });
        evaluate(ctx,waitSafe);
        const state={status:'RUNNING',phase:'READY',runEpoch:'r',
            queue:['unsent'],tabId:7,targetUrl:chat,
            currentMessage:null,sendAttempt:0,
            conversationRollover:{
                runEpoch:'r',reason:'PRE_SEND_UNCHANGED_GENERATION',
                sourceTabId:7,sourceUrl:chat,busyFingerprint:'old',
                requestedAt:Date.now(),newTabId:null
            }};
        assert.equal(await ctx.completeConversationLengthRollover(state),true);
        assert.equal(state.conversationRollover,null);
        assert.equal(state.tabId,7);
        assert.equal(creates,0);
    });

    await test('Recovered same-epoch controller rebases stale local cache while retaining external-writer fence',async()=>{
        const canonical={schema:5,status:'RUNNING',phase:'READY',
            runEpoch:'owner',startedAt:100,tabId:4,
            targetUrl:'https://chatgpt.com/c/a',
            queue:['unsent command'],repeatSequence:['unsent command'],
            repeatContinuously:true,sendAttempt:0};
        const store={automationState:{...canonical},
            automationRunEpoch:'owner',automationUserStop:false,isRunning:true};
        let launched=null,writes=0;
        const ctx=makeContext({
            isRunning:false,executionPromise:null,restoreInFlight:false,
            storageMutationChain:Promise.resolve(),
            lastStateFingerprint:'obsolete-same-run-cache',
            lastStateWrittenAt:999,redundantMessageCacheRemoved:true,
            TRANSIENT_STATE_WRITE_INTERVAL_MS:5000,
            serializedStorageMutation:fn=>fn(),
            migrateLegacyQueueSchema:async()=>true,
            startHeartbeat:async()=>{},
            awaitPostRebootQuiescence:async()=>true,
            runState:state=>{launched=state;},
            chrome:{storage:{local:{
                get:async()=>store,
                set:async update=>{writes++;
                    Object.assign(store,JSON.parse(JSON.stringify(update)));}
            },session:{get:async()=>({skipeonStopRecoveryFenceV1:null})}}}
        });
        vm.runInContext(between('function verifiedRebootTabOwnerShape(', '\n}\n')+'\n}',ctx);
        vm.runInContext(between('function ensureExecution(',
            'function runState('),ctx);
        ctx.ensureExecution();
        for(let settle=0;settle<24;settle++) await new Promise(resolve=>setImmediate(resolve));
        assert.ok(launched,'verified canonical RUNNING owner must be launched');
        assert.equal(ctx.lastStateFingerprint,
            ctx.durableStateFingerprint(store.automationState,true),
            'recovered owner must not inherit a stale local fingerprint');
        assert.equal(ctx.lastStateWrittenAt,0);
        assert.equal(launched.runEpoch,'owner');
        assert.equal(writes,0,'read-only rebase must not rewrite queue');

        // The original canonical persistence guard remains intact: if a
        // second same-epoch writer advances the stored state after restore,
        // an older in-flight candidate cannot overwrite its transition.
        vm.runInContext(between('function durableStateFingerprint(',
            'let offscreenCreating ='),ctx);
        const older={...launched,recoveryReason:'candidate'};
        store.automationState={...store.automationState,
            phase:'WAITING',submittedUserTurnCommitted:true};
        const afterExternal=JSON.stringify(store.automationState);
        assert.equal(await ctx.persistState(older,true),false);
        assert.equal(writes,0);
        assert.equal(JSON.stringify(store.automationState),afterExternal);
        assert.equal(older.status,'STOPPED');
        assert.equal(store.automationState.queue[0],'unsent command');
    });

    await test('Idle unanswered predecessor rolls to a new chat without replay or user interaction', async()=>{
        let observations=0, created=0;
        class FakeDate extends Date {static now(){return 20*60*1000;}}
        const old='https://chatgpt.com/c/old';
        const view={href:old,busy:false,conversationHasTurns:true,
            latestTurnRole:'user',latestUserTurnKey:'old-user',latestUserText:'old unanswered',
            userCount:1,assistantCount:0,latestAssistantHasContent:false,
            latestAssistantSignature:'',errorText:null,composerExists:true,
            composerText:'',conversationLengthLimit:false};
        const tabs=new Map([[33,{id:33,url:old,windowId:4}]]);
        const ctx=makeContext({
            Date:FakeDate,isRunning:true,
            resolveTargetTab:async()=>tabs.get(33),
            inspectConversation:async()=>{observations++;return {...view};},
            persistState:async()=>true,notifyPopup:()=>{},sleep:async()=>{},
            chrome:{tabs:{
                get:async id=>tabs.get(id)||null,
                create:async opts=>{
                    assert.equal(opts.active,true);
                    assert.equal(opts.url,'https://chatgpt.com/');
                    created++;const tab={id:44,url:'https://chatgpt.com/'};
                    tabs.set(44,tab);return tab;
                }
            }}
        });
        evaluate(ctx,
            between('async function stageConversationLengthRollover(',
                'const READY_BUSY_UNCHANGED_ROLLOVER_MS'),
            waitSafe);
        const state={status:'RUNNING',phase:'READY',runEpoch:'owner',
            tabId:33,targetUrl:old,readyWaitStartedAt:1,sendAttempt:0,
            queue:['new untouched command'],currentMessage:null,
            submittedUserTurnCommitted:false,submittedUserTurnKey:null};
        const result=await ctx.waitForSafeSubmissionWindow(state);
        assert.equal(result.kind,'PRE_SEND_IDLE_ROLLOVER');
        assert.equal(observations,2);
        assert.equal(created,0,'staging cannot create a tab before durable intent');
        assert.equal(state.conversationRollover.reason,'PRE_SEND_UNVERIFIED_IDLE');
        assert.deepEqual([...state.queue],['new untouched command']);
        assert.equal(await ctx.completeConversationLengthRollover(state),true);
        assert.equal(observations,4,'creator must independently recheck twice');
        assert.equal(created,1);
        assert.equal(state.tabId,44);
        assert.equal(state.targetUrl,'https://chatgpt.com/');
        assert.deepEqual([...state.queue],['new untouched command']);
        assert.equal(state.submittedUserTurnCommitted,false);
    });

    await test('Idle rollover rejects changed user turn and never creates a tab',async()=>{
        let observations=0,created=0,sleeps=0;
        class FakeDate extends Date {static now(){return 20*60*1000;}}
        const old='https://chatgpt.com/c/old';
        const view={href:old,busy:false,conversationHasTurns:true,
            latestTurnRole:'user',latestUserTurnKey:'old-user',latestUserText:'old unanswered',
            userCount:1,assistantCount:0,latestAssistantHasContent:false,
            latestAssistantSignature:'',errorText:null,composerExists:true,
            composerText:'',conversationLengthLimit:false};
        const ctx=makeContext({
            Date:FakeDate,isRunning:true,resolveTargetTab:async()=>({id:33,url:old}),
            inspectConversation:async()=>{
                observations++;return {...view,
                    latestUserText:observations===2?'different turn':view.latestUserText};
            },
            persistState:async()=>true,
            sleep:async()=>{if(++sleeps>=2)throw Error('finish negative probe');},
            chrome:{tabs:{get:async()=>({id:33,url:old}),
                create:async()=>{created++;throw Error('unsafe tab');}}}
        });
        evaluate(ctx,waitSafe);
        const state={status:'RUNNING',phase:'READY',runEpoch:'owner',
            tabId:33,targetUrl:old,readyWaitStartedAt:1,sendAttempt:0,
            queue:['untouched'],currentMessage:null};
        await assert.rejects(ctx.waitForSafeSubmissionWindow(state),
            /finish negative probe/);
        assert.equal(observations,2);
        assert.equal(created,0);
        assert.equal(state.conversationRollover,undefined);
        assert.deepEqual([...state.queue],['untouched']);
    });

    await test('Staged idle rollover cancels when the original assistant response appears',async()=>{
        let created=0;
        const old='https://chatgpt.com/c/old';
        const view={href:old,busy:false,conversationHasTurns:true,
            latestTurnRole:'assistant',latestUserTurnKey:'old-user',
            latestUserText:'old unanswered',userCount:1,assistantCount:1,
            latestAssistantHasContent:true,errorText:null,
            composerExists:true,composerText:'',conversationLengthLimit:false};
        const ctx=makeContext({
            persistState:async()=>true,notifyPopup:()=>{},sleep:async()=>{},
            inspectConversation:async()=>({...view}),
            chrome:{tabs:{
                get:async()=>({id:33,url:old}),
                create:async()=>{created++;throw Error('outdated rollover');}
            }}
        });
        evaluate(ctx,
            between('async function stageConversationLengthRollover(',
                'const READY_BUSY_UNCHANGED_ROLLOVER_MS'),waitSafe);
        const state={status:'RUNNING',phase:'READY',runEpoch:'owner',
            tabId:33,targetUrl:old,sendAttempt:0,queue:['untouched'],
            currentMessage:null,conversationRollover:{
                runEpoch:'owner',reason:'PRE_SEND_UNVERIFIED_IDLE',
                idleTurnFingerprint:'stale-fingerprint',sourceTabId:33,
                sourceUrl:old,requestedAt:Date.now(),newTabId:null
            }};
        assert.equal(await ctx.completeConversationLengthRollover(state),true);
        assert.equal(state.conversationRollover,null);
        assert.equal(created,0);
        assert.deepEqual([...state.queue],['untouched']);
    });

    await test('Changing post-Send errors time out once without replay and qualify fresh chat',async()=>{
        let observations=0,created=0;
        class FakeDate extends Date{static now(){return 50*60*1000;}}
        const old='https://chatgpt.com/c/old';
        const tabs=new Map([[33,{id:33,url:old,windowId:4}]]);
        const ctx=makeContext({
            Date:FakeDate,isRunning:true,notifyPopup:()=>{},sleep:async()=>{},
            resolveTargetTab:async()=>tabs.get(33),
            observeResponse:async()=>{observations++;return {
                href:old,busy:false,foreignUserTurn:false,
                ownedTurnExists:true,ownedTurnIsLatest:true,hasContent:false,
                errorText:'changing-error-'+observations};},
            inspectConversation:async()=>({
                href:old,busy:false,foreignUserTurn:false,
                composerExists:true,composerText:'',errorText:'current-error',
                latestAssistantHasContent:false}),
            persistState:async()=>true,
            chrome:{tabs:{
                get:async id=>tabs.get(id)||null,
                create:async opts=>{
                    assert.equal(opts.active,true);
                    created++;
                    const tab={id:44,url:'https://chatgpt.com/'};
                    tabs.set(44,tab);return tab;
                }
            }}
        });
        evaluate(ctx,
            between('async function stageConversationLengthRollover(',
                'const READY_BUSY_UNCHANGED_ROLLOVER_MS'),waitSafe,waitResponse);
        const state={status:'RUNNING',phase:'WAITING',runEpoch:'r',tabId:33,
            targetUrl:old,queue:['submitted','next untouched'],
            currentMessage:'submitted',submittedUserTurnCommitted:true,
            responseStartedAt:1,errorTextBefore:'old-error',
            unresolvedSubmissions:[]};
        await ctx.waitForResponse(state);
        assert.equal(observations,2,'one fresh timeout confirmation only');
        assert.deepEqual([...state.queue],['next untouched']);
        assert.equal(state.unresolvedSubmissions.length,1);
        assert.equal(state.unresolvedSubmissions[0].kind,'RESPONSE_UNSTABLE_ERROR_TIMEOUT');
        assert.equal(state.unresolvedSubmissions[0].replayAllowed,false);
        assert.equal(state.conversationRollover.reason,'RESPONSE_UNSTABLE_ERROR_TIMEOUT');
        assert.equal(created,0);
        assert.equal(await ctx.completeConversationLengthRollover(state),true);
        assert.equal(created,1);
        assert.equal(state.tabId,44);
        assert.deepEqual([...state.queue],['next untouched']);
    });

    await test('Changing pre-Send errors stage one new-chat intent with two independent checks',async()=>{
        let observations=0,created=0;
        class FakeDate extends Date{static now(){return 20*60*1000;}}
        const old='https://chatgpt.com/c/old';
        const tabs=new Map([[33,{id:33,url:old,windowId:4}]]);
        const view={href:old,busy:false,conversationHasTurns:true,
            latestTurnRole:'user',latestUserTurnKey:'same',latestUserText:'old prompt',
            userCount:1,assistantCount:0,latestAssistantHasContent:false,
            latestAssistantSignature:'',composerExists:true,composerText:'',
            conversationLengthLimit:false};
        const ctx=makeContext({
            Date:FakeDate,isRunning:true,notifyPopup:()=>{},sleep:async()=>{},
            resolveTargetTab:async()=>tabs.get(33),
            inspectConversation:async()=>{
                observations++;return {...view,errorText:'error-'+observations};
            },
            persistState:async()=>true,
            chrome:{tabs:{
                get:async id=>tabs.get(id)||null,
                create:async opts=>{
                    assert.equal(opts.active,true);
                    created++;const tab={id:44,url:'https://chatgpt.com/'};
                    tabs.set(44,tab);return tab;
                }
            }}
        });
        evaluate(ctx,
            between('async function stageConversationLengthRollover(',
                'const READY_BUSY_UNCHANGED_ROLLOVER_MS'),waitSafe);
        const state={status:'RUNNING',phase:'READY',runEpoch:'r',tabId:33,
            targetUrl:old,readyWaitStartedAt:1,sendAttempt:0,
            queue:['untouched prompt'],currentMessage:null,
            submittedUserTurnCommitted:false,submittedUserTurnKey:null};
        assert.equal((await ctx.waitForSafeSubmissionWindow(state)).kind,
            'PRE_SEND_UNSTABLE_ERROR_ROLLOVER');
        assert.equal(observations,2);
        assert.equal(state.conversationRollover.reason,'PRE_SEND_UNSTABLE_ERROR');
        assert.equal(created,0);
        assert.equal(await ctx.completeConversationLengthRollover(state),true);
        assert.equal(observations,4);
        assert.equal(created,1);
        assert.deepEqual([...state.queue],['untouched prompt']);
        assert.equal(state.tabId,44);
    });

    await test('Changing error rollover rejects changed chat and cannot authorize a new tab',async()=>{
        let created=0,reads=0;
        const old='https://chatgpt.com/c/old';
        const ctx=makeContext({
            // In this case use the real rollover owner's exact-name,
            // exclusive browser Web Lock; no bypass or unlocked fallback.
            navigator:{locks:{request:async(name,options,callback)=>{
                assert.equal(name,'skipeon-tab-recovery-v1');
                assert.equal(options?.mode,'exclusive');
                return callback({name,mode:'exclusive'});
            }}},
            persistState:async()=>true,notifyPopup:()=>{},sleep:async()=>{},
            inspectConversation:async()=>{
                reads++;return {
                    href:old,busy:false,foreignUserTurn:false,
                    latestTurnRole:'user',latestUserTurnKey:reads===2?'changed':'same',
                    latestUserText:reads===2?'other':'original',
                    userCount:1,assistantCount:0,latestAssistantSignature:'',
                    composerExists:true,composerText:'',latestAssistantHasContent:false,
                    errorText:'changing-error',conversationLengthLimit:false
                };
            },
            chrome:{tabs:{
                get:async()=>({id:33,url:old}),
                create:async()=>{created++;throw Error('unsafe new tab');}
            }}
        });
        evaluate(ctx,
            between('async function stageConversationLengthRollover(',
                'const READY_BUSY_UNCHANGED_ROLLOVER_MS'),waitSafe);
        const state={status:'RUNNING',phase:'READY',runEpoch:'r',tabId:33,
            targetUrl:old,queue:['next untouched'],sendAttempt:0,currentMessage:null,
            conversationRollover:{runEpoch:'r',
                reason:'PRE_SEND_UNSTABLE_ERROR',sourceTabId:33,sourceUrl:old,
                idleTurnFingerprint:'intentionally-stale',idleViewFingerprint:'stale',
                requestedAt:Date.now(),newTabId:null}};
        assert.equal(await ctx.completeConversationLengthRollover(state),false);
        assert.equal(reads,2);
        assert.equal(created,0);
        assert.equal(state.conversationRollover.reason,'PRE_SEND_UNSTABLE_ERROR');
        assert.deepEqual([...state.queue],['next untouched']);
    });

    await test('Changing finished assistant cannot trap READY forever',async()=>{
        let created=0,reads=0;
        class FakeDate extends Date{static now(){return 20*60*1000;}}
        const old='https://chatgpt.com/c/old';
        const view={href:old,busy:false,conversationHasTurns:true,
            userCount:1,latestUserTurnKey:'prior',latestUserText:'earlier prompt',
            assistantCount:1,latestAssistantHasContent:true,
            latestAssistantSignature:'moving DOM',
            composerExists:true,composerText:'',errorText:null,
            conversationLengthLimit:false};
        const tabs=new Map([[33,{id:33,url:old,windowId:4}]]);
        const ctx=makeContext({Date:FakeDate,isRunning:true,
            sleep:async()=>{},notifyPopup:()=>{},persistState:async()=>true,
            resolveTargetTab:async()=>tabs.get(33),
            inspectConversation:async()=>{reads++;return {...view};},
            chrome:{tabs:{get:async id=>tabs.get(id),
                create:async()=>{created++;const t={id:44,url:'https://chatgpt.com/'};
                    tabs.set(44,t);return t;}}}});
        evaluate(ctx,between('async function stageConversationLengthRollover(',
            'const READY_BUSY_UNCHANGED_ROLLOVER_MS'),waitSafe);
        const state={status:'RUNNING',phase:'READY',runEpoch:'r',
            tabId:33,targetUrl:old,readyWaitStartedAt:1,
            readyStableSignature:'ASSISTANT::older reply',
            queue:['untouched'],sendAttempt:0};
        const result=await ctx.waitForSafeSubmissionWindow(state);
        assert.equal(result.kind,'PRE_SEND_UNSTABLE_ASSISTANT_ROLLOVER');
        assert.equal(reads,2);
        assert.equal(created,0);
        assert.equal(await ctx.completeConversationLengthRollover(state),true);
        assert.equal(reads,4);
        assert.equal(created,1);
        assert.deepEqual([...state.queue],['untouched']);
        assert.equal(state.sendAttempt,0);
    });

    await test('Unstable assistant cannot roll over changed user or committed Send',async()=>{
        let writes=0,reads=0;
        class FakeDate extends Date{static now(){return 20*60*1000;}}
        const old='https://chatgpt.com/c/old';
        const ctx=makeContext({Date:FakeDate,sleep:async()=>{},
            persistState:async()=>{writes++;return true;},
            inspectConversation:async()=>{reads++;return {
                href:old,busy:false,userCount:1,
                latestUserTurnKey:'foreign',latestUserText:'other user prompt',
                latestAssistantHasContent:true,composerExists:true,
                composerText:'',errorText:null,conversationLengthLimit:false};},
            chrome:{tabs:{get:async()=>({id:33,url:old})}}});
        evaluate(ctx,waitSafe);
        const state={status:'RUNNING',phase:'READY',runEpoch:'r',
            tabId:33,targetUrl:old,readyWaitStartedAt:1,
            queue:['untouched'],sendAttempt:0};
        const first={href:old,busy:false,userCount:1,
            latestUserTurnKey:'original',latestUserText:'earlier user prompt',
            latestAssistantHasContent:true,composerExists:true,
            composerText:'',errorText:null,conversationLengthLimit:false};
        assert.equal(await ctx.recordUnstableReadyAssistantObservation(state,first),false);
        assert.equal(reads,1);
        state.submittedUserTurnCommitted=true;
        assert.equal(await ctx.recordUnstableReadyAssistantObservation(state,first),false);
        assert.equal(writes,0);
        assert.deepEqual([...state.queue],['untouched']);
    });

    await test('Closed in-flight first-Send tab is archived without any duplicate Send',async()=>{
        class FakeDate extends Date {static now(){return 200000;}}
        let writes=0,creates=0;
        const ctx=makeContext({Date:FakeDate,sleep:async()=>{},
            persistState:async()=>{writes++;return true;},notifyPopup:()=>{},
            chrome:{tabs:{
                get:async()=>{throw Error('No tab with id: 77');},
                query:async()=>[],
                create:async()=>{creates++;throw Error('no tab before durable archive');}
            }}});
        evaluate(ctx);
        const state={status:'RUNNING',phase:'WAITING',runEpoch:'r',
            queue:['sent','untouched'],currentMessage:'sent',tabId:77,
            targetUrl:'https://chatgpt.com/',responseStartedAt:1000,
            submittedUserTurnCommitted:true,sendAttempt:1,
            unresolvedSubmissions:[],repeatContinuously:false};
        assert.equal(await ctx.recoverVanishedInFlightNewChat(state),true);
        assert.deepEqual([...state.queue],['untouched']);
        assert.equal(state.unresolvedSubmissions.length,1);
        assert.equal(state.unresolvedSubmissions[0].replayAllowed,false);
        assert.equal(state.unresolvedSubmissions[0].possibleSubmission,true);
        assert.equal(state.conversationRollover.reason,'IN_FLIGHT_NEW_CHAT_TAB_CLOSED');
        assert.equal(creates,0);
        assert.equal(writes,1);
    });

    await test('Closed first-Send recovery refuses transient or unqualified tab loss',async()=>{
        class FakeDate extends Date {static now(){return 200000;}}
        for(const scenario of ['transient','inventory','young','api-fault']) {
            let reads=0,writes=0;
            const ctx=makeContext({Date:FakeDate,sleep:async()=>{},
                persistState:async()=>{writes++;return true;},
                notifyPopup:()=>{},chrome:{tabs:{
                    get:async()=>{
                        reads++;
                        if(scenario==='transient' && reads===2)
                            return {id:77,url:'https://chatgpt.com/'};
                        if(scenario==='api-fault')
                            throw Error('Chrome API disconnected');
                        throw Error('No tab with id: 77');
                    },
                    query:async()=>scenario==='inventory'?[{id:77}]:[]
                }}});
            evaluate(ctx);
            const state={status:'RUNNING',phase:'WAITING',runEpoch:'r',
                queue:['sent','untouched'],currentMessage:'sent',tabId:77,
                targetUrl:'https://chatgpt.com/',
                responseStartedAt:scenario==='young'?190000:1000,
                submittedUserTurnCommitted:true,sendAttempt:1,
                unresolvedSubmissions:[],repeatContinuously:false};
            assert.equal(await ctx.recoverVanishedInFlightNewChat(state),false);
            assert.deepEqual([...state.queue],['sent','untouched']);
            assert.equal(writes,0);
        }
    });

    await test('Closed first-Send archive permits exactly one safe successor tab',async()=>{
        let creates=0;
        const ctx=makeContext({sleep:async()=>{},
            persistState:async()=>true,notifyPopup:()=>{},
            chrome:{tabs:{
                get:async id=>{
                    if(id===77)throw Error('No tab with id: 77');
                    return {id,url:'https://chatgpt.com/',windowId:5};
                },
                query:async()=>[],
                create:async()=>{creates++;return {id:88,url:'https://chatgpt.com/'};}
            }}});
        evaluate(ctx,between('async function stageConversationLengthRollover(',
            'const READY_BUSY_UNCHANGED_ROLLOVER_MS'));
        const state={status:'RUNNING',phase:'READY',runEpoch:'r',
            queue:['untouched'],tabId:77,targetUrl:'https://chatgpt.com/',
            currentMessage:null,sendAttempt:0,submittedUserTurnCommitted:false,
            conversationRollover:{runEpoch:'r',sourceTabId:77,
                sourceUrl:'https://chatgpt.com/',
                reason:'IN_FLIGHT_NEW_CHAT_TAB_CLOSED',
                requestedAt:100000,newTabId:null},
            unresolvedSubmissions:[{runEpoch:'r',message:'possibly sent',
                kind:'IN_FLIGHT_NEW_CHAT_TAB_CLOSED',possibleSubmission:true,
                replayAllowed:false,recordedAt:99999}]};
        assert.equal(await ctx.completeConversationLengthRollover(state),true);
        assert.equal(creates,1);
        assert.equal(state.tabId,88);
        assert.equal(state.conversationRollover,null);
        assert.deepEqual([...state.queue],['untouched']);
    });

    await test('Closed first-Send rollover rejects forged or foreign archive evidence',async()=>{
        let creates=0;
        const ctx=makeContext({sleep:async()=>{},
            persistState:async()=>true,notifyPopup:()=>{},
            chrome:{tabs:{
                get:async()=>{throw Error('No tab with id: 77');},
                query:async()=>[],
                create:async()=>{creates++;return {id:88,url:'https://chatgpt.com/'};}
            }}});
        evaluate(ctx,between('async function stageConversationLengthRollover(',
            'const READY_BUSY_UNCHANGED_ROLLOVER_MS'));
        const state={status:'RUNNING',phase:'READY',runEpoch:'r',
            queue:['untouched'],tabId:77,targetUrl:'https://chatgpt.com/',
            currentMessage:null,sendAttempt:0,submittedUserTurnCommitted:false,
            conversationRollover:{runEpoch:'r',sourceTabId:77,
                sourceUrl:'https://chatgpt.com/',
                reason:'IN_FLIGHT_NEW_CHAT_TAB_CLOSED',
                requestedAt:100000,newTabId:null},
            unresolvedSubmissions:[{runEpoch:'foreign',message:'possibly sent',
                kind:'IN_FLIGHT_NEW_CHAT_TAB_CLOSED',possibleSubmission:true,
                replayAllowed:false,recordedAt:100000}]};
        assert.equal(await ctx.completeConversationLengthRollover(state),false);
        assert.equal(creates,0);
    });

    await test('Untouched prompt rebuilds READY after its empty new-chat tab closes',async()=>{
        let writes=0;
        const ctx=makeContext({sleep:async()=>{},
            persistState:async()=>{writes++;return true;},notifyPopup:()=>{},
            chrome:{tabs:{
                get:async()=>{throw Error('No tab with id: 77');},
                query:async()=>[]
            }}});
        evaluate(ctx);
        const state={status:'RUNNING',phase:'SUBMITTING',runEpoch:'r',
            currentMessage:'untouched',queue:['untouched','next'],
            tabId:77,targetUrl:'https://chatgpt.com/',
            sendAttempt:0,unresolvedSubmissions:[],repeatContinuously:false};
        assert.equal(await ctx.recoverVanishedInFlightNewChat(state),true);
        assert.equal(state.phase,'READY');
        assert.equal(state.currentMessage,null);
        assert.deepEqual([...state.queue],['untouched','next']);
        assert.equal(state.unresolvedSubmissions.length,0);
        assert.equal(writes,1);
    });

    await test('Anonymous root URL cannot rebind a lost tab to an unrelated chat',async()=>{
        const ctx=makeContext({chrome:{tabs:{query:async()=>[
            {id:99,windowId:8,status:'complete',incognito:false,url:'https://chatgpt.com/'},
            {id:102,windowId:8,status:'complete',incognito:false,url:'https://chatgpt.com/c/known'}
        ]}}});
        evaluate(ctx,between('async function findTargetChatTab(',
            'async function reconcileTargetTabBindingFromStorage('));
        assert.equal(await ctx.findTargetChatTab({
            targetUrl:'https://chatgpt.com/',tabId:77}),null);
        const exact=await ctx.findTargetChatTab({
            targetUrl:'https://chatgpt.com/c/known',tabId:102});
        assert.equal(exact.id,102);
    });

    await test('Unsent root tab recovery creates own chat despite unrelated root tabs',async()=>{
        let created=0,writes=0;
        const state={status:'RUNNING',phase:'READY',runEpoch:'r',
            currentMessage:null,queue:['untouched'],tabId:77,
            targetUrl:'https://chatgpt.com/',sendAttempt:0,
            submittedUserTurnCommitted:false};
        const ctx=makeContext({lockedTabId:null,
            findTargetChatTab:async()=>null,
            persistState:async()=>{writes++;return true;},
            chrome:{
                storage:{local:{get:async()=>({
                    automationState:state,automationUserStop:false,
                    automationRunEpoch:'r'
                })}},
                tabs:{
                    get:async id=>{
                        if(id===77)throw Error('No tab with id: 77');
                        return {id,url:'https://chatgpt.com/'};
                    },
                    query:async()=>[{id:99,url:'https://chatgpt.com/'}],
                    create:async()=>{created++;return {id:88,url:'https://chatgpt.com/'};}
                }
            }});
        evaluate(ctx,resolveTab);
        const tab=await ctx.resolveTargetTab(state);
        assert.equal(tab.id,88);
        assert.equal(state.tabId,88);
        assert.equal(created,1);
        assert.equal(writes,1);
    });

    const failures=checks.filter(x=>!x.ok);
    console.log('REGRESSION RESULTS: ' + (checks.length-failures.length) + '/' + checks.length + ' passed');
    if(failures.length) process.exitCode=1;
})();
