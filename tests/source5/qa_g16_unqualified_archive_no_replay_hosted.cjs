'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {webcrypto,createHash}=require('node:crypto');
const {TextEncoder}=require('node:util');

const source = fs.readFileSync(path.join(__dirname, '..', '..', 'application', 'background.js'), 'utf8').replace(/\r\n/g, '\n');
assert.equal(createHash('sha256').update(source).digest('hex').toUpperCase(),
 '96AA1AF46B48A4AC010C66184DE90DB6FA69E5BE6BAFB758530F1DADDDFACFAC');
const safetyLane=process.argv[2];
assert(['PRIMARY','IDENTICAL'].includes(safetyLane));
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
            assert.equal(name, 'skipeon-canonical-storage-v1');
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
    vm.runInContext(between('async function withPageReadDeadline(', 'async function lightweightTabReadiness('), context);

    // Current literal source imports only: no synthetic acceptances.
    vm.runInContext(between('function classifyRecoveredQueuePhase(',
        '// The queue is autonomous:'),context);
    vm.runInContext(between('function sameDurableSerializedOwners(',
        '\n}\n')+'\n}',context);
    vm.runInContext(between('async function exactReadyPostwriteOwner(',
        '/** @param {SkipeonTabOwnerState & {'),context);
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
    return context;
}
function evaluate(context, ...fragments) {
    // Test-only exact-current-source dependency; no mock or weakened native checks.
    // Historical VM source extraction omitted the canonical ACK diagnostic helper
    // and would throw ReferenceError when full owner context admits read-only hold.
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
    // Legacy injected-DOM tests were written before the locked target was
    // passed as an explicit argument. Supply the fixture's own URL, without
    // overriding any explicit target. New negative-navigation tests invoke
    // the real function using __strictSubmitTarget.
    if (typeof context.clickOrConfirmSubmission === 'function' &&
        !context.__strictSubmitTarget) {
        const realSubmit = context.clickOrConfirmSubmission;
        context.clickOrConfirmSubmission = (state, options) =>
            realSubmit(state.targetUrl ? state : {
                ...state, targetUrl: context.location && context.location.href
            }, options);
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


(async()=>{
    const cases=[
      ['missing durable run epoch',s=>{delete s.runEpoch;},'UNCERTAIN_CLICK_TIMEOUT'],
      ['stopped worker state',s=>{s.status='STOPPED';},'UNCERTAIN_CLICK_TIMEOUT'],
      ['empty queued prefix',s=>{s.queue=[];},'UNCERTAIN_CLICK_TIMEOUT'],
      ['known possible Send held without proof',s=>{s.acknowledgementReviewHold=true;},'UNCERTAIN_CLICK_TIMEOUT'],
      ['safety hold with missing witness',s=>{s.acknowledgementReviewHold=true;s.safetyHold={kind:'POSSIBLE_SEND'};},'UNCERTAIN_CLICK_TIMEOUT'],
      ['foreign user turn with no physical turn proof',s=>{s.acknowledgementReviewHold=true;},'UNRELATED_USER_TURN'],
      ['unbound response provenance with no physical witness',s=>{s.acknowledgementReviewHold=true;},'UNBOUND_RESPONSE_PROVENANCE'],
      ['stale provisional archival intent',s=>{s.acknowledgementReviewHold=true;s.archivalProvisionalIntent={schema:'ARCHIVE_SOURCE_PROVISIONAL_V1',runEpoch:'other'};},'UNCERTAIN_CLICK_TIMEOUT'],
      ['already archived possible Send prohibits second retirement',s=>{s.acknowledgementReviewHold=true;s.archiveSourceGuard={schema:'ARCHIVE_SOURCE_PRE_SEND_GUARD_V1'};},'UNCERTAIN_CLICK_TIMEOUT'],
      ['forged idle proof without distinct successor',s=>{s.acknowledgementReviewHold=true;},'UNCERTAIN_CLICK_TIMEOUT',
       {schema:'TWO_STABLE_EXPIRED_IDLE_NO_NEW_USER_TURN_V1',twoStableObservations:true,noDurableDispatchReceipt:true,
       noPositiveSubmissionEvidence:true,runEpoch:'owned',tabId:33,target:'https://chatgpt.com/c/a',
       clickLatchedAt:12345,sourceUserCount:0,sourceUserKeys:'[]',documentId:'forged-doc',stableIdle:true,assistantCount:0}],
    ];
    let pass=0;
    for(const [name,mutate,kind,forgedIdleProof] of cases){
      let writes=0,clicks=0,notices=0;
      const ctx=makeContext({
        isRunning:true,
        persistState:async()=>{writes++;throw Error('STORAGE_SHOULD_NOT_BE_TOUCHED');},
        clickOrConfirmSubmission:async()=>{clicks++;throw Error('REPLAY_FORBIDDEN');},
        notifyPopup:()=>{notices++;},
        clearRecovery:()=>{}
      });
      evaluate(ctx,between('async function deferUnconfirmedSubmission(','async function reconcileOrSubmit('));
      const state={status:'RUNNING',phase:'SUBMITTING',runEpoch:'owned',tabId:33,
        targetUrl:'https://chatgpt.com/c/a',queue:['possibly sent','next'],currentMessage:'possibly sent',
        submissionClickLatchedAt:12345,sendAttempt:1,userCountBefore:0,userTurnKeysBefore:[],
        assistantCountBefore:0,unresolvedSubmissions:[{kind:'prior',message:'earlier',replayAllowed:false}]};
      mutate(state);
      const before=JSON.stringify(state);
      const result=await ctx.deferUnconfirmedSubmission(state,kind,'unqualified physical proof',null,null,forgedIdleProof||null);
      assert.equal(result,false,'must deny unproven archive: '+name);
      assert.equal(writes,0,'no durable attempt without qualification: '+name);
      assert.equal(clicks,0,'never replay: '+name);
      assert.equal(notices,0,'no false UI acceptance: '+name);
      assert.equal(JSON.stringify(state),before,'queue, latch and evidence preserved: '+name);
      pass++;console.log('PASS '+name);
    }
    console.log(JSON.stringify({schema:'skipeon-production-source-exact-unqualified-possible-send-no-retirement-v1',total:pass,passed:pass,
      sourceSHA256:createHash('sha256').update(source).digest('hex').toUpperCase(),physicalSends:0,installedWrites:0,releaseAuthority:false}));
})().catch(e=>{console.error(e);process.exitCode=1});
