'use strict';
// Isolation-only oracle. Never calls a signed-in Chrome profile or performs a Send.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const cp=require('node:child_process');
const crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..');
const manifest=JSON.parse(fs.readFileSync(path.join(__dirname,'V7O7_EXACT_SOURCE_NEGATIVES.json'),'utf8'));
const sourceFile=path.join(root,'application/background.js');
const originalCaseFile=path.join(root,'tests/g16/ORIGINAL/queue_regression_tests.js');
const source=fs.readFileSync(sourceFile,'utf8');
const runnerRaw=fs.readFileSync(originalCaseFile,'utf8');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
assert.equal(sha(source),manifest.candidateBackgroundSHA256,'SOURCE_SHA_DRIFT');
assert.equal(sha(runnerRaw),manifest.originalFixtureSHA256,'ORIGINAL_FIXTURE_SHA_DRIFT');
assert.equal(manifest.originalAssertionsWaived,0);
assert.equal(manifest.positiveCases,1);
assert.equal(manifest.adversarialNegativeCases,16);
assert.equal(manifest.mutationDetectionsRequired,6);
const runner=runnerRaw.replace(/\r\n/g,'\n');
const marker="    await test('Accepted rebound commits tab identity before it becomes active'";
const a=runner.indexOf(marker);
const b=runner.indexOf('    await test(',a+marker.length);
assert.ok(a>=0&&b>a,'EXACT_CASE143_NOT_FOUND');
const base=runner.slice(a,b);
const requiredOriginalAssertions=[
 'assert.equal(rebound.id,92);',
 'assert.equal(writes[0].tabId,92);',
 'assert.equal(state.tabId,92);',
 'assert.equal(ctx.lockedTabId,92);'
];
for(const statement of requiredOriginalAssertions)assert.ok(base.includes(statement),'ORIGINAL_ASSERTION_REMOVED_'+statement);
const originalExpected='        assert.equal(rebound.id,92);\n        assert.equal(writes[0].tabId,92);\n        assert.equal(state.tabId,92);\n        assert.equal(ctx.lockedTabId,92);';
const rejectedExpected='        assert.equal(rebound,null);\n        assert.equal(state.tabId,41);\n        assert.equal(ctx.lockedTabId,41);';
assert.equal(base.split(originalExpected).length,2);
const rejectedBase=base.replace(originalExpected,rejectedExpected);
const cases=[
 ['original_not_independently_closed',
  "query:async()=>[{id:92,windowId:8,\n                        url:'https://chatgpt.com/c/same',incognito:false}]",
  "query:async()=>[{id:41,url:'https://chatgpt.com/c/same'},\n                        {id:92,windowId:8,url:'https://chatgpt.com/c/same',incognito:false}]"],
 ['original_chrome_permission_error',
  "if(id===41)throw Error('No tab with id: 41');",
  "if(id===41)throw Error('CHROME_TAB_PERMISSION_DENIED');"],
 ['closed_tab_inventory_unavailable',
  "query:async()=>[{id:92,windowId:8,\n                        url:'https://chatgpt.com/c/same',incognito:false}]",
  "query:async()=>{throw Error('CHROME_TAB_INVENTORY_UNAVAILABLE')}"],
 ['replacement_wrong_conversation',
  "if(id===92)return {id:92,windowId:8,\n                            url:'https://chatgpt.com/c/same',incognito:false};",
  "if(id===92)return {id:92,windowId:8,\n                            url:'https://chatgpt.com/c/unrelated',incognito:false};"],
 ['replacement_incognito',
  "if(id===92)return {id:92,windowId:8,\n                            url:'https://chatgpt.com/c/same',incognito:false};",
  "if(id===92)return {id:92,windowId:8,\n                            url:'https://chatgpt.com/c/same',incognito:true};"],
 ['replacement_pending_navigation',
  "if(id===92)return {id:92,windowId:8,\n                            url:'https://chatgpt.com/c/same',incognito:false};",
  "if(id===92)return {id:92,windowId:8,\n                            url:'https://chatgpt.com/c/same',pendingUrl:'https://example.com',incognito:false};"],
 ['replacement_physical_id_mismatch',
  "if(id===92)return {id:92,windowId:8,\n                            url:'https://chatgpt.com/c/same',incognito:false};",
  "if(id===92)return {id:199,windowId:8,\n                            url:'https://chatgpt.com/c/same',incognito:false};"],
 ['replacement_not_found',
  "if(id===92)return {id:92,windowId:8,\n                            url:'https://chatgpt.com/c/same',incognito:false};",
  "if(id===92)throw Error('No tab with id: 92');"],
 ['candidate_wrong_rebound_route',
  "id:92,url:'https://chatgpt.com/c/same'\n            }),",
  "id:92,url:'https://chatgpt.com/c/unrelated'\n            }),"],
 ['durable_write_refused',
  "durable={...candidate,queue:[...candidate.queue]};\n                return true;",
  "return false;"],
 ['durable_postwrite_missing',
  "durable={...candidate,queue:[...candidate.queue]};\n                return true;",
  "return true;"],
 ['superseding_durable_owner',
  "durable={...candidate,queue:[...candidate.queue]};\n                return true;",
  "durable={...candidate,runEpoch:'successor-run',queue:[...candidate.queue]};\n                return true;"],
 ['manual_stop_durable_flag',"automationUserStop:false,","automationUserStop:true,"],
 ['controller_not_running',
  "isRunning:true,skipeonStopPriorityIntentV1:null",
  "isRunning:false,skipeonStopPriorityIntentV1:null"],
 ['priority_stop_emergency_intent',
  "isRunning:true,skipeonStopPriorityIntentV1:null",
  "isRunning:true,skipeonStopPriorityIntentV1:{schema:'skipeon-stop-priority-intent-v1',nonce:'stopped',recordedAt:42}"],
 ['postwrite_emergency_session_stop',
  "durable={...candidate,queue:[...candidate.queue]};\n                return true;",
  "durable={...candidate,queue:[...candidate.queue]};\n                await ctx.chrome.storage.session.set({skipeonStopRecoveryFenceV1:{schema:'stop',blocksAdmission:true}});\n                return true;"]
];
assert.equal(cases.length,16);
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'skipeon-v7o7-rebind-'));
const caseFile=path.join(temp,'tests/g16/ORIGINAL/queue_regression_tests.js');
const sourceCopy=path.join(temp,'tests/g16/background.js');
fs.mkdirSync(path.dirname(caseFile),{recursive:true});
const env={...process.env,SKI_QUEUE_CASE_ORDINAL:'143',SKIPEON_G16_OFFLINE_FIXTURE_ONLY:'1'};
function run(sourceText,caseBody) {
 fs.writeFileSync(sourceCopy,sourceText,'utf8');
 fs.writeFileSync(caseFile,runner.slice(0,a)+caseBody+runner.slice(b),'utf8');
 return cp.spawnSync(process.execPath,[caseFile],{
  cwd:temp,env,encoding:'utf8',timeout:24000,maxBuffer:4*1024*1024
 });
}
function requirePositive(r,subject){
 assert.equal(r.status,0,subject+': '+(r.stderr||'').slice(-600));
 assert.ok((r.stdout||'').includes('REGRESSION RESULTS: 1/1 passed'),subject);
 assert.ok((r.stdout||'').includes('PASS Accepted rebound commits tab identity before it becomes active'),subject);
}
function modifiedCase(id) {
 const record=cases.find(x=>x[0]===id);
 assert.ok(record,'UNKNOWN_NEGATIVE_'+id);
 const [,needle,replacement]=record;
 let fixture=rejectedBase;
 if(id==='postwrite_emergency_session_stop'){
  // A real Chrome storage.session API includes durable set, not get alone.
  // This specific negative must persist the injected emergency Stop before
  // the original postwrite admission check is allowed to inspect it.
  const writes='        const writes=[];';
  const session='session:{get:async()=>({skipeonStopRecoveryFenceV1:null})}';
  assert.equal(fixture.split(writes).length,2,'NEGATIVE_SESSION_STATE_ANCHOR');
  assert.equal(fixture.split(session).length,2,'NEGATIVE_SESSION_SET_ANCHOR');
  fixture=fixture.replace(writes,writes+'\n        const sessionRecords={skipeonStopRecoveryFenceV1:null};')
   .replace(session,'session:{get:async()=>({...sessionRecords}),set:async patch=>Object.assign(sessionRecords,patch)}');
 }
 assert.equal(fixture.split(needle).length,2,'NONUNIQUE_NEGATIVE_FIXTURE_'+id);
 return fixture.replace(needle,replacement);
}
function mutatedSource(id,needle,repl,where='rebound') {
 let start,stop;
 if(where==='postwrite'){
  start=source.indexOf('async function exactReadyPostwriteOwner(');
  stop=source.indexOf('\n}\n',start)+3;
 } else {
  start=source.indexOf('    const rebound = await findTargetChatTab(state);');
  stop=source.indexOf('    return rebound;',start);
 }
 assert.ok(start>0&&stop>start,'MISSING_MUTATION_SCOPE_'+id);
 const before=source.slice(0,start),scope=source.slice(start,stop);
 assert.equal(scope.split(needle).length,2,'NONUNIQUE_MUTATION_'+id);
 return before+scope.replace(needle,repl)+source.slice(stop);
}
const mutationPairs=[
 ['bypass_two_independent_old_tab_closure','!await independentlyConfirmClosedTab(state.tabId)','false','original_not_independently_closed'],
 ['bypass_new_tab_physical_id','physicallyConfirmed.id !== rebound.id','false','replacement_physical_id_mismatch'],
 ['bypass_new_tab_physical_url',
  'normalizeChatTargetUrl(physicallyConfirmed.url) !==\n                normalizeChatTargetUrl(state.targetUrl)',
  'false','replacement_wrong_conversation'],
 ['bypass_durable_postwrite_owner','if (!await exactReadyPostwriteOwner(next, stillExactReboundOwner))','if (false)','durable_postwrite_missing'],
 ['bypass_priority_stop_tombstone','control.skipeonStopPriorityIntentV1===null','true','priority_stop_emergency_intent','postwrite'],
 ['bypass_session_stop_tombstone','record.skipeonStopRecoveryFenceV1===null','true','postwrite_emergency_session_stop','postwrite']
];
assert.equal(mutationPairs.length,6);
try {
 requirePositive(run(source,base),'real-positive-closed-original-and-durable-commit');
 const positives=1;
 const negatives=[];
 for(const [name] of cases){
  requirePositive(run(source,modifiedCase(name)),name);
  negatives.push(name);
 }
 const mutations=[];
 for(const [name,needle,replacement,test,where] of mutationPairs){
  const out=run(mutatedSource(name,needle,replacement,where),modifiedCase(test));
  const detected=out.status!==0 &&
    (out.stderr||'').includes('FAIL Accepted rebound commits tab identity before it becomes active AssertionError');
  assert.ok(detected,'CRITICAL_REBIND_MUTANT_UNDETECTED_'+name+
    '\n'+(out.stderr||'').slice(-600)+'\n'+(out.stdout||'').slice(-200));
  mutations.push(name);
 }
 console.log(JSON.stringify({
  exactSourceSHA256:sha(source),originalRunnerSHA256:sha(runnerRaw),
  originalAssertionsWaived:0,positiveCasesPassed:positives,
  adversarialNegativesPassed:negatives.length,adversarialNegativesTotal:16,
  criticalMutantsDetected:mutations.length,criticalMutantsTotal:6,
  allPassed:true,negativeNames:negatives,mutantNames:mutations,
  userProfileTouched:false,physicalSends:0,releaseAuthority:false
 }));
} finally{
 fs.rmSync(temp,{recursive:true,force:true});
}
