(() => {
    const offscreenRoot = /** @type {typeof globalThis & {__CHATGPT_QUEUE_OFFSCREEN_WATCHDOG__?: boolean}} */ (globalThis);
    if (offscreenRoot.__CHATGPT_QUEUE_OFFSCREEN_WATCHDOG__) return;
    offscreenRoot.__CHATGPT_QUEUE_OFFSCREEN_WATCHDOG__ = true;

    // Diagnostic heartbeat is independent of the queue watchdog.
    /** @type {ReturnType<typeof setInterval> | null} */
    let diagnosticTimer=null;
    let diagnosticPreferenceRevision=0;
    /** @param {unknown} on */
    function configureDiagnosticHeartbeat(on){
        if(diagnosticTimer!==null){clearInterval(diagnosticTimer);diagnosticTimer=null;}
        if(on===true){
            const tick=()=>chrome.runtime.sendMessage({action:'productionDiagnosticHeartbeat'}).catch(()=>{});
            void tick();diagnosticTimer=setInterval(tick,5000);
        }
    }
    if(chrome.storage?.local && chrome.storage?.onChanged){
        const initialRevision=diagnosticPreferenceRevision;
        chrome.storage.local.get('skipeonDetailedDiagnostics').then(d=>{
            if(initialRevision===diagnosticPreferenceRevision) configureDiagnosticHeartbeat(d.skipeonDetailedDiagnostics);
        }).catch(()=>{});
        chrome.storage.onChanged.addListener((changes,area)=>{
            if(area==='local' && Object.hasOwn(changes,'skipeonDetailedDiagnostics')){
                diagnosticPreferenceRevision++;
                configureDiagnosticHeartbeat(changes.skipeonDetailedDiagnostics.newValue);
            }
        });
    }
    /** @type {Worker | null} */
    let worker = null;
    let lastWorkerTickAt = 0;

    /** @param {string | undefined} reason */
    const send = (reason) => {
        chrome.runtime.sendMessage({
            action: 'watchdogHeartbeat',
            reason: reason || 'tick',
            at: Date.now()
        }).catch(() => {});
    };

    const retireWorker = () => {
        const obsolete = worker;
        worker = null;
        lastWorkerTickAt = 0;
        if (obsolete && typeof obsolete.terminate === 'function') {
            try { obsolete.terminate(); } catch { /* A failed obsolete-worker termination must not restore it as the active worker. */ }
        }
    };

    const startWorker = () => {
        try {
            const candidate = new Worker('watchdog_worker.js');
            worker = candidate;
            lastWorkerTickAt = Date.now();
            candidate.onmessage = () => {
                if (worker !== candidate) return;
                lastWorkerTickAt = Date.now();
                send('worker-tick');
            };
            candidate.onerror = () => {
                if (worker !== candidate) return;
                retireWorker();
                send('worker-error');
            };
        } catch {
            retireWorker();
        }
    };

    startWorker();
    send('offscreen-load');

    // A missing, failed or silent watchdog Worker is automatically replaced
    // at a bounded cadence. The fallback heartbeat also wakes the canonical
    // controller; it cannot create an additional queue execution owner.
    setInterval(() => {
        if (!worker || Date.now() - lastWorkerTickAt > 45000) {
            retireWorker();
            startWorker();
            send('offscreen-worker-recovered');
        }
    }, 30000);
})();
