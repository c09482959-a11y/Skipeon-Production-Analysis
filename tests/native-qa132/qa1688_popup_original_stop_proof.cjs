'use strict';
const fs=require('node:fs'),path=require('node:path'),
 cp=require('node:child_process'),crypto=require('node:crypto');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex').toUpperCase();
const previous=cp.execFileSync('git',[
 'show','774d9eeb3b22028ca84456582ad93a89d322bd67:application/popup.js'
],{cwd:root,windowsHide:true,timeout:20000,maxBuffer:2*1024*1024});
const candidate=fs.readFileSync(path.join(root,'application/popup.js'));
const beforeSHA='588F108DB4F5F087C9DF92E4B2EE6C0046D871D11C80054CD9B167DB2B7D7A62',
 afterSHA='DE398BA9E5A62F2D794A392063CC881CAD006A8CFE4A4D967BC41C30CCE21305';
assert.equal(sha(previous),beforeSHA,'Frozen QA1680 popup parent changed');
assert.equal(sha(candidate),afterSHA,'Exact QA1688 popup source mismatch');
// Independently prove every QA1688 popup-only source edit against the
// exact immutable QA1687 parent. The original QA1680-to-QA1687 source
// approval and all 13 Stop + nine queue assertions below remain intact.
const qa1687=cp.execFileSync('git',[
 'show','d38d0bafdd079450c0f7e86db7232ee40247ee2f:application/popup.js'
],{cwd:root,windowsHide:true,timeout:20000,maxBuffer:2*1024*1024});
assert.equal(sha(qa1687),'45DE176071F56595D42843ABF9FD51DBA99AF5C2BE98DFEAD5480E63C80E206D');
const approvedQA1688Edits=[{"newStart":223,"before":[],"after":["    /** @param {PopupInitialDurableState|null|undefined} state */"]},{"newStart":241,"before":[],"after":["    /** @param {PopupInitialDurableState|null|undefined} state */"]},{"newStart":248,"before":[],"after":["            typeof state.phase === 'string' &&"]},{"newStart":252,"before":["        const last=current && stages.test(r.stage)"],"after":["        const last=current && typeof r.stage === 'string' && stages.test(r.stage)"]},{"newStart":259,"before":[],"after":["            typeof w.count === 'number' &&"]},{"newStart":266,"before":["             'FORM_VALIDATION_BLOCKED'].includes(w.kind);"],"after":["             'FORM_VALIDATION_BLOCKED'].includes(typeof w.kind === 'string' ? w.kind : '');"]},{"newStart":314,"before":[],"after":["    /** @param {PopupInitialDurableState} state @param {number} sourceCount */"]},{"newStart":391,"before":[],"after":["     *   conversationRollover?:unknown,","     *   runEpoch?:string, cyclesCompleted?:number,","     *   verifiedCyclesCompleted?:number, currentMessage?:string,","     *   sendAttempt?:number, submissionAcceptanceMode?:string,","     *   automaticUnknownFirstSendSuccessors?:number,","     *   safetyHold?:{kind?:string,runEpoch?:string}|null,","     *   preSendStage?:{runEpoch?:string,sourceTabId?:number,kind?:string}|null,","     *   lastSendPipelineReceipt?:{runEpoch?:string,tabId?:number,attempt?:number,stage?:string}|null,","     *   preClickFailureWitness?:{runEpoch?:string,sourceTabId?:number,","     *     sendAttempt?:number,count?:number,promptChars?:number,kind?:string}|null,"]},{"newStart":414,"before":[],"after":["    /**","     * Untrusted Chrome storage snapshots are for read-only popup display.","     * This structural check grants neither Send nor Stop-release authority.","     * @param {unknown} value","     * @returns {PopupInitialDurableState|null}","     */","    function parsePopupState(value) {","        if (!value || typeof value !== 'object' || Array.isArray(value))","            return null;","        return /** @type {PopupInitialDurableState} */ (value);","    }"]},{"newStart":440,"before":[],"after":["                typeof data.selectedSequence === 'string' &&"]},{"newStart":607,"before":["                const hasEditableDraft = isSafePromptArray(data.messages);","                messages = hasEditableDraft","                    ? [...data.messages] : [...(validSavedSequence(selected) || [])];"],"after":["                const editableDraft = isSafePromptArray(data.messages)","                    ? [...data.messages] : null;","                const hasEditableDraft = editableDraft !== null;","                messages = editableDraft !== null","                    ? editableDraft : [...(validSavedSequence(selected) || [])];"]},{"newStart":797,"before":["                if (data.automationState &&","                    Array.isArray(data.automationState.queue)) {","                    messages = originalSequence(data.automationState, messages);"],"after":["                const durableState = parsePopupState(data.automationState);","                if (durableState && Array.isArray(durableState.queue)) {","                    messages = originalSequence(durableState, messages);"]},{"newStart":1028,"before":["                if (saved.automationState &&","                    Array.isArray(saved.automationState.queue)) {","                    messages = originalSequence(saved.automationState, messages);"],"after":["                const durableState = parsePopupState(saved.automationState);","                if (durableState && Array.isArray(durableState.queue)) {","                    messages = originalSequence(durableState, messages);"]},{"newStart":1051,"before":[],"after":["                const latestState = parsePopupState(latest.automationState);"]},{"newStart":1054,"before":["                    latest.automationState &&","                    latest.automationState.status === 'RUNNING';"],"after":["                    latestState?.status === 'RUNNING';"]},{"newStart":1056,"before":["                const state = /** @type {PopupInitialDurableState|null} */","                    (latest.automationState);"],"after":["                const state = latestState;"]},{"newStart":1174,"before":["                        saved.automationState?.status === 'RUNNING') {"],"after":["                        parsePopupState(saved.automationState)?.status === 'RUNNING') {"]},{"newStart":1249,"before":["            if (state.isRunning === true || state.automationState?.status === 'RUNNING')"],"after":["            if (state.isRunning === true || parsePopupState(state.automationState)?.status === 'RUNNING')"]},{"newStart":1313,"before":[],"after":["    /** @param {unknown} [selectedName] @param {boolean} [loadSequence] */"]},{"newStart":1334,"before":[],"after":["            typeof selectedName === 'string' &&"]},{"newStart":1364,"before":["            const state = stored.automationState;"],"after":["            const state = parsePopupState(stored.automationState);"]},{"newStart":1370,"before":[],"after":["                typeof state.status === 'string' &&"]}];
assert.equal(approvedQA1688Edits.length,22);
const restoredLines=candidate.toString('utf8').split('\\n');
for(const patch of [...approvedQA1688Edits].sort((a,b)=>b.newStart-a.newStart)){
 const observed=restoredLines.slice(patch.newStart,patch.newStart+patch.after.length);
 assert.deepEqual(observed,patch.after,
   'One of the exact QA1688 patch contexts was changed, removed, or relocated');
 restoredLines.splice(patch.newStart,patch.after.length,...patch.before);
}
assert.equal(restoredLines.join('\\n'),qa1687.toString('utf8'),
 'QA1688 contains an unapproved popup change beyond the reviewed JSDoc and read-only storage guards');
let reverted=qa1687.toString('utf8');
function reverse(next,prior){
 const n=reverted.split(next).length-1;
 assert.equal(n,1,'Expected exactly one approved typed source delta: '+next.slice(0,64));
 reverted=reverted.replace(next,prior);
}
reverse("     *   status?:string, phase?:string, queue?:string[],\n     *   tabId?:number,targetUrl?:string,stopPriorityIntentNonce?:string,\n",
"     *   status?:string, phase?:string, queue?:string[],\n");
reverse("const state = /** @type {PopupInitialDurableState|null} */\n                (data.automationState);",
"const state = data.automationState;");
reverse("const previous = /** @type {PopupInitialDurableState|null} */\n                    (saved.automationState);",
"const previous = saved.automationState;");
reverse("const previous = /** @type {PopupInitialDurableState|null} */\n                (data.automationState);",
"const previous = data.automationState;");
reverse("const state = /** @type {PopupInitialDurableState|null} */\n                    (latest.automationState);",
"const state = latest.automationState;");
reverse("typeof previous.status === 'string' &&\n                ['STOPPED', 'ATTENTION_REQUIRED'].includes(previous.status) &&",
"['STOPPED', 'ATTENTION_REQUIRED'].includes(previous.status) &&");
const declaration=`            // Read the Stop postimage once. Missing ownership still fails.
            const verifiedStopState = /** @type {PopupInitialDurableState|null} */
                (stored.automationState);
            const verifiedStopPriority = /** @type {{nonce?:string}|null} */
                (stored.skipeonStopPriorityIntentV1);
`;
reverse(declaration,'');
const stopStart=reverted.indexOf('            const stored = await chrome.storage.local.get([');
const stopEnd=reverted.indexOf('        } catch {',stopStart);
assert.ok(stopStart>=0&&stopEnd>stopStart);
let stop=reverted.slice(stopStart,stopEnd);
assert.equal(stop.split('verifiedStopState').length-1,10);
assert.equal(stop.split('verifiedStopPriority?.nonce').length-1,1);
stop=stop.replaceAll('verifiedStopState','stored.automationState')
 .replace('verifiedStopPriority?.nonce','stored.skipeonStopPriorityIntentV1?.nonce');
reverted=reverted.slice(0,stopStart)+stop+reverted.slice(stopEnd);
assert.equal(reverted,previous.toString('utf8'),
 'QA1688 changed runtime popup source beyond exact typed owner reads and Stop expression');
const source=candidate.toString('utf8');
const mark='if (stored.automationUserStop !== true ||';
const endMark=")\n                throw new Error('Durable STOPPED controller postimage was not verified.');";
const a=source.indexOf(mark),b=source.indexOf(endMark,a+mark.length);
assert.ok(a>=0&&b>a,'No exact durable Stop predicate');
const expression=source.slice(a+4,b);
const rejects=new Function('stored','verifiedStopState','verifiedStopPriority',
 'return Boolean('+expression+');');
const state={stopResetVersion:4,status:'STOPPED',phase:'STOPPED',queue:[],
 stopHistoricalNoReplayAnchorRequiredV1:true,
 stopHistoricalNoReplayAnchorV1:['uncertain-1'],
 stopPriorityIntentNonce:'priority-owner'};
const stored={automationUserStop:true,skipeonStoppedUncertainReceiptsV1:['uncertain-1']};
const priority={nonce:'priority-owner'};
const checks=[
 [stored,state,priority,false,'valid canonical Stop'],
 [{...stored,automationUserStop:false},state,priority,true,'revoked Stop'],
 [stored,null,priority,true,'missing stopped owner'],
 [stored,{...state,status:'RUNNING'},priority,true,'running instead of stopped'],
 [stored,{...state,phase:'READY'},priority,true,'active phase'],
 [stored,{...state,queue:null},priority,true,'missing active queue'],
 [stored,{...state,stopResetVersion:3},priority,true,'stale reset'],
 [stored,{...state,stopHistoricalNoReplayAnchorRequiredV1:false},priority,true,'missing no-replay latch'],
 [stored,{...state,stopHistoricalNoReplayAnchorV1:null},priority,true,'missing unresolved receipts'],
 [stored,{...state,stopHistoricalNoReplayAnchorV1:['wrong']},priority,true,'wrong preserved receipts'],
 [stored,state,null,true,'missing priority record'],
 [stored,state,{nonce:'wrong'},true,'wrong priority nonce'],
 [stored,{...state,stopPriorityIntentNonce:null},priority,true,'missing canonical priority']
];
for(const [disk,canonical,nonce,expected,label] of checks)
 assert.equal(rejects(disk,canonical,nonce),expected,label);
const matcher=/const pendingCount = (Array\.isArray\(initialState\.queue\)\s*\?\s*initialState\.queue\.length\s*:\s*0);/g;
const hits=[...source.matchAll(matcher)];
assert.equal(hits.length,1,'Missing safe queue count projection');
const pending=new Function('initialState','return ('+hits[0][1]+');');
const queueCases=[
 [{status:'STOPPED',sourceSequence:['saved']},0],
 [{status:'STOPPED',queue:undefined},0],
 [{status:'STOPPED',queue:null},0],
 [{status:'STOPPED',queue:'invalid'},0],
 [{status:'STOPPED',queue:[]},0],
 [{status:'STOPPED',queue:['one']},1],
 [{status:'STOPPED',queue:['one','two','three']},3],
 [{status:'ATTENTION_REQUIRED',queue:['maybe sent']},1],
 [{status:'STOPPED',queue:{length:99}},0]
];
for(const [state,expected] of queueCases)assert.equal(pending(state),expected);
const inv=JSON.parse(fs.readFileSync(path.join(root,'application/SHA256.json'),'utf8'));
assert.equal(inv.exactSourceCandidate,'QA1688');
assert.equal(inv.files['popup.js'],afterSHA);
assert.equal(inv.files['background.js'],'E301F48F3B5CCCCE6AD618818182767887DA0FE7551DA9FD946A5C9A73AABE28');
assert.equal(inv.productionCanAutoDeploy,false);
assert.equal(inv.authenticatedSendsCredited,0);
assert.equal(Object.keys(inv.files).length,14);
console.log('QA1688_EXACT_FROZEN_POPUP_STOP_OWNER_REPAIR '+JSON.stringify({
 popupSHA256:afterSHA,parentSHA256:beforeSHA,
 reversibleOnlyApprovedPopupChanges:true,stopPositive:1,stopNegative:12,
 preservedQueueNegativeChecks:queueCases.length,noRealSends:true,release:'BLOCKED'}));
