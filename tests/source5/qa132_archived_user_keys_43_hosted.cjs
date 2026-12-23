'use strict';
const {stripTypedSendChangesFromHistoricalMutation}=require('./qa_v4_reconstitute_previous_immutable_source.cjs');
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),{webcrypto}=require('node:crypto');
const {TextEncoder}=require('node:util');
function native(source) {
 const s=source,a=s.indexOf('// QA1379_NATIVE_QA132_BROWSER_WEBCRYPTO_START'),
 b=s.indexOf('// QA1379_NATIVE_QA132_BROWSER_WEBCRYPTO_END',a);
 assert(a>=0&&b>a);
 const ctx=vm.createContext({crypto:webcrypto,TextEncoder,Uint8Array,Object,Array,Number,Math,JSON,Date,String,Reflect,Promise,Boolean,Error});
 vm.runInContext(s.slice(a,b)+'\n;globalThis.N=QA132_NATIVE_OCCURRENCE;',ctx);
 return ctx.N;
}
function snapshot(){
 const url='https://chatgpt.com/c/abc123';
 return {status:'RUNNING',phase:'READY',runEpoch:'E1',cyclesCompleted:0,currentMessage:null,sendAttempt:0,
  submissionClickLatchedAt:null,submittedUserTurnCommitted:false,submittedUserTurnKey:null,
  repeatSequence:['original prompt','next prompt'],queue:['next prompt'],
  unresolvedSubmissions:[{runEpoch:'E1',sourceTabId:17,sourceUrlAtSend:url,sourceClickIntentAt:100,
    replayAllowed:false,possibleSubmission:true,message:'original prompt'}],
  recentOccurrenceReceipts:[{runEpoch:'E1',cycle:1,ordinal:1,id:'E1/1/1',kind:'UNRESOLVED',messageSha256:'none'}],
  archiveSourceGuard:{schema:'ARCHIVE_SOURCE_PRE_SEND_GUARD_V1',runEpoch:'E1',
    sourceMessage:'original prompt',sourceUrl:url,sourceTabId:17,documentId:'doc',clickLatchedAt:100,
    sourceUserCount:0,sourceUserKeys:'[]',assistantCount:0}};
}
const path=require('node:path');
const cryptoNode=require('node:crypto');
const SHA=str=>cryptoNode.createHash('sha256').update(str,'utf8').digest('hex').toUpperCase();
const candidateSource=fs.readFileSync(path.resolve(__dirname,'../../application/background.js'),'utf8');
const currentKeySegment="  sourceKeys.some(key=>typeof key!=='string'||!key||key!==key.trim())||\n  new Set(sourceKeys).size!==sourceKeys.length||\n  JSON.stringify(sourceKeys)!==g.sourceUserKeys)return null;";
const priorKeySegment="  sourceKeys.some(key=>typeof key!=='string')||\n  JSON.stringify(sourceKeys)!==g.sourceUserKeys)return null;";
const newSegment="  !Number.isSafeInteger(g.clickLatchedAt)||g.clickLatchedAt<=0)return null;\n // The source producer serializes a complete observed user-turn key array.\n // Never reserve a later Send from malformed, noncanonical or mismatched\n // archived user-turn provenance, even when other source fields agree.\n /** @type {unknown} */\n let sourceKeys;\n try{sourceKeys=JSON.parse(g.sourceUserKeys);}catch{return null;}\n if(!Array.isArray(sourceKeys)||\n  sourceKeys.length!==g.sourceUserCount||\n  sourceKeys.some(key=>typeof key!=='string')||\n  JSON.stringify(sourceKeys)!==g.sourceUserKeys)return null;\n // Every record attributed";
const oldSegment="  !Number.isSafeInteger(g.clickLatchedAt)||g.clickLatchedAt<=0)return null;\n // Every record attributed";
assert.equal(SHA(candidateSource),'DC90C9D40DAF782C53F93C2862461893F47D28B5CE479A16F2F933ED1AF1C0D0');
assert.equal(candidateSource.split(currentKeySegment).length,2);
let priorSource=candidateSource.replace(currentKeySegment,priorKeySegment);
priorSource=stripTypedSendChangesFromHistoricalMutation(priorSource);
assert.equal(SHA(priorSource),'1AB73A7BF1516E721A84528A249D13AF0086FAFA2358D152621EE5AF6B8DB760');
assert.equal(priorSource.split(newSegment).length,2);
const predecessorSource=priorSource.replace(newSegment,oldSegment);
assert.equal(SHA(predecessorSource),'9F1E24786E86799E1CB93BFBDDC3FDD4A88659304C628C6C66FA09EA8CAC8951');
(async()=>{
 const old=native(predecessorSource),fixed=native(candidateSource);let pass=0;
 const yes=(cond,msg)=>{assert(cond,msg);pass++};
 for(const [count,keys] of [[0,'[]'],[1,'["turn-A"]'],[2,'["turn-A","turn-B"]']]){
  const s=snapshot();s.archiveSourceGuard.sourceUserCount=count;s.archiveSourceGuard.sourceUserKeys=keys;
  yes((await old.currentOccurrence(s))?.occurrenceId==='E1/1/2','old valid '+keys);
  yes((await fixed.currentOccurrence(s))?.occurrenceId==='E1/1/2','new valid '+keys);
 }
 const wrong=[
  ['non-JSON string','broken',0],['non-JSON truncated','[',0],['null','null',0],['JSON object','{}',0],
  ['JSON number','1',0],['JSON primitive','"x"',0],['array numeric item','[1]',1],
  ['array boolean item','[true]',1],['array null item','[null]',1],
  ['nested object item','[{}]',1],['nested array item','[[]]',1],
  ['count missing key','[]',1],['count too small','["turn-A"]',0],
  ['count too large','["turn-A"]',2],['whitespace alternate','[ ]',0],
  ['trailing whitespace','[] ',0],['alternate formatting','["turn-A", "turn-B"]',2]
 ];
 for(const [name,keys,count] of wrong){
  const s=snapshot();s.archiveSourceGuard.sourceUserKeys=keys;s.archiveSourceGuard.sourceUserCount=count;
  yes((await old.currentOccurrence(s))?.occurrenceId==='E1/1/2','predecessor accepted '+name);
  yes((await fixed.currentOccurrence(s))===null,'candidate denied '+name);
 }
 const w=snapshot();w.queue=['  '];w.repeatSequence=['original prompt','  '];
 yes(await fixed.currentOccurrence(w)===null,'whitespace prompt retained');
 const u=snapshot();u.runEpoch=' E1';u.archiveSourceGuard.runEpoch=' E1';u.unresolvedSubmissions[0].runEpoch=' E1';u.recentOccurrenceReceipts[0].runEpoch=' E1';u.recentOccurrenceReceipts[0].id=' E1/1/1';
 yes(await fixed.currentOccurrence(u)===null,'epoch rejection retained');
 const z=snapshot();z.archiveSourceGuard.sourceUrl='https://chatgpt.com/settings';z.unresolvedSubmissions[0].sourceUrlAtSend='https://chatgpt.com/settings';
 yes(await fixed.currentOccurrence(z)===null,'canonical URL rejection retained');
 console.log(JSON.stringify({passed:pass,predecessorUnsafeVariants:wrong.length,validOwnersPreserved:3,priorSafetyProtectionsPreserved:3}));
})().catch(e=>{console.error(e.stack||e);process.exitCode=1});
