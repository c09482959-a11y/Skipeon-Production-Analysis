'use strict';
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex').toUpperCase();
const oldPopup='45DE176071F56595D42843ABF9FD51DBA99AF5C2BE98DFEAD5480E63C80E206D',newPopup='DE398BA9E5A62F2D794A392063CC881CAD006A8CFE4A4D967BC41C30CCE21305',backgroundSHA='E301F48F3B5CCCCE6AD618818182767887DA0FE7551DA9FD946A5C9A73AABE28';
const prior=cp.execFileSync('git',['show','d38d0bafdd079450c0f7e86db7232ee40247ee2f:application/popup.js'],{cwd:root,windowsHide:true,timeout:20000,maxBuffer:1024*1024});
const popup=fs.readFileSync(path.join(root,'application/popup.js'));
assert.equal(hash(prior),oldPopup);
assert.equal(hash(popup),newPopup);
assert.equal(hash(fs.readFileSync(path.join(root,'application/background.js'))),backgroundSHA,'QA1688 is popup-only');
const body=popup.toString('utf8');
for(const required of ["function parsePopupState(value) {","typeof value !== 'object' || Array.isArray(value)","function safetyPausedMessage(state) {","function sendPipelineStatus(state) {","function continuousQueueStatus(state, sourceCount) {","function updateSequenceDropdown(selectedName, loadSequence = true) {","const editableDraft = isSafePromptArray(data.messages)","typeof w.count === 'number'","typeof state.status === 'string'","const durableState = parsePopupState(data.automationState)","const durableState = parsePopupState(saved.automationState)"])
 assert.ok(body.includes(required),'Missing source-only popup safety control: '+required);
const m=JSON.parse(fs.readFileSync(path.join(root,'application/SHA256.json'),'utf8'));
assert.equal(m.exactSourceCandidate,'QA1688');
assert.equal(m.applicationBackgroundSHA256,backgroundSHA);
assert.equal(m.files['popup.js'],newPopup);
assert.equal(m.productionCanAutoDeploy,false);
assert.equal(m.authenticatedSendsCredited,0);
assert.equal(Object.keys(m.files).length,14);
for(const [name,digest] of Object.entries(m.files))
 assert.equal(hash(fs.readFileSync(path.join(root,'application',name))),digest,'Asset drift: '+name);
for(const [lane,digest] of Object.entries({ORIGINAL:'D490113A0BEF31A8D1BFAEE787A6650D9F11AA4FDFCA9EA19E52DDC1BCDF281D',ADAPTED:'9372478DC7999E7C6FB0A4E89CE1A02F49DF8EEE1E4EA99E9C99B7AD449A995C'}))
 assert.equal(hash(fs.readFileSync(path.join(root,'tests/g16',lane,'queue_regression_tests.js'))),digest);
console.log('QA1688_SOURCE_BOUND_POPUP_READONLY_INVENTORY '+JSON.stringify({
 popupSHA256:newPopup,unchangedBackgroundSHA256:backgroundSHA,
 assetsVerified:14,originalFrozenG16Unchanged:true,release:'BLOCKED',
 installed:false,noAuthenticatedSend:true
}));
