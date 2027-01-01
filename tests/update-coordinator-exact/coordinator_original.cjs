// Local update coordinator, wired to the candidate worker.
// No live installation or browser qualification is implied.
(function(root){
'use strict';
const SCHEMA='skipeon-local-update-v1';
const HASH=/^[a-f0-9]{64}$/;
const FILES=Object.freeze(['background.js','manifest.json','health.js','health.html','offscreen.js','offscreen.html','popup.js','popup.html','watchdog_worker.js','icons/icon.png','update_coordinator.js','update_marker_reader.js','update_handshake.js','update_transport.js']);
const versionParts=v=>{
    if(typeof v!=='string'||!/^(0|[1-9]\d{0,4})(\.(0|[1-9]\d{0,4})){1,3}$/.test(v))return null;
    const a=v.split('.').map(Number);if(a.some(x=>x>65535)||a.every(x=>x===0))return null;
    while(a.length<4)a.push(0);return a;
};
function newer(a,b){const x=versionParts(a),y=versionParts(b);if(!x||!y)return false;for(let i=0;i<4;i++)if(x[i]!==y[i])return x[i]>y[i];return false;}
function parseMarker(m,channel,extensionId){
    if(!m||typeof m!=='object'||Array.isArray(m)||m.schema!==SCHEMA||
        m.channel!==channel||m.extensionId!==extensionId||
        !['PREPARE','COMMITTED','ABORTED'].includes(m.phase)||!Number.isSafeInteger(m.generation)||m.generation<=0||
        !newer(m.toVersion,m.fromVersion)||!m.inventory||typeof m.inventory!=='object'||Array.isArray(m.inventory)||
        Object.keys(m.inventory).length!==FILES.length||FILES.some(f=>!Object.hasOwn(m.inventory,f)||typeof m.inventory[f]!=='string'||!HASH.test(m.inventory[f])))return null;
    if(Object.keys(m).sort().join(',')!==['schema','channel','extensionId','phase','generation','fromVersion','toVersion','inventory'].sort().join(','))return null;
    const inventory=Object.fromEntries(FILES.map(f=>[f,m.inventory[f]]));
    return {schema:SCHEMA,channel,extensionId,phase:m.phase,generation:m.generation,fromVersion:m.fromVersion,toVersion:m.toVersion,inventory};
}
function binding(m){return JSON.stringify({channel:m.channel,extensionId:m.extensionId,generation:m.generation,fromVersion:m.fromVersion,toVersion:m.toVersion,inventory:m.inventory});}
async function verifyPayload(m,readFile,sha256){
    try{
        for(const f of FILES){const data=await readFile(f);if(await sha256(data)!==m.inventory[f])return false;}
        return true;
    }catch(_){return false;}
}
function validReceipt(r){
    return r&&r.schema===SCHEMA&&Number.isSafeInteger(r.generation)&&r.generation>0&&
        ['PREPARED','RELOAD_RESERVED','VERIFIED','RELOAD_FAILED','ABORTED'].includes(r.phase)&&
        typeof r.binding==='string'&&HASH.test(r.checkpointHash)&&versionParts(r.fromVersion)&&newer(r.toVersion,r.fromVersion);
}
function createCoordinator(a){
    // a.withFence owns the canonical pause, not a separate Send lock.
    // It must fail closed if the durable admission fence cannot be held.
    // a.authorized checks the installer-controlled qualification receipt;
    // a marker or digest alone cannot establish release authorization.
    let chain=Promise.resolve();
    const tick=()=>{const run=chain.then(()=>a.withFence(step),()=>a.withFence(step));chain=run.catch(()=>{});return run;};
    async function step(fence){
        const result=(status,extra={})=>({status,...extra});
        const raw=await a.readMarker();
        const prior=await a.readReceipt();
        if(prior!=null&&!validReceipt(prior))return result('HOLD_INVALID_RECEIPT');
        const m=parseMarker(raw,a.channel,a.extensionId);
        if(!m)return result(prior&&!['VERIFIED','ABORTED'].includes(prior.phase)?'HOLD_MARKER_MISSING_OR_INVALID':'NO_ELIGIBLE_MARKER');
        if(!await a.authorized(m))return result('HOLD_UNAUTHORIZED_RELEASE');
        const key=binding(m);
        const same=Boolean(prior&&prior.binding===key&&prior.generation===m.generation);
        const id=await a.identity();
        if(!id||id.extensionId!==a.extensionId||id.workerVersion!==id.manifestVersion||
            !versionParts(id.workerVersion))return result('HOLD_RUNTIME_IDENTITY');
        if(prior&&m.generation<prior.generation)return result('HOLD_GENERATION_ROLLBACK');
        if(prior&&m.generation===prior.generation&&!same)return result('HOLD_GENERATION_CONFLICT');
        if(prior&&!['VERIFIED','ABORTED'].includes(prior.phase)&&!same)return result('HOLD_PRIOR_UPDATE_PENDING');
        if(m.phase==='ABORTED'){
            if(!same||!['PREPARED','ABORTED'].includes(prior.phase)||id.workerVersion!==m.fromVersion||typeof fence.releaseAborted!=='function')return result('HOLD_ABORT_UNSAFE');
            if(!await fence.releaseAborted(m,prior))return result('HOLD_ABORT_VERIFICATION');
            return result('ABORTED',{generation:m.generation});
        }
        if(same&&prior.phase==='ABORTED')return result('HOLD_ABORTED_GENERATION');
        if(same&&prior.phase==='RELOAD_FAILED')return result('HOLD_RELOAD_FAILED');
        if(same&&['RELOAD_RESERVED','VERIFIED'].includes(prior.phase)){
            if(id.workerVersion!==m.toVersion)return result('HOLD_RELOAD_NOT_VERIFIED');
            if(m.phase!=='COMMITTED'||!await verifyPayload(m,a.readFile,a.sha256))return result('HOLD_POST_RELOAD_INTEGRITY');
            if(prior.phase==='RELOAD_RESERVED'){
                const q=await fence.pauseAndInspect(m);
                if(!q||q.quiescent!==true||q.checkpointHash!==prior.checkpointHash)return result('HOLD_POST_RELOAD_CHECKPOINT');
                const latest=parseMarker(await a.readMarker(),a.channel,a.extensionId);
                if(!latest||latest.phase!=='COMMITTED'||binding(latest)!==key||!await a.authorized(latest))return result('HOLD_MARKER_CHANGED');
                await a.writeReceipt({...prior,phase:'VERIFIED',verifiedAt:a.now()});
            }
            if(await fence.releaseVerified(m.generation,m)===false)return result('HOLD_RELEASE_VERIFICATION');
            return result('VERIFIED',{generation:m.generation});
        }
        if(id.workerVersion!==m.fromVersion)return result('HOLD_WRONG_PREDECESSOR');
        if(m.phase==='COMMITTED'&&(!same||prior.phase!=='PREPARED'))return result('HOLD_NO_PREPARE_RECEIPT');
        const q=await fence.pauseAndInspect(m);
        if(!q||q.quiescent!==true||typeof q.checkpointHash!=='string'||!HASH.test(q.checkpointHash))return result('WAIT_QUIESCENCE');
        if(m.phase==='PREPARE'){
            if(same&&prior.checkpointHash!==q.checkpointHash)return result('HOLD_CHECKPOINT_CHANGED');
            if(!same)await a.writeReceipt({schema:SCHEMA,generation:m.generation,binding:key,fromVersion:m.fromVersion,toVersion:m.toVersion,phase:'PREPARED',checkpointHash:q.checkpointHash,preparedAt:a.now()});
            return result('PREPARED',{generation:m.generation});
        }
        if(q.checkpointHash!==prior.checkpointHash)return result('HOLD_CHECKPOINT_CHANGED');
        if(!await verifyPayload(m,a.readFile,a.sha256))return result('HOLD_PAYLOAD_INTEGRITY');
        const latest=parseMarker(await a.readMarker(),a.channel,a.extensionId);
        if(!latest||latest.phase!=='COMMITTED'||binding(latest)!==key||!await a.authorized(latest))return result('HOLD_MARKER_CHANGED');
        const final=await fence.pauseAndInspect(m);
        const current=await a.identity();
        if(!final||final.quiescent!==true||final.checkpointHash!==q.checkpointHash||
            current?.extensionId!==a.extensionId||current.workerVersion!==m.fromVersion||current.manifestVersion!==m.fromVersion)return result('HOLD_FINAL_FENCE');
        const reserved={...prior,phase:'RELOAD_RESERVED',reservedAt:a.now()};
        await a.writeReceipt(reserved);
        try{await a.reload();}catch(_){await a.writeReceipt({...reserved,phase:'RELOAD_FAILED',failedAt:a.now()});return result('HOLD_RELOAD_FAILED');}
        return result('RELOAD_RESERVED',{generation:m.generation});
    }
    return Object.freeze({tick});
}
const api=Object.freeze({SCHEMA,FILES,newer,parseMarker,binding,verifyPayload,createCoordinator});
if(typeof module!=='undefined'&&module.exports)module.exports=api;
else root.SkipeonUpdateCoordinator=api;
})(globalThis);
