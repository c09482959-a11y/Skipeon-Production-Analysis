// Shared between the packaged setup page and service worker. One
// user-selected file only. No native host, directory scan or network.
(function(){
    const FILE='skipeon-production-live.json';
    const DB='skipeon-production-live-file-v1';
    const LOCK='skipeon-production-live-file-lock-v1';
    /** @template T @param {IDBTransactionMode} mode @param {(store: IDBObjectStore)=>IDBRequest<T>} action @returns {Promise<T|undefined>} */
    function access(mode,action) {
        return new Promise((resolve,reject)=>{
            const open=indexedDB.open(DB,1);
            open.onupgradeneeded=()=>open.result.createObjectStore('settings');
            open.onerror=()=>reject(new Error('DIAGNOSTIC_DB_OPEN_FAILED'));
            open.onblocked=()=>reject(new Error('DIAGNOSTIC_DB_BLOCKED'));
            open.onsuccess=()=>{
                const db=open.result;
                /** @type {IDBTransaction | undefined} */
                let tx;
                /** @type {T | undefined} */
                let result;
                try {
                    tx=db.transaction('settings',mode);
                    const request=action(tx.objectStore('settings'));
                    request.onsuccess=()=>{result=request.result;};
                    tx.oncomplete=()=>{db.close();resolve(result);};
                    tx.onabort=tx.onerror=()=>{db.close();reject(new Error('DIAGNOSTIC_DB_TRANSACTION_FAILED'));};
                } catch {db.close();reject(new Error('DIAGNOSTIC_DB_TRANSACTION_FAILED'));}
            };
        });
    }
    const get=()=>access('readonly',store=>store.get('file'));
    const enabled=async()=> (await chrome.storage.local.get('skipeonDetailedDiagnostics')).skipeonDetailedDiagnostics===true;
    /** @typedef {FileSystemFileHandle & {queryPermission(options:{mode:'read'|'readwrite'}):Promise<PermissionState>}} AuthorizedDiagnosticFile */
    /** @param {AuthorizedDiagnosticFile|null|undefined} h @returns {h is AuthorizedDiagnosticFile} */
    const valid=h=>Boolean(h && h.kind==='file' && h.name===FILE &&
        typeof h.queryPermission==='function' && typeof h.createWritable==='function');
    /** @template T @param {()=>Promise<T>} f @returns {Promise<T|{status:string}>} */
    const locked=async f=>{
        if(!globalThis.navigator?.locks?.request) throw new Error('DIAGNOSTIC_LOCK_UNAVAILABLE');
        return navigator.locks.request(LOCK,{mode:'exclusive',ifAvailable:true},
            lock=>lock?f():{status:'BUSY'});
    };
    /** @param {AuthorizedDiagnosticFile|null|undefined} handle */
    async function configure(handle) {
        if(!valid(handle)) return {status:'WRONG_FILENAME'};
        return locked(async()=>{
            if(!await enabled()) return {status:'DIAGNOSTICS_OFF'};
            if(await handle.queryPermission({mode:'readwrite'})!=='granted') return {status:'PERMISSION_REQUIRED'};
            await access('readwrite',s=>s.put(handle,'file'));
            return {status:'ENABLED'};
        });
    }
    /** @param {()=>Promise<{schema:string,scope:string,deliveryProvenByReport:boolean,collectedAt:number}>} snapshot */
    async function write(snapshot) {
        try {
            return await locked(async()=>{
                if(!await enabled()) return {status:'DIAGNOSTICS_OFF'};
                const handle=await get();
                if(handle===undefined) return {status:'FILE_SETUP_REQUIRED'};
                if(!valid(handle)) return {status:'INVALID_HANDLE'};
                if(await handle.queryPermission({mode:'readwrite'})!=='granted') return {status:'PERMISSION_REQUIRED'};
                const report=await snapshot();
                if(!report || report.schema!=='skipeon-production-diagnostic-v1' ||
                    report.scope!=='DURABLE_AND_WORKER_METADATA_ONLY' ||
                    report.deliveryProvenByReport!==false) return {status:'INVALID_REPORT'};
                const body=JSON.stringify(report,null,2)+'\n';
                if(body.length>4*1024*1024) return {status:'REPORT_TOO_LARGE'};
                let stream;
                try {
                    if(!await enabled()) return {status:'DIAGNOSTICS_OFF'};
                    stream=await handle.createWritable({keepExistingData:false});
                    await stream.write(body);
                    if(!await enabled()) {await stream.abort();return {status:'DIAGNOSTICS_OFF'};}
                    await stream.close();
                    return {status:'WRITTEN',collectedAt:report.collectedAt,writtenAt:Date.now()};
                } catch {
                    try {if(stream) await stream.abort();} catch { /* Abort failure must not override the recorded diagnostic write failure. */ }
                    return {status:'WRITE_FAILED'};
                }
            });
        } catch { return {status:'FILE_ACCESS_UNAVAILABLE'}; }
    }
    const healthDiagnosticApi=Object.freeze({FILE,configure,write});
    (/** @type {typeof globalThis & {SkipeonLiveDiagnosticFile?: typeof healthDiagnosticApi}} */ (globalThis)).SkipeonLiveDiagnosticFile=healthDiagnosticApi;
})();

if(typeof document!=='undefined') {
    const status=(/** @type {HTMLElement} */ (document.getElementById('live-status')));
    const out=(/** @type {HTMLElement} */ (document.getElementById('health')));
    const enable=(/** @type {HTMLButtonElement} */ (document.getElementById('live-enable')));
    const pickerWindow=(/** @type {Window & {
        showSaveFilePicker?: (options:{suggestedName:string,types:object[],excludeAcceptAllOption:boolean})=>Promise<FileSystemFileHandle & {queryPermission(options:{mode:'read'|'readwrite'}):Promise<PermissionState>}>,
        showDirectoryPicker?: (options:{mode:'readwrite'})=>Promise<FileSystemDirectoryHandle>
    }} */ (window));
    const diagnosticApi=(/** @type {typeof globalThis & {SkipeonLiveDiagnosticFile: {
        FILE:string, configure:(handle:FileSystemFileHandle & {queryPermission(options:{mode:'read'|'readwrite'}):Promise<PermissionState>})=>Promise<{status:string}>
    }}} */ (globalThis)).SkipeonLiveDiagnosticFile;
    const updateTransportApi=(/** @type {typeof globalThis & {
        SkipeonUpdateTransport:{enroll:(handle:FileSystemDirectoryHandle,raw:string)=>Promise<string>}
    }} */ (globalThis)).SkipeonUpdateTransport;
    // Only one diagnostic-read request may remain outstanding. MV3 worker
    // activation can be slow after extension Reload; the five-second
    // refresh timer must not pile up duplicate read requests or leave the
    // page displaying an unexplained initial "Checking..." indefinitely.
    // This is a read-only UI guard and never authorizes Send or recovery.
    /** @type {Promise<void>|null} */
    let refreshInFlight=null;
    let forcedRefreshPending=false;
    // MV3 activation can leave read-only messages pending. Bound each logical
    // diagnostic observation and retry with increasing cooldown; never issue
    // additional requests on each five-second UI timer while the prior one
    // is unresolved. A timed-out Chrome Promise may settle late, but it cannot
    // mutate this page after the deadline because Promise.race owns the result.
    let workerDeadlineFailures=0;
    let workerRetryNotBefore=0;
    // Timeouts release the logical owner, not Chrome's underlying promise.
    // Never accumulate more than two unresolved physical diagnostic calls.
    let physicalDiagnosticReadsOutstanding=0;
    const MAX_UNSETTLED_DIAGNOSTIC_READS=2;
    const WORKER_DIAGNOSTIC_READ_DEADLINE_MS=30000;
    // Never create a third unresolved Chrome diagnostic request. If Chrome
    // abandons two requests forever, the health page alone may reinitialize
    // after a sustained stall. Session-local budgets prevent a reload loop.
    const DIAGNOSTIC_PAGE_RELOAD_KEY='skipeon-health-readonly-recovery-v1';
    const DIAGNOSTIC_PAGE_STALL_GRACE_MS=120000;
    const DIAGNOSTIC_PAGE_RELOAD_WINDOW_MS=60*60*1000;
    const DIAGNOSTIC_PAGE_MAX_RELOADS_PER_WINDOW=2;
    let saturatedReadSince=0;
    let pageRecoveryReloadRequested=false;
    const recoverReadOnlyHealthPage=()=>{
        // Only one navigation request is allowed from each page instance,
        // even when the tab has a slow or hung top-level navigation.
        if(pageRecoveryReloadRequested) return true;
        const now=Date.now();
        if(!saturatedReadSince) saturatedReadSince=now;
        if(now-saturatedReadSince<DIAGNOSTIC_PAGE_STALL_GRACE_MS ||
           document.visibilityState!=='visible' ||
           enable.disabled) return false;
        try {
            let state;
            try {state=JSON.parse(sessionStorage.getItem(DIAGNOSTIC_PAGE_RELOAD_KEY)||'null');}
            catch {state=null;}
            const fresh=state && Number.isSafeInteger(state.since) &&
                Number.isSafeInteger(state.count) &&
                state.count>=0 && now>=state.since &&
                now-state.since<DIAGNOSTIC_PAGE_RELOAD_WINDOW_MS;
            const since=fresh?state.since:now;
            const count=fresh?state.count:0;
            if(count>=DIAGNOSTIC_PAGE_MAX_RELOADS_PER_WINDOW){
                status.textContent='Diagnostic reads remain unresponsive; manual refresh is available.';
                return false;
            }
            sessionStorage.setItem(DIAGNOSTIC_PAGE_RELOAD_KEY,
                JSON.stringify({since,count:count+1}));
            window.location.reload(); // only this health page; NEVER the extension.
            pageRecoveryReloadRequested=true;
            return true;
        } catch {
            status.textContent='Diagnostic reads remain unresponsive; manual refresh is available.';
            return false;
        }
    };
    const refresh=(force=false)=>{
        if(refreshInFlight) {
            if(force) forcedRefreshPending=true;
            return refreshInFlight;
        }
        if(!force && Date.now()<workerRetryNotBefore)
            return Promise.resolve();
        if(physicalDiagnosticReadsOutstanding>=MAX_UNSETTLED_DIAGNOSTIC_READS) {
            status.textContent='Diagnostic worker still unresponsive; waiting for pending reads to settle.';
            void recoverReadOnlyHealthPage();
            return Promise.resolve();
        }
        saturatedReadSince=0;
        // Defer the request until after installing the single-flight owner,
        // including when chrome.runtime.sendMessage throws synchronously.
        const work=Promise.resolve().then(async()=>{
            let deadlineTimer=null;
            const slow=setTimeout(()=>{
                if(refreshInFlight===work)
                    status.textContent='Diagnostic worker response delayed; waiting for the current request.';
            },15000);
            try {
                physicalDiagnosticReadsOutstanding++;
                const pending=Promise.resolve().then(()=>
                    chrome.runtime.sendMessage({action:'productionLiveDiagnosticStatus',force})
                );
                // Separate settlement observer: timeout alone cannot decrement
                // an underlying Chrome call that has not actually settled.
                void pending.then(
                    ()=>{physicalDiagnosticReadsOutstanding--;},
                    ()=>{physicalDiagnosticReadsOutstanding--;}
                );
                const result=await Promise.race([
                    pending,
                    new Promise((_,reject)=>{
                        deadlineTimer=setTimeout(()=>reject(new Error('DIAGNOSTIC_WORKER_READ_DEADLINE')),WORKER_DIAGNOSTIC_READ_DEADLINE_MS);
                    })
                ]);
                if(refreshInFlight!==work) return;
                if(!result?.ok) throw new Error('UNAVAILABLE');
                workerDeadlineFailures=0;
                workerRetryNotBefore=0;
                status.textContent=result.mirror.status+
                    (Number.isSafeInteger(result.mirror.lastSuccessfulWriteAt)?' — last write '+new Date(result.mirror.lastSuccessfulWriteAt).toLocaleTimeString():'');
                out.textContent=JSON.stringify(result.report,null,2);
            } catch (error) {
                if(refreshInFlight===work) {
                    if((/** @type {Error} */ (error))?.message==='DIAGNOSTIC_WORKER_READ_DEADLINE') {
                        workerDeadlineFailures=Math.min(workerDeadlineFailures+1,5);
                        const waitMs=Math.min(5*60*1000,30000*2**(workerDeadlineFailures-1));
                        workerRetryNotBefore=Date.now()+waitMs;
                        status.textContent='Diagnostic worker response timed out; retrying after a bounded cooldown.';
                    } else {
                        status.textContent='Diagnostic worker unavailable.';
                    }
                }
            } finally {
                clearTimeout(slow);
                if(deadlineTimer!==null) clearTimeout(deadlineTimer);
                if(refreshInFlight===work) {
                    refreshInFlight=null;
                    if(forcedRefreshPending) {
                        forcedRefreshPending=false;
                        void refresh(true);
                    }
                }
            }
        });
        refreshInFlight=work;
        return work;
    };
    enable.addEventListener('click',async()=>{
        enable.disabled=true;
        try {
            if(typeof pickerWindow.showSaveFilePicker!=='function') {
                status.textContent='Chrome file picker unavailable.';return;
            }
            const handle=await pickerWindow.showSaveFilePicker({
                suggestedName:diagnosticApi.FILE,
                types:[{description:'Production diagnostic JSON',accept:{'application/json':['.json']}}],
                excludeAcceptAllOption:true
            });
            const result=await diagnosticApi.configure(handle);
            status.textContent=result.status;
            if(result.status==='ENABLED') await refresh(true);
        } catch {status.textContent='File selection cancelled or permission unavailable.';}
        finally {enable.disabled=false;}
    });
    const updateButton=(/** @type {HTMLButtonElement} */(document.getElementById('update-enroll'))),updateKey=(/** @type {HTMLInputElement} */(document.getElementById('update-key'))),updateStatus=document.getElementById('update-status');
    if(updateButton&&updateKey&&updateStatus) updateButton.addEventListener('click',async()=>{
        updateButton.disabled=true;
        const raw=updateKey.value.trim();updateKey.value='';
        try{
            if(!/^[a-f0-9]{64}$/.test(raw)||typeof pickerWindow.showDirectoryPicker!=='function'){updateStatus.textContent='Valid installer key and directory picker required.';return;}
            const dir=await pickerWindow.showDirectoryPicker({mode:'readwrite'});
            const status=await updateTransportApi.enroll(dir,raw);
            updateStatus.textContent=status;
            if(['ENROLLED','RECONNECTED'].includes(status)) await chrome.runtime.sendMessage({action:'productionUpdateStatus'});
        }catch{updateStatus.textContent='Update enrollment unavailable or cancelled.';}
        finally{updateButton.disabled=false;}
    });
    void refresh();
    setInterval(()=>{if(!enable.disabled) void refresh();},5000);
}
