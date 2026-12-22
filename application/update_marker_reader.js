// Read-only Chrome File System Access adapter. Not wired into a live worker.
// Directory permission is explicitly granted by the user; a marker is not approval.
(function(root){
'use strict';
const NAME='skipeon-update-generation.json',MAX=65536;
/** @param {(FileSystemDirectoryHandle & {queryPermission(options: {mode: 'read' | 'readwrite'}): Promise<PermissionState>}) | null | undefined} handle */
async function readMarkerFromDirectory(handle){
    if(!handle||handle.kind!=='directory'||typeof handle.queryPermission!=='function'||typeof handle.getFileHandle!=='function')return {status:'SETUP_REQUIRED'};
    try{
        if(await handle.queryPermission({mode:'read'})!=='granted')return {status:'PERMISSION_REQUIRED'};
        // Re-resolve the file on every observation. Do not cache a file handle
        // across atomic installer replacement or request permissions unattended.
        const h=await handle.getFileHandle(NAME,{create:false});
        if(!h||h.kind!=='file'||h.name!==NAME)return {status:'INVALID_FILE'};
        const file=await h.getFile();
        if(!Number.isSafeInteger(file.size)||file.size<=0||file.size>MAX)return {status:'INVALID_SIZE'};
        const text=await file.text();
        if(typeof text!=='string'||new TextEncoder().encode(text).length>MAX)return {status:'INVALID_SIZE'};
        const marker=JSON.parse(text);
        if(!marker||typeof marker!=='object'||Array.isArray(marker))return {status:'INVALID_MARKER'};
        return {status:'READ',marker};
    }catch(e){
        const errorName=(e!==null && (typeof e==='object'||typeof e==='function') && 'name' in e) ? e.name : undefined;
        return {status:errorName==='NotFoundError'?'MARKER_NOT_FOUND':errorName==='NotAllowedError'?'PERMISSION_REQUIRED':errorName==='SyntaxError'?'INVALID_MARKER':'READ_FAILED'};
    }
}
const api=Object.freeze({NAME,readMarkerFromDirectory});
if(typeof module!=='undefined'&&module.exports)module.exports=api;else (/** @type {typeof globalThis & {SkipeonUpdateMarkerReader?: typeof api}} */(root)).SkipeonUpdateMarkerReader=api;
})(globalThis);
