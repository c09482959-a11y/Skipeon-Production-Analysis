// Internal bridge. No external messages, no enrollment by marker contents.
// The configured directory and authorization must be supplied by trusted
// local setup. This module cannot itself enroll a source or initiate a tick.
(function(root){
'use strict';
const U=typeof module!=='undefined'&&module.exports?require('./update_coordinator.js'):root.SkipeonUpdateCoordinator;
const R=typeof module!=='undefined'&&module.exports?require('./update_marker_reader.js'):root.SkipeonUpdateMarkerReader;
const HASH=/^[a-f0-9]{64}$/;
async function digest(v,cryptoApi){
    const bytes=typeof v==='string'?new TextEncoder().encode(v):v;
    return Array.from(new Uint8Array(await cryptoApi.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
}
function validAuthorization(a,m){
    return !!a&&a.schema==='skipeon-update-authorization-v1'&&
        a.channel===m.channel&&a.extensionId===m.extensionId&&a.generation===m.generation&&
        a.binding===U.binding(m)&&a.fromVersion===m.fromVersion&&a.toVersion===m.toVersion&&
        HASH.test(a.qualificationSHA256)&&a.primaryPassed===true&&a.identicalPassed===true&&
        a.predecessorInventory&&Object.keys(a.predecessorInventory).length===U.FILES.length&&
        U.FILES.every(f=>Object.hasOwn(a.predecessorInventory,f)&&HASH.test(a.predecessorInventory[f]));
}
function createHandshake(a){
    const marker=async()=>{
        const handle=await a.readDirectory();
        const result=await R.readMarkerFromDirectory(handle);
        return result.status==='READ'?result.marker:null;
    };
    const authorized=async m=>validAuthorization(await a.readAuthorization(),m);
    const hash=bytes=>digest(bytes,a.crypto);
    const bindingHash=m=>hash(U.binding(m));
    const readFile=async f=>{
        if(!U.FILES.includes(f))throw Error('UNEXPECTED_PAYLOAD_PATH');
        const handle=await a.readDirectory();
        if(!handle||handle.kind!=='directory'||await handle.queryPermission({mode:'read'})!=='granted')throw Error('READ_PERMISSION_REQUIRED');
        let dir=handle;
        const parts=f.split('/');
        for(const p of parts.slice(0,-1))dir=await dir.getDirectoryHandle(p,{create:false});
        const h=await dir.getFileHandle(parts.at(-1),{create:false});
        if(h.kind!=='file'||h.name!==parts.at(-1))throw Error('PAYLOAD_FILE_IDENTITY');
        const file=await h.getFile();
        if(!Number.isSafeInteger(file.size)||file.size<=0||file.size>32*1024*1024)throw Error('PAYLOAD_SIZE');
        return file.arrayBuffer();
    };
    const fresh=async(m,phase)=>{
        const latest=U.parseMarker(await marker(),a.channel,a.extensionId);
        return !!latest&&latest.phase===phase&&U.binding(latest)===U.binding(m)&&await authorized(latest);
    };
    async function pauseAndInspect(m){
        const h=await bindingHash(m);
        if(!await authorized(m))return {quiescent:false};
        // A COMMITTED marker never creates a new drain reservation.
        if(m.phase==='PREPARE'){
            if(!await fresh(m,'PREPARE')||!await a.requestDrain(m.generation,h))return {quiescent:false};
            await a.wakeController();
        }
        return a.inspectParked(m.generation,h);
    }
    const releaseVerified=async(generation,m)=>{
        if(generation!==m.generation||!await fresh(m,'COMMITTED')||
            !await U.verifyPayload(m,readFile,hash))return false;
        const id=await a.identity();
        if(id?.extensionId!==m.extensionId||id.workerVersion!==m.toVersion||id.manifestVersion!==m.toVersion)return false;
        return a.release({phase:'VERIFIED',generation,binding:U.binding(m),bindingHash:await bindingHash(m)});
    };
    const releaseAborted=async(m,prior)=>{
        if(!await fresh(m,'ABORTED'))return false;
        const auth=await a.readAuthorization();
        if(!validAuthorization(auth,m))return false;
        const id=await a.identity();
        if(id?.extensionId!==m.extensionId||id.workerVersion!==m.fromVersion||id.manifestVersion!==m.fromVersion)return false;
        if(!await U.verifyPayload({...m,inventory:auth.predecessorInventory},readFile,hash))return false;
        // The installer must have published a matching, owner-authorized
        // terminal rollback proof; the marker alone is never abort authority.
        const proof=await a.readAbortProof();
        if(!proof||proof.phase!=='ROLLED_BACK'||proof.binding!==U.binding(m)||
            proof.generation!==m.generation||proof.checkpointHash!==prior.checkpointHash||
            proof.predecessorInventoryHash!==await hash(JSON.stringify(Object.fromEntries(U.FILES.map(f=>[f,auth.predecessorInventory[f]])))))return false;
        if(!await fresh(m,'ABORTED')||!validAuthorization(await a.readAuthorization(),m))return false;
        return a.release({phase:'ABORTED',generation:m.generation,binding:U.binding(m),bindingHash:await bindingHash(m),checkpointHash:prior.checkpointHash});
    };
    const c=U.createCoordinator({
        channel:a.channel,extensionId:a.extensionId,readMarker:marker,authorized,
        readReceipt:a.readReceipt,writeReceipt:a.writeReceipt,identity:a.identity,
        readFile,sha256:hash,now:a.now,reload:a.reload,
        // This lock serializes update transactions; Send ownership still
        // belongs exclusively to the controller's canonical storage lock.
        withFence:fn=>a.withUpdateTransaction(()=>fn({pauseAndInspect,releaseVerified,releaseAborted}))
    });
    return Object.freeze({tick:c.tick});
}
const api=Object.freeze({createHandshake,validAuthorization,digest});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.SkipeonUpdateHandshake=api;
})(globalThis);
