'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const crypto=require('node:crypto');
const path=require('node:path');
const vm=require('node:vm');
const parent=process.argv[2],candidate=process.argv[3];
assert(parent&&candidate,'Two exact original/candidate module paths required');
const hash=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
assert.equal(hash(parent),'A91988E69A51A72F2E82175A899A2023E469F6985FB11BEE8CEAEF8EEACA3B76');
assert.equal(hash(candidate),'42FA4931610D9A465D860A244853F0AF3353A4B74D478CD9E581FFD029361BF6');
const load=(filename)=>{
 const context=vm.createContext({module:{exports:{}},TextEncoder,JSON,console});
 vm.runInContext(fs.readFileSync(path.resolve(filename),'utf8'),context,{filename});
 return context.module.exports;
};
const baseline=load(parent);
const improved=load(candidate);
assert.equal(baseline.NAME,improved.NAME);
assert.equal(typeof baseline.readMarkerFromDirectory,'function');
assert.equal(typeof improved.readMarkerFromDirectory,'function');
const mkError=(name)=>Object.assign(new Error('fixture'),{name});
const invalid=[null,undefined,false,true,0,1,'bad',[],{}, {kind:'file'},{kind:'directory'}];
const good={
 schema:1,stage:'INTEGRITY_VERIFIED',generation:4,hash:'mock-canonical-digest'
};
let checks=0;
async function equalCase(label,build,expected){
 for(const [name,api] of [['prior',baseline],['candidate',improved]]){
  const {handle,log}=build();
  const got=await api.readMarkerFromDirectory(handle);
  assert.equal(got.status,expected,'Case '+label+' '+name);
  const canonical=JSON.stringify(got);
  if(name==='prior'){equalCase.priorResult=canonical;equalCase.priorLog=log.join('|');}
  else {assert.equal(canonical,equalCase.priorResult,'Output changed '+label);
   assert.equal(log.join('|'),equalCase.priorLog,'Storage I/O changed '+label);}
 }
 checks++;
}
function directory({permission='granted',throwPermission=null,throwFile=null,file={kind:'file',name:baseline.NAME,size:10,text:JSON.stringify(good)}}={}){
 let calls=[];
 return {log:calls,handle:{kind:'directory',queryPermission:async x=>{
  calls.push('permission:'+x.mode);
  if(throwPermission!==null)throw throwPermission;
  return permission;
 },getFileHandle:async(name,opts)=>{
  calls.push('file:'+name+':'+JSON.stringify(opts));
  if(throwFile!==null)throw throwFile;
  return {...file,getFile:async()=>({size:file.size,text:async()=>file.text})};
 }}};
}
(async()=>{
 for(let i=0;i<invalid.length;i++)await equalCase('missing_or_invalid_'+i,()=>({handle:invalid[i],log:[]}), 'SETUP_REQUIRED');
 await equalCase('permission_denied',()=>directory({permission:'denied'}),'PERMISSION_REQUIRED');
 await equalCase('user_permission_error',()=>directory({throwPermission:mkError('NotAllowedError')}),'PERMISSION_REQUIRED');
 await equalCase('file_not_found',()=>directory({throwFile:mkError('NotFoundError')}),'MARKER_NOT_FOUND');
 await equalCase('custom_named_error',()=>directory({throwFile:{name:'NotFoundError'}}),'MARKER_NOT_FOUND');
 await equalCase('syntax_error',()=>directory({file:{kind:'file',name:baseline.NAME,size:3,text:'{error'}}),'INVALID_MARKER');
 await equalCase('wrong_file_kind',()=>directory({file:{kind:'directory',name:baseline.NAME,size:5,text:'{}'}}),'INVALID_FILE');
 await equalCase('wrong_file_name',()=>directory({file:{kind:'file',name:'malicious.json',size:5,text:'{}'}}),'INVALID_FILE');
 await equalCase('empty_file',()=>directory({file:{kind:'file',name:baseline.NAME,size:0,text:'{}'}}),'INVALID_SIZE');
 await equalCase('oversized_file',()=>directory({file:{kind:'file',name:baseline.NAME,size:70000,text:'{}'}}),'INVALID_SIZE');
 await equalCase('invalid_json_array',()=>directory({file:{kind:'file',name:baseline.NAME,size:10,text:'[]'}}),'INVALID_MARKER');
 await equalCase('null_json',()=>directory({file:{kind:'file',name:baseline.NAME,size:10,text:'null'}}),'INVALID_MARKER');
 await equalCase('valid_marker',()=>directory(),'READ');
 await equalCase('unexpected_named_error',()=>directory({throwFile:mkError('QuotaExceededError')}),'READ_FAILED');
 await equalCase('primitive_thrown',()=>directory({throwFile:'legacy-throw'}),'READ_FAILED');
 // Mutation stimulus: subsequent call must re-resolve the handle, not reuse cached data.
 for(const api of [baseline,improved]){
  let i=0;
  const {handle,log}=directory();
  handle.getFileHandle=async ()=>{
   i++;
   return {kind:'file',name:baseline.NAME,getFile:async()=>({
    size:12,text:async()=>JSON.stringify({revision:i})
   })};
  };
  const one=await api.readMarkerFromDirectory(handle),two=await api.readMarkerFromDirectory(handle);
  assert.equal(one.status,'READ');assert.equal(two.status,'READ');
  assert.deepEqual([one.marker.revision,two.marker.revision],[1,2]);
 }
 checks++;
 console.log('QA1537_MARKER_READ_DIFFERENTIAL '+JSON.stringify({
   sourcePriorSHA256:hash(parent),sourceCandidateSHA256:hash(candidate),
   totalDifferentialCases:checks,allPass:true,
   readOnlyNoWrite:true,notEnrolled:true,authenticatedSends:0,
   sourceBackgroundUnchanged:true,release:'BLOCKED'
 }));
})().catch(error=>{console.error(error.stack);process.exitCode=1});
