// Production popup; preserves installed extension and storage identity.
document.addEventListener('DOMContentLoaded', function () {
    // Genuine Chrome DOM constructors remain authoritative for popup
    // element typing. Synthetic qualification VMs may omit constructors;
    // those environments can supply controlled document fixture elements.
    // Real browser DOM type validation is never relaxed.
    const HTMLDivElement = globalThis.HTMLDivElement;
    const HTMLTextAreaElement = globalThis.HTMLTextAreaElement;
    const HTMLButtonElement = globalThis.HTMLButtonElement;
    const HTMLSelectElement = globalThis.HTMLSelectElement;
    const HTMLInputElement = globalThis.HTMLInputElement;
    /**
     * Verify each required control's actual DOM type before wiring handlers.
     * @template {HTMLElement} T
     * @param {string} id
     * @param {new () => T} expectedElementType
     * @returns {T}
     */
    function requirePopupElement(id, expectedElementType) {
        const element = document.getElementById(id);
        if (!element ||
            (typeof globalThis.HTMLElement === 'function' &&
                (typeof expectedElementType !== 'function' ||
                 !(element instanceof expectedElementType)))) {
            throw new Error('SKIPEON_POPUP_REQUIRED_CONTROL_INVALID: ' + id);
        }
        return /** @type {T} */ (element);
    }
    const messageList = requirePopupElement('messages-list', HTMLDivElement);
    const editorQueueCount = requirePopupElement('editor-queue-count', HTMLDivElement);
    const newMessageInput = requirePopupElement('new-message', HTMLTextAreaElement);
    const addMessageButton = requirePopupElement('add-message', HTMLButtonElement);
    const varSelect = requirePopupElement('var-select', HTMLSelectElement);
    const sendMessagesButton = requirePopupElement('send-messages', HTMLButtonElement);
    const stopAutomationButton = requirePopupElement('stop-automation', HTMLButtonElement);
    const statusIndicator = requirePopupElement('status-indicator', HTMLDivElement);
    const clearMessagesButton = requirePopupElement('clear-messages', HTMLButtonElement);
    const saveSequenceButton = requirePopupElement('save-sequence', HTMLButtonElement);
    const sequenceDropdown = requirePopupElement('sequence-dropdown', HTMLSelectElement);
    const deleteSequenceButton = requirePopupElement('delete-sequence', HTMLButtonElement);

    /** @type {string[]} */
    let messages = [];
    let queueEditorLocked = false;
    /** @type {Record<string, unknown>} */
    let savedSequences = {};
    const runModeToggle = requirePopupElement('toggle-continuous', HTMLButtonElement);
    const autoNamesToggle = requirePopupElement('toggle-auto-names', HTMLButtonElement);
    const diagnosticToggle = requirePopupElement('toggle-dev-logs', HTMLButtonElement);
    const selfRepairToggle = requirePopupElement('toggle-self-repair', HTMLButtonElement);
    const manualNameInput = requirePopupElement('manual-sequence-name', HTMLInputElement);
    const logStatus = requirePopupElement('log-action-status', HTMLDivElement);
    const selfRepairStatus = requirePopupElement('self-repair-status', HTMLDivElement);
    const logExport = requirePopupElement('export-dev-logs', HTMLButtonElement);


    let repeatContinuously = true;
    let autoGenerateNames = true;
    let detailedDiagnostics = false;
    let selfRemediationEnabled = true;
    /** @type {{phase?: string} | null} */
    let selfRepairTask = null;


    /**
     * @param {HTMLButtonElement} button
     * @param {boolean} enabled
     * @param {string} prefix
     */
    function displayToggle(button, enabled, prefix) {
        button.setAttribute('aria-checked', String(enabled));
        button.textContent = prefix + (enabled ? ': ON' : ': OFF');
    }
    function refreshOptions() {
        displayToggle(runModeToggle, repeatContinuously, 'Continuous');
        displayToggle(autoNamesToggle, autoGenerateNames, 'Auto names');
        displayToggle(diagnosticToggle, detailedDiagnostics, 'Diagnostics');
        displayToggle(selfRepairToggle, selfRemediationEnabled, 'Self-repair');
        if (selfRepairStatus) {
            /** @type {Record<string, string>} */
            const statusLabels = {
                PREPARED:'Repair request prepared; no ChatGPT Send yet.',
                TAB_CREATE_RESERVED:'Repair tab Create unverified; after the safe interval a stale pre-Send task can be rekeyed without replay.',
                TAB_CREATED:'Repair tab created; validating before Send. Stale unsent task can be safely replaced.',
                PRE_SEND_RECOVERY_EXHAUSTED:'Safe pre-Send retries exhausted; no repair Send inferred; original queue preserved.',
                SEND_RESERVED:'Repair Send unverified; not repeating.',
                PROMPT_ACKNOWLEDGED:'ChatGPT repair prompt acknowledged; verification pending.',
                SEND_OUTCOME_UNCERTAIN:'Repair Send uncertain; no replay.'
            };
            // A stored phase is untrusted data. Object prototype names are
            // not legitimate repair stages and must not become UI text.
            const repairPhase = selfRepairTask?.phase;
            const knownRepairPhase = typeof repairPhase === 'string' &&
                Object.hasOwn(statusLabels, repairPhase);
            selfRepairStatus.textContent = !selfRemediationEnabled
                ? 'Automatic repair requests disabled.'
                : (knownRepairPhase ? statusLabels[repairPhase] : null) ||
                  'Automatic repair ready; normal queue is separate.';
        }
        manualNameInput.style.display = autoGenerateNames ? 'none' : 'block';
    }
    async function refreshDiagnosticPublisher(force=false) {
        if(!detailedDiagnostics || !logStatus) return;
        try {
            const result=await chrome.runtime.sendMessage({action:'productionLiveDiagnosticStatus',force});
            if(!detailedDiagnostics) return;
            const mirror=result?.mirror;
            if(!result?.ok) throw Error('DIAGNOSTIC_STATUS_UNAVAILABLE');
            const age=Date.now()-mirror?.lastSuccessfulWriteAt;
            if(mirror?.status==='WRITTEN' && Number.isSafeInteger(mirror.lastSuccessfulWriteAt) && age>=0 && age<=30000)
                logStatus.textContent='Diagnostics ON; live file updated.';
            else if(['FILE_SETUP_REQUIRED','PERMISSION_REQUIRED','INVALID_HANDLE'].includes(mirror?.status))
                logStatus.textContent='Diagnostics ON; choose / reconnect diagnostic file.';
            else logStatus.textContent='Diagnostics ON; live file not verified as current.';
        } catch {if(detailedDiagnostics) logStatus.textContent='Diagnostics ON; publisher status unavailable.';}
    }
    // Settings belong to the next Start, not the currently executing epoch.
    void chrome.storage.local.get(['skipeonRepeatContinuously',
        'skipeonAutoGenerateNames', 'skipeonDetailedDiagnostics',
        'skipeonSelfRemediationEnabled',
        'skipeonSelfRemediationTaskV1'])
        .then(data => {
            repeatContinuously = data.skipeonRepeatContinuously !== false;
            autoGenerateNames = data.skipeonAutoGenerateNames !== false;
            detailedDiagnostics = data.skipeonDetailedDiagnostics === true;
            selfRemediationEnabled = data.skipeonSelfRemediationEnabled !== false;
            selfRepairTask = data.skipeonSelfRemediationTaskV1 || null;
            refreshOptions();
            if(detailedDiagnostics) void refreshDiagnosticPublisher(true);
        }).catch(() => { refreshOptions(); });
    refreshOptions();
    /**
     * @param {HTMLButtonElement} button
     * @param {'skipeonRepeatContinuously'|'skipeonAutoGenerateNames'|'skipeonDetailedDiagnostics'|'skipeonSelfRemediationEnabled'} key
     * @param {() => boolean} getter
     * @param {(value: boolean) => void} setter
     */
    function addToggle(button, key, getter, setter) {
        button.addEventListener('click', async () => {
            const next = !getter();
            button.disabled = true;
            try {
                // Only four literal preference keys may be written here.
                if (key === 'skipeonRepeatContinuously')
                    await chrome.storage.local.set({skipeonRepeatContinuously: next});
                else if (key === 'skipeonAutoGenerateNames')
                    await chrome.storage.local.set({skipeonAutoGenerateNames: next});
                else if (key === 'skipeonDetailedDiagnostics')
                    await chrome.storage.local.set({skipeonDetailedDiagnostics: next});
                else if (key === 'skipeonSelfRemediationEnabled')
                    await chrome.storage.local.set({skipeonSelfRemediationEnabled: next});
                else throw new Error('UNKNOWN_DEVELOPMENT_OPTION');
                setter(next);
                refreshOptions();
                if(key==='skipeonDetailedDiagnostics' && next) void refreshDiagnosticPublisher(true);
                else if(key==='skipeonDetailedDiagnostics') logStatus.textContent='Diagnostics OFF; automatic file updates stopped.';
            } catch {
                logStatus.textContent = 'Unable to save option (' + key + ').';
            } finally { button.disabled = false; }
        });
    }
    addToggle(runModeToggle, 'skipeonRepeatContinuously',
        () => repeatContinuously, v => { repeatContinuously = v; });
    addToggle(autoNamesToggle, 'skipeonAutoGenerateNames',
        () => autoGenerateNames, v => { autoGenerateNames = v; });
    addToggle(diagnosticToggle, 'skipeonDetailedDiagnostics',
        () => detailedDiagnostics, v => { detailedDiagnostics = v; });
    addToggle(selfRepairToggle, 'skipeonSelfRemediationEnabled',
        () => selfRemediationEnabled, v => { selfRemediationEnabled = v; });

    async function exportProductionDiagnosticFile() {
        const result = await chrome.runtime.sendMessage({action:'exportProductionDiagnostics'});
        if (!result || result.ok !== true || !result.report ||
            result.report.schema !== 'skipeon-production-diagnostic-v1')
            throw Error('PRODUCTION_DIAGNOSTIC_UNAVAILABLE');
        const blob = new Blob([JSON.stringify(result.report,null,2)+'\n'],{type:'application/json'});
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        try {
            link.href = url;
            link.download = 'skipeon-production-diagnostics.json';
            document.body.appendChild(link);
            link.click();
        } finally {
            link.remove();
            setTimeout(()=>URL.revokeObjectURL(url),1000);
        }
    }
    logExport.addEventListener('click', async () => {
        logExport.disabled = true;
        try {
            await exportProductionDiagnosticFile();
            logStatus.textContent = 'Diagnostic download requested. No prompts or conversation identifiers included.';
        } catch {
            logStatus.textContent = 'Production diagnostic export unavailable. No queue changes made.';
        } finally { logExport.disabled = false; }
    });
    let attentionReviewPending = false;

    // Editable saved commands and execution progress are distinct owners.
    // The queue shrinks while running; it must never be rendered as the
    // saved source or overwrite the source on Stop/Start.
    /** @param {unknown} value @returns {value is string[]} */
    function isSafePromptArray(value) {
        if (!Array.isArray(value)) return false;
        for (let index = 0; index < value.length; index++) {
            if (!Object.hasOwn(value, index) ||
                typeof value[index] !== 'string' ||
                value[index].trim().length === 0) return false;
        }
        return true;
    }

    /** @param {unknown} state
     * @param {unknown} fallback
     * @returns {string[]}
     */
    function originalSequence(state, fallback = []) {
        if (state && typeof state === 'object' && !Array.isArray(state)) {
            const source = /** @type {Record<string, unknown>} */ (state);
            if (isSafePromptArray(source.sourceSequence) &&
                source.sourceSequence.length > 0) return [...source.sourceSequence];
            if (isSafePromptArray(source.repeatSequence) &&
                source.repeatSequence.length > 0) return [...source.repeatSequence];
            if (isSafePromptArray(source.queue) &&
                source.queue.length > 0) return [...source.queue];
        }
        return isSafePromptArray(fallback) ? [...fallback] : [];
    }

    // The durable queue includes its in-flight head until response settlement.
    // Display submission evidence separately so a committed Send is never
    // misreported as an unpasted prompt or a completed response cycle.
    // Distinguish a proof-fenced safety pause from transient recovery.
    // No popup action can release the hold or submit an unresolved occurrence.
    /** @param {PopupInitialDurableState|null|undefined} state */
    function safetyPausedMessage(state) {
        if (!state || state.status !== 'RUNNING' ||
            !state.safetyHold ||
            state.safetyHold.kind !== 'REPEATED_UNVERIFIED_FIRST_SEND' ||
            state.safetyHold.runEpoch !== state.runEpoch) return null;
        const pending = Array.isArray(state.queue) ? state.queue.length : 0;
        const successorAlreadyUsed =
            state.automaticUnknownFirstSendSuccessors === 1;
        return 'Safety reconciling: ' + pending +
            ' queued prompts preserved. Earlier first Sends remain unresolved ' +
            'and will not be replayed. ' +
            (successorAlreadyUsed
                ? 'The bounded successor has already been used; no speculative further Send is authorized.'
                : 'An untouched occurrence may continue in one separately fenced successor after all safety and ownership checks pass.');
    }

    // Prompt-free canonical proof; no popup storage writer or guessed clicks.
    /** @param {PopupInitialDurableState|null|undefined} state */
    function sendPipelineStatus(state) {
        const r=state && state.lastSendPipelineReceipt;
        const stages = /^(TEXT_VISIBLE|TEXT_VERIFIED|COMPOSER_NOT_FOUND|TEXT_INSERT_ATTEMPTED|TEXT_INSERT_REJECTED|TEXT_INSERTED|PREPARATION_NO_RESULT|PREPARATION_INJECTION_FAILED|PRECLICK_CONTROLLER_STALLED|PRECLICK_TURN_CONFLICT|PRECLICK_BASELINE_REFRESHED|BUTTON_FOUND|BUTTON_ENABLED|BUTTON_DISABLED|BUTTON_NOT_FOUND|INTENT_COMMITTED|CLICK_INVOKED|USER_TURN_ACCEPTED|RESPONSE_PROGRESS_ACCEPTED|PRECLICK_REJECTED|CLICK_OUTCOME_UNCERTAIN|FORM_FALLBACK_READY|FORM_SUBMIT_EVENT_OBSERVED|FORM_INVALID_CONTROL|FORM_SUBMIT_EVENT_UNOBSERVED|FORM_OBSERVER_UNAVAILABLE)$/;
        // A previous same-epoch INTENT_COMMITTED receipt is NOT evidence of
        // the new pending command. Do not show it after rollover/READY.
        const current = r && state && !state.conversationRollover &&
            typeof state.phase === 'string' &&
            ['SUBMITTING','WAITING'].includes(state.phase) &&
            r.runEpoch===state.runEpoch && r.tabId===state.tabId &&
            r.attempt===state.sendAttempt;
        const last=current && typeof r.stage === 'string' && stages.test(r.stage)
            ? ' Current Send stage (not delivery proof): '+r.stage+'.' : '';
        const w=state && state.preClickFailureWitness;
        const repeated=w && state.phase==='SUBMITTING' &&
            w.runEpoch===state.runEpoch &&
            w.sourceTabId===state.tabId &&
            w.sendAttempt===state.sendAttempt &&
            typeof w.count === 'number' &&
            Number.isSafeInteger(w.count) && w.count>0 &&
            w.count<=1000000 &&
            w.promptChars===String(state.currentMessage||'').length &&
            ['COMPOSER_NOT_FOUND','TEXT_INSERTION_REJECTED',
             'TEXT_VERIFICATION_FAILED','TEXT_MISSING_BEFORE_CLICK',
             'TEXT_CHANGED_BEFORE_CLICK','SEND_CONTROL_UNAVAILABLE',
             'FORM_VALIDATION_BLOCKED'].includes(typeof w.kind === 'string' ? w.kind : '');
        return last+(repeated
            ? ' Confirmed pre-click '+w.kind+': '+w.count+
                ' matching observation(s).' : '');
    }
    /** @param {{acknowledgementReviewHold?:unknown,requiresReview?:unknown,
     * submittedUserTurnCommitted?:unknown,submittedUserTurnKey?:unknown,
     * submissionClickLatchedAt?:unknown,lastAttemptOutcome?:{kind?:unknown}}|null|undefined} state */
    function retainedSubmissionReview(state) {
        return Boolean(state && (state.acknowledgementReviewHold===true ||
            state.requiresReview===true || state.submittedUserTurnCommitted===true ||
            state.submittedUserTurnKey || state.submissionClickLatchedAt!=null ||
            state.lastAttemptOutcome?.kind==='SUBMISSION_INTENT_PENDING'));
    }
    /** @param {{submittedUserTurnCommitted?: unknown,submittedUserTurnKey?: unknown}|null|undefined} state */
    function stoppedReviewStatus(state) {
        return state && (state.submittedUserTurnCommitted===true || state.submittedUserTurnKey)
            ? 'Stopped; accepted or potentially accepted submission retained. Response settlement requires review. Do not resend.'
            : 'Stopped; unresolved Send retained. Manual Stop cancels this run and resets the controller; no automatic replay.';
    }
    // A modern acknowledgement hold is an observation-only Start contract.
    // Keep the background as the sole mutation and dispatch authority.
    /** @param {{queue?: unknown}|null|undefined} state */
    function resetControllerStatus(state) {
        const pending = Array.isArray(state?.queue) ? state.queue.length : 0;
        return 'Stopped; controller is inert. ' + pending +
            ' pending prompts retained without automatic replay. ' +
            'Any uncertain Send history remains protected. Saved sequences retained. ' +
            'A separate manual Start is required.';
    }
    /** @param {{messages?: unknown, selectedSequence?: unknown}} data */
    function resetEditableMessages(data) {
        if (isSafePromptArray(data.messages)) return [...data.messages];
        const selected = validSavedSequence(data.selectedSequence);
        return selected === null ? [] : [...selected];
    }
    // A completed run must NEVER silently repopulate an uncertain previous
    // occurrence from a selected saved template. At the same time, it may
    // not hide or discard a separately cached, explicitly edited prompt
    // after the user adds or restores it. Empty and absent caches differ.
    /** @param {{messages?: unknown}} data */
    function postRunEditableMessages(data) {
        return isSafePromptArray(data.messages) ? [...data.messages] : [];
    }
    function heldStartBlock() {
        // Historical stopped-run evidence never blocks an explicit new Start.
        return null;
    }
    /** @param {PopupInitialDurableState} state @param {number} sourceCount */
    function continuousQueueStatus(state, sourceCount) {
        const cycles = Number.isSafeInteger(state.cyclesCompleted)
            ? state.cyclesCompleted : 0;
        const pending = Array.isArray(state.queue)
            ? state.queue.length : 0;
        const accepted = state.phase === 'WAITING' &&
            state.submittedUserTurnCommitted === true && pending > 0;
        const unknown = pending>0 && !accepted && retainedSubmissionReview(state);
        const remaining = Math.max(0, pending - (accepted || unknown ? 1 : 0));
        const editorStage = state.preSendStage &&
            state.preSendStage.runEpoch === state.runEpoch &&
            state.preSendStage.sourceTabId === state.tabId &&
            state.preSendStage.kind;
        /** @type {Record<string, string>} */
        const preClickStatus = {
            COMPOSER_VERIFIED:' Text verified in editor; preparing Send; ',
            COMPOSER_NOT_FOUND:' Composer not found; retrying editor discovery; ',
            TEXT_INSERTION_REJECTED:' Editor rejected text insertion; retrying safely; ',
            TEXT_VERIFICATION_FAILED:' Editor text verification failed; retrying insertion; ',
            TEXT_MISSING_BEFORE_CLICK:' Verified editor text is missing; rechecking; ',
            SEND_CONTROL_UNAVAILABLE:' Text prepared; waiting for enabled Send control; '
        };
        const receipt = accepted
            ? (state.submissionAcceptanceMode === 'RESPONSE_PROGRESS' ? ' Response progress observed; monitoring completion; ' : ' One command submitted and awaiting ChatGPT response; ')
            : unknown
                ? ' Monitoring response progress; '
                : state.phase === 'SUBMITTING'
                    ? ((typeof editorStage === 'string' &&
                        Object.hasOwn(preClickStatus, editorStage)
                            ? preClickStatus[editorStage] : null) ||
                        ' Preparing text in editor; no Send attempted; ')
                : ' Preparing a safe submission; ';
        return 'Continuous loop running: ' + cycles +
            ' completed cycle(s); ' + pending +
            ' queued prompts remaining.' + receipt +
            
            remaining + ' remaining after active prompt. Saved sequence: ' +
            sourceCount + ' commands. Repeats until Stop.' +
            (Number.isSafeInteger(state.verifiedCyclesCompleted)
                ? ' Fully verified successful cycles: ' +
                    state.verifiedCyclesCompleted + '.'
                : ' Successful-cycle verification not yet available.');
    }

    /** @param {unknown} value @returns {string | null} */
    function chatTargetUrl(value) {
        if (typeof value !== 'string') return null;
        try {
            const url = new URL(value);
            if (url.origin !== 'https://chatgpt.com') return null;
            let pathname = url.pathname || '/';
            if (pathname.length > 1) pathname = pathname.replace(/\/+$/, '');
            if (pathname !== '/' && !/^(?:\/c\/[^/]+|\/uc\/[0-9a-fA-F-]{36})$/.test(pathname))
                return null;
            return url.origin + pathname;
        } catch {
            return null;
        }
    }

    // Stored named sequences are untrusted. An invalid entry stays in the
    // original storage for inspection, but cannot be selected or submitted.
    /** @param {unknown} name @returns {string[] | null} */
    function validSavedSequence(name) {
        if (typeof name !== 'string' ||
            !Object.prototype.hasOwnProperty.call(savedSequences, name))
            return null;
        const sequence = savedSequences[name];
        return isSafePromptArray(sequence) ? sequence : null;
    }

    /**
     * Untrusted Chrome storage view used only for popup presentation.
     * The controller, not this UI type, is responsible for Send authority.
     * @typedef {{
     *   status?:string, phase?:string, queue?:string[],
     *   conversationRollover?:unknown,
     *   runEpoch?:string, cyclesCompleted?:number,
     *   verifiedCyclesCompleted?:number, currentMessage?:string,
     *   sendAttempt?:number, submissionAcceptanceMode?:string,
     *   automaticUnknownFirstSendSuccessors?:number,
     *   safetyHold?:{kind?:string,runEpoch?:string}|null,
     *   preSendStage?:{runEpoch?:string,sourceTabId?:number,kind?:string}|null,
     *   lastSendPipelineReceipt?:{runEpoch?:string,tabId?:number,attempt?:number,stage?:string}|null,
     *   preClickFailureWitness?:{runEpoch?:string,sourceTabId?:number,
     *     sendAttempt?:number,count?:number,promptChars?:number,kind?:string}|null,
     *   tabId?:number,targetUrl?:string,stopPriorityIntentNonce?:string,
     *   sourceSequence?:string[], repeatSequence?:string[],
     *   recoveryReason?:string,repeatContinuously?:boolean,
     *   stopResetVersion?:number,
     *   stopHistoricalNoReplayAnchorRequiredV1?:boolean,
     *   stopHistoricalNoReplayAnchorV1?:unknown[],
     *   acknowledgementReviewHold?:boolean,requiresReview?:boolean,
     *   submittedUserTurnCommitted?:boolean,submittedUserTurnKey?:string,
     *   lastAttemptOutcome?:{kind?:string},
     *   currentCycleUnresolved?:number,unresolvedSubmissions?:unknown[],
     *   runUnresolvedStartCount?:number
     * }} PopupInitialDurableState
     */
    /**
     * Untrusted Chrome storage snapshots are for read-only popup display.
     * This structural check grants neither Send nor Stop-release authority.
     * @param {unknown} value
     * @returns {PopupInitialDurableState|null}
     */
    function parsePopupState(value) {
        if (!value || typeof value !== 'object' || Array.isArray(value))
            return null;
        return /** @type {PopupInitialDurableState} */ (value);
    }
    // Initial Sync and Listener
    chrome.storage.local.get(
        ['messages', 'sequences', 'selectedSequence', 'isRunning', 'showReviewBanner', 'automationState', 'automationUserStop'],
        function (data) {
            // Capture the one storage readback. Every Stop, pending-Send,
            // and saved-queue UI branch uses this same immutable view.
            const initialState = /** @type {PopupInitialDurableState|null} */
                (data.automationState);
            if (data.sequences && typeof data.sequences === 'object' &&
                !Array.isArray(data.sequences))
                savedSequences = Object.fromEntries(Object.entries(data.sequences));

            const names = Object.keys(savedSequences)
                .filter(name => validSavedSequence(name) !== null);
            const selected =
                typeof data.selectedSequence === 'string' &&
                validSavedSequence(data.selectedSequence) !== null
                    ? data.selectedSequence
                    : (names.length > 0 ? names[0] : null);

            if (
                data.automationUserStop !== true &&
                (
                    data.isRunning ||
                    (initialState &&
                        initialState.status === 'RUNNING')
                )
            ) {
                messages = originalSequence(
                    initialState, data.messages
                );
                updateSequenceDropdown(selected, false);
                updateMessagesList();
                toggleUI(true);

                const safetyPause = safetyPausedMessage(initialState);
                if (safetyPause) {
                    statusIndicator.textContent = safetyPause;
                    statusIndicator.style.background = '#fff8e1';
                    statusIndicator.style.color = '#6d4c00';
                } else if (initialState && initialState.recoveryReason) {
                    statusIndicator.textContent =
                        'Automation recovering: ' +
                        initialState.recoveryReason;
                    statusIndicator.style.background = '#fff8e1';
                    statusIndicator.style.color = '#6d4c00';
                } else if (initialState &&
                    initialState.repeatContinuously === true) {
                    statusIndicator.textContent =
                        continuousQueueStatus(initialState, messages.length);
                    statusIndicator.style.background = '#e3f2fd';
                    statusIndicator.style.color = '#0d47a1';
                }
                statusIndicator.textContent += sendPipelineStatus(initialState);

            } else if (data.automationUserStop === true &&
                initialState?.stopResetVersion === 4 &&
                initialState?.stopHistoricalNoReplayAnchorRequiredV1 === true &&
                Array.isArray(initialState?.stopHistoricalNoReplayAnchorV1)) {
                messages = resetEditableMessages(data);
                updateSequenceDropdown(selected, false);
                updateMessagesList();
                attentionReviewPending = false;
                toggleUI(false);
                statusIndicator.textContent = resetControllerStatus(initialState);
                statusIndicator.style.display = 'block';
                statusIndicator.style.background = '#fff8e1';
                statusIndicator.style.color = '#6d4c00';
            } else if (
                initialState &&
                typeof initialState.status === 'string' &&
                ['STOPPED', 'ATTENTION_REQUIRED'].includes(
                    initialState.status
                ) &&
                (
                    (Array.isArray(initialState.queue) &&
                        initialState.queue.length > 0) ||
                    (Array.isArray(initialState.sourceSequence) &&
                        initialState.sourceSequence.length > 0) ||
                    (Array.isArray(initialState.repeatSequence) &&
                        initialState.repeatSequence.length > 0)
                )
            ) {
                // Stop retains the original editable saved sequence. Pending
                // work and ambiguous Send receipts remain in canonical state.
                messages = originalSequence(
                    initialState, data.messages
                );
                const recoveringOldReview =
                    initialState.status === 'ATTENTION_REQUIRED' &&
                    initialState.acknowledgementReviewHold !== true &&
                    data.automationUserStop !== true;
                attentionReviewPending =
                    !recoveringOldReview &&
                    (initialState.status === 'ATTENTION_REQUIRED' ||
                    initialState.requiresReview === true ||
                    Boolean(initialState.lastAttemptOutcome &&
                        /^(UNKNOWN_|UNCERTAIN_|UNRELATED_|UNCONFIRMED_|SUBMITTED_TURN_|PRE_SUBMISSION_|UNSENT_|RESPONSE_)/.test(
                            initialState.lastAttemptOutcome.kind || ''
                        )));
                updateSequenceDropdown(selected, false);
                updateMessagesList();
                toggleUI(recoveringOldReview);
                if (data.automationUserStop === true && initialState.acknowledgementReviewHold === true)
                    stopAutomationButton.style.display = 'block';
                // Saved source/repeat sequences can exist without a queue.
                // A missing queue must not break the Stop display.
                const pendingCount = Array.isArray(initialState.queue)
                    ? initialState.queue.length : 0;
                statusIndicator.textContent = recoveringOldReview
                    ? 'Automatically recovering previous Send and resuming ' +
                        pendingCount + ' queued prompts.'
                    : initialState.acknowledgementReviewHold === true
                    ? stoppedReviewStatus(initialState)
                    : attentionReviewPending
                    ? 'Review required: ' +
                        (initialState.recoveryReason ||
                         'The previous send outcome is uncertain.') +
                        ' ' + pendingCount +
                        ' prompts remain; ' + messages.length +
                        ' saved sequence commands retained.'
                    : initialState.stopResetVersion === 1
                    ? 'Stopped; controller reset. ' + messages.length +
                        ' saved commands retained. A manual Start runs the selected sequence again.'
                    : 'Stopped with ' + pendingCount +
                        ' pending prompts. All ' + messages.length +
                        ' saved sequence commands are retained for Start.';
                statusIndicator.style.display = 'block';
                statusIndicator.style.background = '#fff8e1';
                statusIndicator.style.color = '#6d4c00';
            } else if (
                initialState &&
                (initialState.status === 'COMPLETED_WITH_UNRESOLVED' ||
                    (initialState.status === 'COMPLETED' &&
                     typeof initialState.currentCycleUnresolved === 'number' &&
                     Number.isSafeInteger(initialState.currentCycleUnresolved) &&
                     initialState.currentCycleUnresolved > 0))
            ) {
                messages = postRunEditableMessages(data);
                updateSequenceDropdown(selected, false);
                updateMessagesList();
                toggleUI(false);
                const unresolved =
                    initialState.unresolvedSubmissions || [];
                const inherited = typeof initialState.runUnresolvedStartCount === 'number' &&
                    Number.isInteger(
                    initialState.runUnresolvedStartCount
                ) ? initialState.runUnresolvedStartCount : 0;
                const cycleUnresolved = typeof initialState.currentCycleUnresolved === 'number' &&
                    Number.isSafeInteger(
                    initialState.currentCycleUnresolved
                ) ? initialState.currentCycleUnresolved : 0;
                const current = Math.max(0, unresolved.length - inherited, cycleUnresolved);
                statusIndicator.textContent =
                    'Queue processing finished with ' + current +
                    ' unverified occurrence(s); no uncertain Send is replayed. ' +
                    Math.min(inherited, unresolved.length) +
                    ' earlier unresolved prompts remain archived.';
                statusIndicator.style.display = 'block';
                statusIndicator.style.background = '#fff8e1';
                statusIndicator.style.color = '#6d4c00';
            } else if (
                initialState &&
                initialState.status === 'COMPLETED' &&
                Array.isArray(initialState.unresolvedSubmissions) &&
                initialState.unresolvedSubmissions.length > 0
            ) {
                messages = postRunEditableMessages(data);
                updateSequenceDropdown(selected, false);
                updateMessagesList();
                toggleUI(false);
                statusIndicator.textContent =
                    'Current queue completed. ' +
                    initialState.unresolvedSubmissions.length +
                    ' earlier unresolved prompts remain preserved in history.';
                statusIndicator.style.display = 'block';
                statusIndicator.style.background = '#fff8e1';
                statusIndicator.style.color = '#6d4c00';
            } else if (selected) {
                // A selected sequence is a reference, not permission to erase
                // an edited draft whenever the popup reopens. Only initialize
                // from the saved template if no editable message cache exists.
                const editableDraft = isSafePromptArray(data.messages)
                    ? [...data.messages] : null;
                const hasEditableDraft = editableDraft !== null;
                messages = editableDraft !== null
                    ? editableDraft : [...(validSavedSequence(selected) || [])];
                updateSequenceDropdown(selected, false);
                if (!hasEditableDraft) saveMessages();
                updateMessagesList();
            } else {
                messages = isSafePromptArray(data.messages) ? [...data.messages] : [];
                updateSequenceDropdown(null, false);
                updateMessagesList();
            }

            // No unsolicited rating/review interruption during unattended runs.
            reviewPrompt.style.display = 'none';
            refreshVarDropdown();
            // Wake the controller even when older versions left the queue
            // paused: the controller owns safe automatic resumption.
            chrome.runtime.sendMessage({ action: 'statusProbe' }).catch(() => {});
        }
    );
    // The popup may remain visible while the background's durable queue
    // changes independently. Never leave the old "running" banner or Stop
    // control active after a canonical manual Stop. Storage readback owns
    // the display; this observer never writes storage or starts a Send.
    let statusReadRevision = 0;
    chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'local') {
            const repairChanged =
                Boolean(changes.skipeonSelfRemediationTaskV1) ||
                Boolean(changes.skipeonSelfRemediationEnabled);
            if (changes.skipeonSelfRemediationTaskV1)
                selfRepairTask =
                    changes.skipeonSelfRemediationTaskV1.newValue || null;
            if (changes.skipeonSelfRemediationEnabled)
                selfRemediationEnabled =
                    changes.skipeonSelfRemediationEnabled.newValue !== false;
            if (repairChanged) refreshOptions();
        }
        if (area !== 'local' ||
            !['automationState','automationUserStop','isRunning'].some(
                (key) => Object.prototype.hasOwnProperty.call(changes, key)
            )) return;
        const revision = ++statusReadRevision;
        void chrome.storage.local.get([
            'automationState','automationUserStop','isRunning','messages','sequences','selectedSequence'
        ]).then((data) => {
            if (revision !== statusReadRevision) return;
            const state = /** @type {PopupInitialDurableState|null} */
                (data.automationState);
            const running = data.automationUserStop !== true &&
                state && state.status === 'RUNNING';
            toggleUI(Boolean(running));
            if (running) {
                messages = originalSequence(state, messages);
                updateMessagesList();
                const count = Array.isArray(state.queue)
                    ? state.queue.length : 0;
                const safetyPause = safetyPausedMessage(state);
                statusIndicator.textContent = safetyPause ||
                    (state.recoveryReason
                        ? 'Automation recovering: ' + state.recoveryReason
                        : state.repeatContinuously === true
                            ? continuousQueueStatus(state, messages.length)
                            : 'Automation running: ' + count +
                              ' prompts remaining.');
                statusIndicator.textContent += sendPipelineStatus(state);
                statusIndicator.style.background = safetyPause || state.recoveryReason
                    ? '#fff8e1' : '#e3f2fd';
                statusIndicator.style.color = safetyPause || state.recoveryReason
                    ? '#6d4c00' : '#0d47a1';
            } else if (data.automationUserStop === true && state?.stopResetVersion === 4 &&
                state?.stopHistoricalNoReplayAnchorRequiredV1 === true &&
                Array.isArray(state?.stopHistoricalNoReplayAnchorV1)) {
                messages = resetEditableMessages(data);
                updateMessagesList();
                attentionReviewPending = false;
                statusIndicator.textContent = resetControllerStatus(state);
                statusIndicator.style.background = '#fff8e1';
                statusIndicator.style.color = '#6d4c00';
            } else if (state && state.status === 'STOPPED') {
                if (data.automationUserStop === true && state.acknowledgementReviewHold === true)
                    stopAutomationButton.style.display = 'block';
                const pending = Array.isArray(state.queue)
                    ? state.queue.length : 0;
                statusIndicator.textContent = retainedSubmissionReview(state)
                    ? stoppedReviewStatus(state)
                    : state.stopResetVersion === 1
                    ? 'Stopped; controller reset. ' +
                        originalSequence(state, []).length +
                        ' saved prompts. Manual Start is required.'
                    : 'Stopped with ' + pending +
                        ' pending prompts. Saved sequence retained; no command will be sent until a new Start.' + sendPipelineStatus(state);
                statusIndicator.style.background = '#fff8e1';
                statusIndicator.style.color = '#6d4c00';
            } else if (data.automationUserStop === true) {
                statusIndicator.textContent =
                    'Stop is latched. No commands will be sent until a new Start.';
                statusIndicator.style.background = '#fff8e1';
                statusIndicator.style.color = '#6d4c00';
            } else {
                statusIndicator.textContent = state
                    ? 'Automation status: ' + String(state.status)
                    : 'No running automation.';
                statusIndicator.style.background = '#e3f2fd';
                statusIndicator.style.color = '#0d47a1';
            }
            statusIndicator.style.display = 'block';
        }).catch(() => {
            // A failed read is uncertainty, never authority to start.
            if (revision === statusReadRevision) {
                statusIndicator.textContent =
                    'Unable to refresh canonical automation status.';
                statusIndicator.style.display = 'block';
            }
        });
    });
    chrome.runtime.onMessage.addListener((request) => {
        if (request.action === 'automationFinished') {
            // The controller's completed run is distinct from the saved
            // editable prompt source. A terminal notification may stop the
            // controller UI; only explicit Clear or an authorized sequence
            // mutation may remove saved messages. Reopening the popup
            // reconciles from chrome.storage.local.messages.
            toggleUI(false);
            const unresolved = Math.max(
                Number(request.unresolvedCount) || 0,
                Number(request.cycleUnresolvedCount) || 0
            );
            const older = Number(request.historicalUnresolvedCount) || 0;
            // A closed queue without complete occurrence receipts is not
            // an independently verified successful run.
            const verifiedComplete = request.verifiedComplete === true;
            statusIndicator.textContent = unresolved
                ? 'Queue processing finished with ' + unresolved +
                    ' unverified occurrence(s) recorded, not automatically replayed.'
                : older
                ? (verifiedComplete
                    ? 'Current queue completed with verified responses; '
                    : 'Current queue processed without complete success proof; ') +
                    older + ' unresolved prompts from previous runs remain archived.'
                : verifiedComplete
                    ? 'Automation finished with verified successful responses!'
                    : 'Automation finished processing; complete success proof unavailable.';
            statusIndicator.style.display = 'block';
            statusIndicator.style.background =
                unresolved || older || !verifiedComplete ? '#fff8e1' : '#e8f5e9';
            statusIndicator.style.color =
                unresolved || older || !verifiedComplete ? '#6d4c00' : '#2e7d32';

            if (!unresolved && !older && verifiedComplete) {
                setTimeout(() => {
                    statusIndicator.style.display = 'none';
                }, 3000);
                reviewPrompt.style.display = 'none';
            }
        } else if (request.action === 'automationRecovering') {
            toggleUI(true);
            const firstSendHoldNotice = typeof request.reason === 'string' &&
                request.reason.startsWith(
                    'Automatic safety hold: repeated unverified first Sends in new chats.');
            statusIndicator.textContent = firstSendHoldNotice
                ? 'Safety reconciling: earlier first Sends remain unresolved and ' +
                  'will not be replayed. Queued prompts are preserved. ' +
                  'A distinct untouched occurrence may continue after ' +
                  'a bounded, independently checked owner transition.'
                : 'Automation recovering: ' +
                  (request.reason || 'Waiting for ChatGPT.');
            statusIndicator.style.display = 'block';
            statusIndicator.style.background = '#fff8e1';
            statusIndicator.style.color = '#6d4c00';
        } else if (request.action === 'automationResumed') {
            toggleUI(true);
            statusIndicator.textContent =
                request.message || 'Automation running...';
            statusIndicator.style.display = 'block';
            statusIndicator.style.background = '#e3f2fd';
            statusIndicator.style.color = '#0d47a1';
        } else if (request.action === 'automationReviewRequired') {
            // Compatibility with events emitted by older background workers:
            // immediately wake self-recovery instead of asking for approval.
            attentionReviewPending = false;
            toggleUI(true);
            statusIndicator.textContent = 'Automatically recovering: ' +
                (request.reason || 'Checking the previous Send outcome.');
            statusIndicator.style.display = 'block';
            statusIndicator.style.background = '#fff8e1';
            statusIndicator.style.color = '#6d4c00';
            chrome.storage.local.get('automationState').then((data) => {
                const durableState = parsePopupState(data.automationState);
                if (durableState && Array.isArray(durableState.queue)) {
                    messages = originalSequence(durableState, messages);
                    updateMessagesList();
                }
            }).catch(() => {});
            chrome.runtime.sendMessage({ action: 'statusProbe' }).catch(() => {});
        } else if (request.action === 'automationStopped') {
            toggleUI(false);
        }
    });
    // Review Prompt Logic
    const reviewPrompt = requirePopupElement('review-prompt', HTMLDivElement);
    const rateNowBtn = requirePopupElement('rate-now', HTMLButtonElement);
    const rateLaterBtn = requirePopupElement('rate-later', HTMLButtonElement);
    const rateNeverBtn = requirePopupElement('rate-never', HTMLButtonElement);
    const CHROME_STORE_URL = "https://chromewebstore.google.com/detail/ChatGPT%20Prompt%20Automation%20Queue/cbklehpbfkfcddaodpbaeohjkliliecg";

    rateNowBtn.addEventListener('click', function() {
        window.open(CHROME_STORE_URL, '_blank');
        chrome.storage.local.set({ reviewStatus: 'rated', showReviewBanner: false });
        reviewPrompt.style.display = 'none';
    });

    rateLaterBtn.addEventListener('click', function() {
        chrome.storage.local.set({ showReviewBanner: false });
        reviewPrompt.style.display = 'none';
    });

    rateNeverBtn.addEventListener('click', function() {
        chrome.storage.local.set({ reviewStatus: 'never', showReviewBanner: false });
        reviewPrompt.style.display = 'none';
    });

    /** @param {boolean} isRunning */
    function toggleUI(isRunning) {
        const wasLocked = queueEditorLocked;
        queueEditorLocked = Boolean(isRunning);
        // Editing the mirrored list while a durable queue is RUNNING is
        // misleading and can overwrite the user's unsent editable draft.
        for (const control of [
            newMessageInput, addMessageButton, varSelect,
            clearMessagesButton, saveSequenceButton,
            sequenceDropdown, deleteSequenceButton
        ]) {
            control.disabled = Boolean(isRunning);
        }
        if (isRunning) {
            sendMessagesButton.style.display = 'none';
            stopAutomationButton.style.display = 'block';
            statusIndicator.style.display = 'block';
        } else {
            sendMessagesButton.style.display = 'block';
            stopAutomationButton.style.display = 'none';
            statusIndicator.style.display = 'none';
        }
        if (wasLocked !== queueEditorLocked) updateMessagesList();
    }

    // Variable Logic
    function getVariablesInSequence() {
        const regex = /{{(.*?)}}/g;
        const vars = new Set();
        messages.forEach(msg => {
            let match;
            while ((match = regex.exec(msg)) !== null) if (match[1].trim()) vars.add(match[1].trim());
        });
        let currentTextMatch;
        while ((currentTextMatch = regex.exec(newMessageInput.value)) !== null) {
            if (currentTextMatch[1].trim()) vars.add(currentTextMatch[1].trim());
        }
        return Array.from(vars);
    }

    function refreshVarDropdown() {
        const uniqueVars = getVariablesInSequence();
        varSelect.innerHTML = `<option value="" disabled selected>Vars</option><option value="NEW_VAR">+ New</option>`;
        uniqueVars.forEach(v => {
            const opt = document.createElement('option');
            opt.value = v; opt.textContent = v;
            varSelect.appendChild(opt);
        });
    }

    newMessageInput.addEventListener('input', refreshVarDropdown);

    varSelect.addEventListener('change', function () {
        const val = this.value;
        if (val === "NEW_VAR") {
            const existing = new Set(getVariablesInSequence());
            let ordinal = 1;
            while (existing.has('VAR_' + ordinal)) ordinal += 1;
            insertTextAtCursor('{{VAR_' + ordinal + '}}');
            refreshVarDropdown();
        } else if (val) {
            insertTextAtCursor(`{{${val}}}`);
        }
        this.value = "";
    });

    /** @param {string} text */
    function insertTextAtCursor(text) {
        const start = newMessageInput.selectionStart;
        const currentText = newMessageInput.value;
        newMessageInput.value = currentText.slice(0, start) + text + currentText.slice(newMessageInput.selectionEnd);
        newMessageInput.focus();
        newMessageInput.setSelectionRange(start + text.length, start + text.length);
    }

    // Execution Logic with Tab Locking
    sendMessagesButton.addEventListener('click', async function () {
        if (messages.length === 0) return;
        // The controller preserves uncertain submissions in its durable
        // ledger. Startup never relies on modal approvals or a blind replay.
        const reviewAcknowledged = false;

        // Capture current tab ID to lock automation to it
        let tab;
        try {
            [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        } catch {
            statusIndicator.textContent =
                'Cannot inspect the selected Chrome tab: ' + 'POPUP_TAB_QUERY_FAILURE';
            statusIndicator.style.display = 'block';
            statusIndicator.style.background = '#ffebee';
            statusIndicator.style.color = '#b71c1c';
            return;
        }
        if (!tab || !chatTargetUrl(tab.url)) {
            try {
                const saved = await chrome.storage.local.get('automationState');
                const previous = /** @type {PopupInitialDurableState|null} */
                    (saved.automationState);
                const matches = (await chrome.tabs.query({
                    url: 'https://chatgpt.com/*'
                })).filter((candidate) => chatTargetUrl(candidate.url));
                // Do not adopt an arbitrary ChatGPT tab or an identical
                // server-side conversation URL. Only the exact previously
                // recorded tab identity may be reused. Cross-browser users
                // can share one ChatGPT account and conversation URL.
                tab = matches.find((candidate) =>
                    previous && Number.isInteger(previous.tabId) &&
                    candidate.id === previous.tabId &&
                    chatTargetUrl(candidate.url) ===
                        chatTargetUrl(previous.targetUrl)
                ) || null;
                if (!tab) {
                    // No second ChatGPT tab and no guessed alternative owner.
                    // Select the existing bound ChatGPT tab before Start.
                    statusIndicator.textContent =
                        'Select the original ChatGPT tab; no new tab was opened.';
                    statusIndicator.style.display = 'block';
                    statusIndicator.style.background = '#fff8e1';
                    statusIndicator.style.color = '#6d4c00';
                    return;
                }
            } catch {
                statusIndicator.textContent =
                    'Automatic ChatGPT tab recovery failed: ' + 'POPUP_TAB_RECOVERY_FAILURE';
                statusIndicator.style.display = 'block';
                statusIndicator.style.background = '#fff8e1';
                statusIndicator.style.color = '#6d4c00';
                return;
            }
        }

        let allowTargetChange = false;
        try {
            const data = await chrome.storage.local.get('automationState');
            const previous = /** @type {PopupInitialDurableState|null} */
                (data.automationState);
            const heldBlock = heldStartBlock();
            if (heldBlock) {
                statusIndicator.textContent = heldBlock;
                statusIndicator.style.display = 'block';
                statusIndicator.style.background = '#fff8e1';
                statusIndicator.style.color = '#6d4c00';
                return;
            }
            const oldTarget = chatTargetUrl(previous && previous.targetUrl);
            const nextTarget = chatTargetUrl(tab.url);
            const promotedSameTab =
                previous && previous.tabId === tab.id &&
                oldTarget === 'https://chatgpt.com/' &&
                /^https:\/\/chatgpt\.com\/(?:c\/[^/]+|uc\/[0-9a-fA-F-]{36})$/.test(nextTarget || '');
            if (
                previous &&
                typeof previous.status === 'string' &&
                ['STOPPED', 'ATTENTION_REQUIRED'].includes(previous.status) &&
                Array.isArray(previous.queue) && previous.queue.length > 0 &&
                oldTarget && oldTarget !== nextTarget && !promotedSameTab
            ) {
                // Starting on the selected ChatGPT tab is the requester's
                // choice; archive the superseded queue automatically.
                allowTargetChange = true;
            }
        } catch {
            statusIndicator.textContent =
                'Cannot verify the saved conversation target: ' + 'POPUP_TARGET_QUERY_FAILURE';
            statusIndicator.style.display = 'block';
            statusIndicator.style.background = '#ffebee';
            statusIndicator.style.color = '#b71c1c';
            return;
        }

        // Variable substitution belongs to the durable background owner.
        // Missing bindings are recorded as unresolved; no popup prompt()
        // can stall a fully unattended run.
        const resolvedMessages = [...messages];

        toggleUI(true);
        try {
            const response = await chrome.runtime.sendMessage({
                action: 'startSequence',
                messages: resolvedMessages,
                tabId: tab.id,
                repeatContinuously,
                diagnosticLogsEnabled: detailedDiagnostics,
                reviewAcknowledged: reviewAcknowledged,
                allowTargetChange: allowTargetChange
            });
            if (!response || response.ok !== true) {
                throw new Error(
                    response && response.error
                        ? response.error
                        : 'Automation start was not acknowledged.'
                );
            }
            attentionReviewPending = false;
            if (response.resumed || response.replaced || response.recovered) {
                const saved = await chrome.storage.local.get('automationState');
                const durableState = parsePopupState(saved.automationState);
                if (durableState && Array.isArray(durableState.queue)) {
                    messages = originalSequence(durableState, messages);
                    updateMessagesList();
                }
                statusIndicator.textContent = response.resumed
                    ? 'Existing automation is already running; resumed its ' +
                        messages.length + ' remaining prompts without restarting.'
                    : response.recovered
                    ? 'Previous worker is draining; automatically taking over with ' +
                        messages.length + ' queued prompts.'
                    : 'Previous automation safely superseded. Older pending prompts archived; new queue has ' +
                        messages.length + ' prompts.';
                statusIndicator.style.display = 'block';
                statusIndicator.style.background = '#e3f2fd';
                statusIndicator.style.color = '#0d47a1';
            }
        } catch {
            let safeStatus = 'Unable to start automation: POPUP_START_FAILURE';
            try {
                const latest = await chrome.storage.local.get([
                    'automationState', 'automationUserStop'
                ]);
                const latestState = parsePopupState(latest.automationState);
                const stillRunning =
                    latest.automationUserStop !== true &&
                    latestState?.status === 'RUNNING';
                toggleUI(Boolean(stillRunning));
                const state = latestState;
                if (latest.automationUserStop === true && state &&
                    state.status === 'STOPPED' &&
                    state.acknowledgementReviewHold === true) {
                    stopAutomationButton.style.display = 'block';
                    safeStatus = heldStartBlock() ||
                        stoppedReviewStatus(state) +
                        ' Observation Start was not acknowledged; original evidence remains retained.';
                }
            } catch {
                toggleUI(false);
            }
            statusIndicator.textContent = safeStatus;
            statusIndicator.style.display = 'block';
            statusIndicator.style.background = '#ffebee';
            statusIndicator.style.color = '#b71c1c';
        }
    });

    stopAutomationButton.addEventListener('click', async function () {
        stopAutomationButton.disabled = true;
        statusIndicator.textContent = 'Stopping automation...';
        statusIndicator.style.display = 'block';
        statusIndicator.style.background = '#fff8e1';
        statusIndicator.style.color = '#6d4c00';

        try {
            const response =
                await chrome.runtime.sendMessage({
                    action: 'stopSequence'
                });

            if (!response || response.ok !== true ||
                response.stopLatched !== true ||
                response.controllerReset !== true) {
                throw new Error(
                    response && response.error
                        ? response.error
                        : 'Stop was not durably acknowledged.'
                );
            }

            const stored = await chrome.storage.local.get([
                'automationState','automationUserStop','messages','sequences','selectedSequence',
                'skipeonStopPriorityIntentV1','skipeonStoppedUncertainReceiptsV1'
            ]);
            // Read the Stop postimage once. Missing ownership still fails.
            const verifiedStopState = /** @type {PopupInitialDurableState|null} */
                (stored.automationState);
            const verifiedStopPriority = /** @type {{nonce?:string}|null} */
                (stored.skipeonStopPriorityIntentV1);
            if (stored.automationUserStop !== true ||
                verifiedStopState?.stopResetVersion !== 4 ||
                verifiedStopState.status !== 'STOPPED' ||
                verifiedStopState.phase !== 'STOPPED' ||
                !Array.isArray(verifiedStopState.queue) ||
                verifiedStopState.stopHistoricalNoReplayAnchorRequiredV1 !== true ||
                !Array.isArray(verifiedStopState.stopHistoricalNoReplayAnchorV1) ||
                !Array.isArray(stored.skipeonStoppedUncertainReceiptsV1) ||
                JSON.stringify(verifiedStopState.stopHistoricalNoReplayAnchorV1) !==
                    JSON.stringify(stored.skipeonStoppedUncertainReceiptsV1) ||
                !verifiedStopState.stopPriorityIntentNonce ||
                verifiedStopPriority?.nonce !==
                    verifiedStopState.stopPriorityIntentNonce)
                throw new Error('Durable STOPPED controller postimage was not verified.');
            messages = resetEditableMessages(stored);
            updateMessagesList();
            attentionReviewPending = false;
            toggleUI(false);
            statusIndicator.textContent = resetControllerStatus(verifiedStopState);
            statusIndicator.style.display = 'block';
            statusIndicator.style.background = '#fff8e1';
            statusIndicator.style.color = '#6d4c00';
        } catch {
            toggleUI(true);
            statusIndicator.textContent =
                'Unable to stop automation: ' + 'POPUP_STOP_FAILURE';
            statusIndicator.style.display = 'block';
            statusIndicator.style.background = '#ffebee';
            statusIndicator.style.color = '#b71c1c';
        } finally {
            stopAutomationButton.disabled = false;
        }
    });

    // Message/Sequence Management Logic
    // Add must use the same canonical durable lock and stale-popup guard as
    // edit, remove and reorder. Never publish an unsynchronized queue append.
    addMessageButton.addEventListener('click', async function () {
        const message = newMessageInput.value;
        if (!message.trim()) return;
        const committed = await commitEditableMutation(current => [...current, message]);
        if (!committed) return;
        // Preserve typing performed while the exclusive storage lock was held.
        if (newMessageInput.value === message) newMessageInput.value = '';
        refreshVarDropdown();
    });

    // Editing is a storage transaction, not a popup-only queue mutation.
    // The controller uses the same Web Lock for Start, Stop and durable state.
    /**
     * The canonical edit input is elementwise equal to the string-only
     * editable UI cache before the transform is invoked.
     * @param {(current: string[]) => string[] | null} transform
     */
    async function commitEditableMutation(transform) {
        if (queueEditorLocked) return false;
        let result = 'UNVERIFIED';
        let current = null;
        try {
            if (!navigator.locks || typeof navigator.locks.request !== 'function')
                throw new Error('STORAGE_LOCK_UNAVAILABLE');
            await navigator.locks.request(
                'skipeon-canonical-storage-v1', {mode: 'exclusive'}, async lock => {
                    if (!lock) throw new Error('STORAGE_LOCK_DENIED');
                    const saved = await chrome.storage.local.get([
                        'isRunning', 'automationState', 'messages'
                    ]);
                    if (saved.isRunning === true ||
                        parsePopupState(saved.automationState)?.status === 'RUNNING') {
                        result = 'ACTIVE_RUN';
                        return;
                    }
                    const canonical = Array.isArray(saved.messages)
                        ? saved.messages : [];
                    current = [...canonical];
                    if (canonical.length !== messages.length ||
                        canonical.some((value, index) =>
                            typeof value !== 'string' ||
                            value !== messages[index])) {
                        result = 'STALE_POPUP';
                        return;
                    }
                    const next = transform([...canonical]);
                    if (!Array.isArray(next) ||
                        next.some(value => typeof value !== 'string' || !value.trim())) {
                        result = 'INVALID_EDIT';
                        return;
                    }
                    await chrome.storage.local.set({messages: next});
                    messages = [...next];
                    result = 'COMMITTED';
                }
            );
        } catch {
            result = 'PERSISTENCE_FAILURE';
        }
        if (result === 'COMMITTED' || result === 'STALE_POPUP') {
            if (result === 'STALE_POPUP') messages = current || [];
            updateMessagesList();
            refreshVarDropdown();
        }
        if (result !== 'COMMITTED') {
            statusIndicator.textContent = result === 'ACTIVE_RUN'
                ? 'Stop automation before editing the saved prompt list.'
                : result === 'STALE_POPUP'
                ? 'Prompt list changed in another window; latest saved list reloaded.'
                : 'Prompt edit was not committed: ' + result;
            statusIndicator.style.display = 'block';
            statusIndicator.style.background = '#fff8e1';
            statusIndicator.style.color = '#6d4c00';
        }
        return result === 'COMMITTED';
    }

    /**
     * @param {HTMLElement} parent
     * @param {string} label
     * @param {string} action
     * @param {number} index
     * @param {(event: MouseEvent) => void} handler
     * @param {boolean} disabled
     */
    function actionButton(parent, label, action, index, handler, disabled=false) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'message-action';
        button.textContent = label;
        button.setAttribute('data-message-action', action);
        button.setAttribute('aria-label', label + ' prompt ' + (index + 1));
        button.disabled = queueEditorLocked || disabled;
        button.addEventListener('click', handler);
        parent.appendChild(button);
    }

    /**
     * @param {HTMLElement} item
     * @param {number} index
     * @param {string} expected
     */
    async function editPromptInline(item, index, expected) {
        if (queueEditorLocked) return;
        try {
            const state = await chrome.storage.local.get(['isRunning','automationState']);
            if (state.isRunning === true || parsePopupState(state.automationState)?.status === 'RUNNING')
                return;
        } catch { return; }
        const input = document.createElement('textarea');
        input.className = 'message-inline-editor';
        input.setAttribute('aria-label', 'Edit prompt ' + (index + 1));
        input.value = expected;
        const actions = document.createElement('div');
        actions.className = 'message-actions';
        actionButton(actions, 'Save', 'save-edit', index, () => {
            const text = input.value;
            void commitEditableMutation(current => {
                if (current[index] !== expected || !text.trim()) return null;
                current[index] = text;
                return current;
            });
        });
        actionButton(actions, 'Cancel', 'cancel-edit', index,
            () => updateMessagesList());
        item.replaceChildren(input, actions);
        input.focus();
    }

    function updateMessagesList() {
        // Prompt text is data, never HTML; preserve literal < and &.
        const items = messages.map((msg, index) => {
            const item = document.createElement('div');
            item.className = 'message-item';
            const preview = String(msg).slice(0, 220);
            item.textContent = (index + 1) + ': ' + preview +
                (msg.length > 220 ? '… (' + msg.length + ' characters)' : '');
            const actions = document.createElement('div');
            actions.className = 'message-actions';
            actionButton(actions, 'Edit', 'edit', index,
                () => { void editPromptInline(item, index, msg); });
            actionButton(actions, 'Up', 'move-up', index,
                () => { void commitEditableMutation(current => {
                    if (index === 0 || current[index] !== msg) return null;
                    [current[index - 1], current[index]] =
                        [current[index], current[index - 1]];
                    return current;
                }); }, index === 0);
            actionButton(actions, 'Down', 'move-down', index,
                () => { void commitEditableMutation(current => {
                    if (index >= current.length - 1 ||
                        current[index] !== msg) return null;
                    [current[index], current[index + 1]] =
                        [current[index + 1], current[index]];
                    return current;
                }); }, index === messages.length - 1);
            actionButton(actions, 'Remove', 'remove', index,
                () => { void commitEditableMutation(current => {
                    if (current[index] !== msg) return null;
                    current.splice(index, 1);
                    return current;
                }); });
            item.appendChild(actions);
            return item;
        });
        // Always expose the complete editable queue length, even when offscreen items are inaccessible.
        if (editorQueueCount) editorQueueCount.textContent = 'Editable prompts: ' + messages.length;
        messageList.replaceChildren(...items);
    }

    /** @param {unknown} [selectedName] @param {boolean} [loadSequence] */
    function updateSequenceDropdown(selectedName, loadSequence = true) {
        const names = Object.keys(savedSequences)
            .filter(name => validSavedSequence(name) !== null);
        const options = names.length === 0
            ? (() => {
                const option = document.createElement('option');
                option.textContent = 'Save a sequence first';
                option.disabled = true;
                option.selected = true;
                return [option];
            })()
            : names.map((seq) => {
                const option = document.createElement('option');
                option.value = seq;
                option.textContent = seq;
                return option;
            });
        sequenceDropdown.replaceChildren(...options);

        const selected =
            typeof selectedName === 'string' &&
            validSavedSequence(selectedName) !== null
                ? selectedName
                : (names.length > 0 ? names[0] : null);

        if (selected) {
            sequenceDropdown.value = selected;
            chrome.storage.local.set({ selectedSequence: selected });

            if (loadSequence) {
                messages = [...(validSavedSequence(selected) || [])];
                saveMessages();
                updateMessagesList();
            }
        } else {
            chrome.storage.local.remove('selectedSequence');
            if (loadSequence) {
                messages = [];
                saveMessages();
                updateMessagesList();
            }
        }

        refreshVarDropdown();
    }
    clearMessagesButton.addEventListener('click', async function () {
        try {
            const stored = await chrome.storage.local.get([
                'automationState', 'isRunning'
            ]);
            const state = parsePopupState(stored.automationState);
            if (stored.isRunning || (state && state.status === 'RUNNING')) {
                throw new Error('Stop the active queue before clearing it.');
            }
            if (
                state &&
                typeof state.status === 'string' &&
                ['STOPPED', 'ATTENTION_REQUIRED'].includes(state.status) &&
                Array.isArray(state.queue) && state.queue.length > 0
            ) {
                // The user already explicitly requested Clear. Do not
                // require another modal confirmation before canonical discard.
                const result = await chrome.runtime.sendMessage({
                    action: 'discardStoppedQueue'
                });
                if (!result || result.ok !== true ||
                    result.discarded !== true) {
                    throw new Error(
                        result && result.error
                            ? result.error : 'Queue discard not acknowledged.'
                    );
                }
            }
            // The explicit stopped-queue discard, if needed, was acknowledged
            // above. Revalidate the live run and editable list under the same
            // exclusive canonical lock used by Add, Edit, Remove and Reorder.
            const committed = await commitEditableMutation(() => []);
            if (!committed) return;
            attentionReviewPending = false;
        } catch {
            statusIndicator.textContent =
                'Unable to clear the queue: ' + 'POPUP_CLEAR_FAILURE';
            statusIndicator.style.display = 'block';
            statusIndicator.style.background = '#ffebee';
            statusIndicator.style.color = '#b71c1c';
        }
    });

    saveSequenceButton.addEventListener('click', async function () {
        const baseName = autoGenerateNames
            ? 'Sequence ' + new Date().toISOString().replace(/[:.]/g, '-')
            : manualNameInput.value.trim();
        if (!baseName) {
            logStatus.textContent = 'Enter a sequence name before saving.';
            manualNameInput.focus();
            return;
        }
        let selectedName = baseName;
        let suffix = 2;
        while (Object.prototype.hasOwnProperty.call(savedSequences, selectedName)) {
            if (!autoGenerateNames) {
                logStatus.textContent = 'That sequence name already exists; choose another.';
                return;
            }
            selectedName = baseName + ' (' + suffix + ')';
            suffix += 1;
        }
        const next = { ...savedSequences, [selectedName]: [...messages] };
        try {
            await chrome.storage.local.set({ sequences: next });
            savedSequences = next;
            updateSequenceDropdown(selectedName);
        } catch {
            statusIndicator.textContent =
                'Unable to save sequence: ' + 'POPUP_SEQUENCE_SAVE_FAILURE';
            statusIndicator.style.display = 'block';
            statusIndicator.style.background = '#ffebee';
            statusIndicator.style.color = '#b71c1c';
        }
    });

    sequenceDropdown.addEventListener('change', function () {
        const selection = validSavedSequence(this.value);
        if (selection !== null) {
            chrome.storage.local.set({ selectedSequence: this.value });
            messages = [...selection];
            saveMessages();
            updateMessagesList();
            refreshVarDropdown();
        }
    });
    deleteSequenceButton.addEventListener('click', async function () {
        const name = sequenceDropdown.value;
        if (!name || !Object.hasOwn(savedSequences, name)) return;
        const next = { ...savedSequences };
        delete next[name];
        try {
            await chrome.storage.local.set({ sequences: next });
            savedSequences = next;
            updateSequenceDropdown();
        } catch {
            statusIndicator.textContent =
                'Unable to delete sequence: ' + 'POPUP_SEQUENCE_DELETE_FAILURE';
            statusIndicator.style.display = 'block';
            statusIndicator.style.background = '#ffebee';
            statusIndicator.style.color = '#b71c1c';
        }
    });

    function saveMessages() {
        chrome.storage.local.set({ messages: [...messages] }).catch(() => {
            statusIndicator.textContent =
                'Unable to save editable prompts: ' + 'POPUP_MESSAGES_SAVE_FAILURE';
            statusIndicator.style.display = 'block';
            statusIndicator.style.background = '#ffebee';
            statusIndicator.style.color = '#b71c1c';
        });
    }
});