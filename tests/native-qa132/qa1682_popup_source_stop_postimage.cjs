'use strict';
const fs=require('node:fs'),path=require('node:path'),
 cp=require('node:child_process'),crypto=require('node:crypto');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex').toUpperCase();
const previous=cp.execFileSync('git',[
 'show','774d9eeb3b22028ca84456582ad93a89d322bd67:application/popup.js'
],{cwd:root,windowsHide:true,timeout:20000,maxBuffer:2*1024*1024});
const candidate=fs.readFileSync(path.join(root,'application/popup.js'));
const beforeSHA='588F108DB4F5F087C9DF92E4B2EE6C0046D871D11C80054CD9B167DB2B7D7A62',
 afterSHA='45DE176071F56595D42843ABF9FD51DBA99AF5C2BE98DFEAD5480E63C80E206D';
assert.equal(sha(previous),beforeSHA,'Frozen QA1680 popup parent changed');
assert.equal(sha(candidate),afterSHA,'Exact QA1682 popup source mismatch');
let reverted=candidate.toString('utf8');
function reverse(next,prior){
 const n=reverted.split(next).length-1;
 assert.equal(n,1,'Expected exactly one approved typed source delta: '+next.slice(0,64));
 reverted=reverted.replace(next,prior);
}
reverse("     *   status?:string, phase?:string, queue?:string[],\n     *   tabId?:number,targetUrl?:string,stopPriorityIntentNonce?:string,\n",
"     *   status?:string, phase?:string, queue?:string[],\n");
reverse("const state = /** @type {PopupInitialDurableState|null} */\n                (data.automationState);",
"const state = data.automationState;");
reverse("const previous = /** @type {PopupInitialDurableState|null} */\n                    (saved.automationState);",
"const previous = saved.automationState;");
reverse("const previous = /** @type {PopupInitialDurableState|null} */\n                (data.automationState);",
"const previous = data.automationState;");
reverse("const state = /** @type {PopupInitialDurableState|null} */\n                    (latest.automationState);",
"const state = latest.automationState;");
reverse("typeof previous.status === 'string' &&\n                ['STOPPED', 'ATTENTION_REQUIRED'].includes(previous.status) &&",
"['STOPPED', 'ATTENTION_REQUIRED'].includes(previous.status) &&");
const declaration=`            // Read the Stop postimage once. Missing ownership still fails.
            const verifiedStopState = /** @type {PopupInitialDurableState|null} */
                (stored.automationState);
            const verifiedStopPriority = /** @type {{nonce?:string}|null} */
                (stored.skipeonStopPriorityIntentV1);
`;
reverse(declaration,'');
const stopStart=reverted.indexOf('            const stored = await chrome.storage.local.get([');
const stopEnd=reverted.indexOf('        } catch {',stopStart);
assert.ok(stopStart>=0&&stopEnd>stopStart);
let stop=reverted.slice(stopStart,stopEnd);
assert.equal(stop.split('verifiedStopState').length-1,10);
assert.equal(stop.split('verifiedStopPriority?.nonce').length-1,1);
stop=stop.replaceAll('verifiedStopState','stored.automationState')
 .replace('verifiedStopPriority?.nonce','stored.skipeonStopPriorityIntentV1?.nonce');
reverted=reverted.slice(0,stopStart)+stop+reverted.slice(stopEnd);
assert.equal(reverted,previous.toString('utf8'),
 'QA1682 changed runtime popup source beyond exact typed owner reads and Stop expression');
const source=candidate.toString('utf8');
const mark='if (stored.automationUserStop !== true ||';
const endMark=")\n                throw new Error('Durable STOPPED controller postimage was not verified.');";
const a=source.indexOf(mark),b=source.indexOf(endMark,a+mark.length);
assert.ok(a>=0&&b>a,'No exact durable Stop predicate');
const expression=source.slice(a+4,b);
const rejects=new Function('stored','verifiedStopState','verifiedStopPriority',
 'return Boolean('+expression+');');
const state={stopResetVersion:4,status:'STOPPED',phase:'STOPPED',queue:[],
 stopHistoricalNoReplayAnchorRequiredV1:true,
 stopHistoricalNoReplayAnchorV1:['uncertain-1'],
 stopPriorityIntentNonce:'priority-owner'};
const stored={automationUserStop:true,skipeonStoppedUncertainReceiptsV1:['uncertain-1']};
const priority={nonce:'priority-owner'};
const checks=[
 [stored,state,priority,false,'valid canonical Stop'],
 [{...stored,automationUserStop:false},state,priority,true,'revoked Stop'],
 [stored,null,priority,true,'missing stopped owner'],
 [stored,{...state,status:'RUNNING'},priority,true,'running instead of stopped'],
 [stored,{...state,phase:'READY'},priority,true,'active phase'],
 [stored,{...state,queue:null},priority,true,'missing active queue'],
 [stored,{...state,stopResetVersion:3},priority,true,'stale reset'],
 [stored,{...state,stopHistoricalNoReplayAnchorRequiredV1:false},priority,true,'missing no-replay latch'],
 [stored,{...state,stopHistoricalNoReplayAnchorV1:null},priority,true,'missing unresolved receipts'],
 [stored,{...state,stopHistoricalNoReplayAnchorV1:['wrong']},priority,true,'wrong preserved receipts'],
 [stored,state,null,true,'missing priority record'],
 [stored,state,{nonce:'wrong'},true,'wrong priority nonce'],
 [stored,{...state,stopPriorityIntentNonce:null},priority,true,'missing canonical priority']
];
for(const [disk,canonical,nonce,expected,label] of checks)
 assert.equal(rejects(disk,canonical,nonce),expected,label);
const matcher=/const pendingCount = (Array\.isArray\(initialState\.queue\)\s*\?\s*initialState\.queue\.length\s*:\s*0);/g;
const hits=[...source.matchAll(matcher)];
assert.equal(hits.length,1,'Missing safe queue count projection');
const pending=new Function('initialState','return ('+hits[0][1]+');');
const queueCases=[
 [{status:'STOPPED',sourceSequence:['saved']},0],
 [{status:'STOPPED',queue:undefined},0],
 [{status:'STOPPED',queue:null},0],
 [{status:'STOPPED',queue:'invalid'},0],
 [{status:'STOPPED',queue:[]},0],
 [{status:'STOPPED',queue:['one']},1],
 [{status:'STOPPED',queue:['one','two','three']},3],
 [{status:'ATTENTION_REQUIRED',queue:['maybe sent']},1],
 [{status:'STOPPED',queue:{length:99}},0]
];
for(const [state,expected] of queueCases)assert.equal(pending(state),expected);
const inv=JSON.parse(fs.readFileSync(path.join(root,'application/SHA256.json'),'utf8'));
assert.equal(inv.exactSourceCandidate,'QA1682');
assert.equal(inv.files['popup.js'],afterSHA);
assert.equal(inv.files['background.js'],'3718F69280F5A51C3C8C9DF20E0F3804133AE36931D4E26DA48B0004FEBDF65A');
assert.equal(inv.productionCanAutoDeploy,false);
assert.equal(inv.authenticatedSendsCredited,0);
assert.equal(Object.keys(inv.files).length,14);
console.log('QA1682_EXACT_FROZEN_POPUP_STOP_OWNER_REPAIR '+JSON.stringify({
 popupSHA256:afterSHA,parentSHA256:beforeSHA,
 reversibleOnlyApprovedPopupChanges:true,stopPositive:1,stopNegative:12,
 preservedQueueNegativeChecks:queueCases.length,noRealSends:true,release:'BLOCKED'}));
