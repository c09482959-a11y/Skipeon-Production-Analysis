'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const crypto=require('node:crypto'),cp=require('node:child_process');
const root=path.resolve(__dirname,'../..');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex').toUpperCase();
const previousSHA='0BAE918321778451F0F6CA5C0280269CA9062666FDA201916038F2CCFC2FDD5E';
const candidateSHA='9B396A8285FE9B7BD03289A4A5EB4B59985F851D311D71EDDB555DC25054B258';
const parent=cp.execFileSync('git',
 ['show','66ed92b0df002e7fd134c6f91641e66af8d10db5:application/background.js'],
 {cwd:root,windowsHide:true,timeout:25000,maxBuffer:5*1024*1024});
const actual=fs.readFileSync(path.join(root,'application/background.js'));
assert.equal(sha(parent),previousSHA,'Wrong frozen QA1672 immutable parent');
assert.equal(sha(actual),candidateSHA,'Wrong QA1673 integrated source');
const before=parent.toString('utf8'),after=actual.toString('utf8');
const start='async function recordUnstableReadyAssistantObservation(state, first) {';
const end='async function waitForSafeSubmissionWindow(state) {';
const a=before.indexOf(start),b=before.indexOf(end,a+start.length);
assert.ok(a>=0&&b>a,'Unstable READY owner function boundaries not uniquely found');
const functionBefore=before.slice(a,b);
const oldPatch=[
 "    if (!stillOwned() || !await persistState(next, true) ||",
 "        !stillOwned() || next.status !== 'RUNNING') return false;",
 "    // Stop can be written independently while a READY observation persists."
].join('\n')+'\n';
const correctedPatch=[
 "    // Physical-tab and DOM observations can outlive a newer durable queue",
 "    // writer without changing this controller snapshot. A postwrite owner",
 "    // proof cannot detect an overwritten successor tail; verify the full",
 "    // canonical owner and independent session Stop BEFORE persistence too.",
 "    if (!stillOwned() ||",
 "        !await exactReadyPostwriteOwner(state, stillOwned)) return null;",
 "    if (!stillOwned() || !await persistState(next, true) ||",
 "        !stillOwned() || next.status !== 'RUNNING') return false;",
 "    // Stop can be written independently while a READY observation persists."
].join('\n')+'\n';
assert.equal(functionBefore.split(oldPatch).length-1,1,
 'Original stale-owner write path not exactly present');
const fixed=functionBefore.replace(oldPatch,correctedPatch);
assert.equal(before.slice(0,a)+fixed+before.slice(b),after,
 'Integration changed other runtime source outside the approved owner fix');
assert.equal(fixed.replace(correctedPatch,oldPatch),functionBefore,
 'Source ownership repair cannot be reversed byte-for-byte');
const inv=JSON.parse(fs.readFileSync(path.join(root,'application/SHA256.json'),'utf8'));
assert.equal(inv.exactSourceCandidate,'QA1673');
assert.equal(inv.applicationBackgroundSHA256,candidateSHA);
assert.equal(inv.status,'EXPERIMENTAL_NOT_INSTALLED_RELEASE_BLOCKED');
assert.equal(inv.productionCanAutoDeploy,false);
assert.equal(inv.authenticatedSendsCredited,0);
assert.equal(Object.keys(inv.files).length,14);
for(const [name,expected] of Object.entries(inv.files))
 assert.equal(sha(fs.readFileSync(path.join(root,'application',name))),expected,
  'Runtime source hash mismatch: '+name);
for(const [lane,digest] of Object.entries({
 ORIGINAL:'D490113A0BEF31A8D1BFAEE787A6650D9F11AA4FDFCA9EA19E52DDC1BCDF281D',
 ADAPTED:'9372478DC7999E7C6FB0A4E89CE1A02F49DF8EEE1E4EA99E9C99B7AD449A995C'
}))
 assert.equal(sha(fs.readFileSync(path.join(root,'tests/g16',lane,'queue_regression_tests.js'))),
 digest,'Original G16 assertions changed: '+lane);
console.log('QA1673_EXACT_TWO_INDEPENDENT_REPAIRS_SOURCE_PROVEN '+JSON.stringify({
 parentSHA256:previousSHA,candidateSHA256:candidateSHA,
 approvedRuntimeChange:'recordUnstableReadyAssistantObservation prewrite owner proof',
 QA1672TypeOnlyProofInherited:true,unmodifiedOtherApplicationFiles:13,
 originalG16AssertionsUnchanged:true,authenticatedSends:0,
 noAutoInstall:true,release:'BLOCKED'}));