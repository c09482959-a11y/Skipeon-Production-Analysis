
'use strict';
const {stripTypedSendChangesFromHistoricalMutation}=require('./qa_v4_reconstitute_previous_immutable_source.cjs');
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm'),{webcrypto}=require('node:crypto');
const {TextEncoder}=require('node:util');
function native(s){
 const a=s.indexOf('// QA1379_NATIVE_QA132_BROWSER_WEBCRYPTO_START'),b=s.indexOf('// QA1379_NATIVE_QA132_BROWSER_WEBCRYPTO_END',a);
 assert(a>=0&&b>a);
 const ctx=vm.createContext({crypto:webcrypto,TextEncoder,Uint8Array,Object,Array,Number,Math,JSON,Date,String,Reflect,Promise,Boolean,Error,Set});
 vm.runInContext(s.slice(a,b)+'\n;globalThis.N=QA132_NATIVE_OCCURRENCE;',ctx);
 return ctx.N;
}
function fixture(){
 const url='https://chatgpt.com/c/abc123';
 return {status:'RUNNING',phase:'READY',runEpoch:'E1',cyclesCompleted:0,currentMessage:null,sendAttempt:0,submissionClickLatchedAt:null,
 submittedUserTurnCommitted:false,submittedUserTurnKey:null,repeatSequence:['old','next'],queue:['next'],
 unresolvedSubmissions:[{runEpoch:'E1',sourceTabId:17,sourceUrlAtSend:url,sourceClickIntentAt:100,replayAllowed:false,possibleSubmission:true,message:'old'}],
 recentOccurrenceReceipts:[{runEpoch:'E1',cycle:1,ordinal:1,id:'E1/1/1',kind:'UNRESOLVED',messageSha256:'none'}],
 archiveSourceGuard:{schema:'ARCHIVE_SOURCE_PRE_SEND_GUARD_V1',runEpoch:'E1',sourceMessage:'old',sourceUrl:url,sourceTabId:17,documentId:'doc',clickLatchedAt:100,
 sourceUserCount:0,sourceUserKeys:'[]',assistantCount:0}}
}
(async()=>{
 const candidateSource=fs.readFileSync(require('node:path').resolve(__dirname,'../../application/background.js'),'utf8');
 const previousSegment="  sourceKeys.some(key=>typeof key!=='string')||\n  JSON.stringify(sourceKeys)!==g.sourceUserKeys)return null;";
 const candidateSegment="  sourceKeys.some(key=>typeof key!=='string'||!key||key!==key.trim())||\n  new Set(sourceKeys).size!==sourceKeys.length||\n  JSON.stringify(sourceKeys)!==g.sourceUserKeys)return null;";
 assert.equal(require('node:crypto').createHash('sha256').update(candidateSource).digest('hex').toUpperCase(),'DC90C9D40DAF782C53F93C2862461893F47D28B5CE479A16F2F933ED1AF1C0D0');
 assert.equal(candidateSource.split(candidateSegment).length,2);
 let originalSource=candidateSource.replace(candidateSegment,previousSegment);
 originalSource=stripTypedSendChangesFromHistoricalMutation(originalSource);
assert.equal(require('node:crypto').createHash('sha256').update(originalSource).digest('hex').toUpperCase(),'1AB73A7BF1516E721A84528A249D13AF0086FAFA2358D152621EE5AF6B8DB760');
 const old=native(originalSource),fresh=native(candidateSource);
 let passes=0;
 function good(ok,name){assert(ok,name);passes++;}
 for(const keys of [[],['u1'],['u1','u2'],['u1','u2','u3']]){
 const s=fixture();s.archiveSourceGuard.sourceUserCount=keys.length;s.archiveSourceGuard.sourceUserKeys=JSON.stringify(keys);
 good((await old.currentOccurrence(s))?.occurrenceId==='E1/1/2','old valid '+keys);
 good((await fresh.currentOccurrence(s))?.occurrenceId==='E1/1/2','new valid '+keys);
 }
 const wrong=[['empty ID',['']],['whitespace ID',[' ']],['leading whitespace',[' u1']],['trailing whitespace',['u1 ']],['duplicate keys',['u1','u1']],['duplicate triple',['u1','u2','u1']]];
 for(const [name,keys] of wrong){
  const s=fixture();s.archiveSourceGuard.sourceUserCount=keys.length;s.archiveSourceGuard.sourceUserKeys=JSON.stringify(keys);
  good((await old.currentOccurrence(s))?.occurrenceId==='E1/1/2','old admits '+name);
  good(await fresh.currentOccurrence(s)===null,'new rejects '+name);
 }
 console.log(JSON.stringify({passed:passes,predecessorUnsafeCases:wrong.length,validSourceCases:4}));
})().catch(e=>{console.error(e.stack||e);process.exitCode=1});
