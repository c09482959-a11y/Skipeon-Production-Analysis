'use strict';
const fs=require('node:fs'),path=require('node:path');
const cp=require('node:child_process'),crypto=require('node:crypto');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex').toUpperCase();
const old=cp.execFileSync('git',[
 'show','80be1735c54c6f322bbe0d82852597025f85f825:application/popup.js'
],{cwd:root,windowsHide:true,timeout:20000,maxBuffer:2*1024*1024});
const updated=fs.readFileSync(path.join(root,'application/popup.js'));
assert.equal(sha(old),'DF703FCADF8C57ACC4065BADC8A5E5CE3F113971C8121C3E87FB04BAC2EC2501');
assert.equal(sha(updated),'588F108DB4F5F087C9DF92E4B2EE6C0046D871D11C80054CD9B167DB2B7D7A62');
const oldSource=old.toString('utf8'),source=updated.toString('utf8');
const first='    // Initial Sync and Listener',last='    // The popup may remain visible while';
const originStart=oldSource.indexOf(first),originEnd=oldSource.indexOf(last,originStart);
const typedStart=source.indexOf('    /**\n     * Untrusted Chrome storage view used only for popup presentation.');
const currentStart=source.indexOf(first,typedStart),currentEnd=source.indexOf(last,currentStart);
assert.ok(originStart>=0&&originEnd>originStart&&typedStart>=0&&currentEnd>currentStart);
assert.equal(oldSource.slice(0,originStart),source.slice(0,typedStart),
 'Unexpected changes outside the initial UI readback before source snapshot');
assert.equal(oldSource.slice(originEnd),source.slice(currentEnd),
 'Unexpected changes outside the initial UI readback after source snapshot');
assert.ok(oldSource.includes('data.automationState.queue.length'),
 'Old missing-queue readback root not reproduced');
const firstPart=oldSource.slice(originStart,originEnd),
 newPart=source.slice(currentStart,currentEnd);
assert.equal((firstPart.match(/chrome\.storage\.local\.set\(/g)||[]).length,
 (newPart.match(/chrome\.storage\.local\.set\(/g)||[]).length,
 'UI repair unexpectedly gained storage write authority');
const expr=/const pendingCount = (Array\.isArray\(initialState\.queue\)\s*\?\s*initialState\.queue\.length\s*:\s*0);/g;
const matches=[...source.matchAll(expr)];
assert.equal(matches.length,1,'Exactly one actual safe Stop pending count');
const pending=new Function('initialState','return ('+matches[0][1]+');');
const cases=[
 [{status:'STOPPED',sourceSequence:['saved']},0],
 [{status:'STOPPED',queue:undefined},0],
 [{status:'STOPPED',queue:null},0],
 [{status:'STOPPED',queue:'invalid'},0],
 [{status:'STOPPED',queue:[]},0],
 [{status:'STOPPED',queue:['one']},1],
 [{status:'STOPPED',queue:['one','two','three']},3],
 [{status:'ATTENTION_REQUIRED',queue:['possibly sent'],unresolvedSubmissions:[{}]},1],
 [{status:'STOPPED',queue:{length:99}},0]
];
for(const [state,want] of cases)assert.equal(pending(state),want);
assert.ok(source.includes("typeof initialState.currentCycleUnresolved === 'number'"));
assert.ok(source.includes("typeof initialState.runUnresolvedStartCount === 'number'"));
assert.ok(source.includes("typeof initialState.status === 'string'"));
const inv=JSON.parse(fs.readFileSync(path.join(root,'application/SHA256.json'),'utf8'));
assert.equal(inv.exactSourceCandidate,'QA1680');
assert.equal(inv.files['popup.js'],sha(updated));
assert.equal(inv.files['background.js'],'3718F69280F5A51C3C8C9DF20E0F3804133AE36931D4E26DA48B0004FEBDF65A');
assert.equal(inv.productionCanAutoDeploy,false);
assert.equal(inv.authenticatedSendsCredited,0);
console.log('QA1680_FROZEN_POPUP_STOP_READBACK '+JSON.stringify({
 popupSHA256:sha(updated),parentSHA256:sha(old),
 cases:cases.length,sourceOnlyInitialReadbackChanged:true,
 noNewStorageWriter:true,missingQueueSafe:true,authenticatedSends:0,release:'BLOCKED'
}));