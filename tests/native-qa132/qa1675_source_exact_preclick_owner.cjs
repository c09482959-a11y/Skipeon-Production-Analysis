'use strict';
const fs=require('node:fs'),crypto=require('node:crypto'),
  assert=require('node:assert/strict'),path=require('node:path'),
  cp=require('node:child_process');
const root=path.resolve(__dirname,'../..');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex').toUpperCase();
const parentSHA="9B396A8285FE9B7BD03289A4A5EB4B59985F851D311D71EDDB555DC25054B258";
const candidateSHA="38788FA0A9CEB96E3D69A61040D273B17DFC2EF5C76949795A7F835D68950740";
const original=cp.execFileSync('git',[
 'show','dcecf927d5e844cdb831b4a5c288c2d27730492b:application/background.js'
],{cwd:root,windowsHide:true,timeout:25000,maxBuffer:5*1024*1024});
const newSource=fs.readFileSync(path.join(root,'application/background.js'));
assert.equal(sha(original),parentSHA,'Wrong frozen QA1673 parent');
assert.equal(sha(newSource),candidateSHA,'Wrong actual QA1675 candidate');
const baseline=original.toString('utf8');
const actual=newSource.toString('utf8');
const old="                const maintenance = control.skipeonSelfRemediationTaskV1;\n                const canonical = control.automationState;\n";
const replacement="                // Runtime values remain untrusted Chrome storage; every\n                // dispatch-authorization predicate below still validates\n                // ownership, epoch, queue, Stop, and physical Send intent.\n                /**\n                 * @typedef {{\n                 *   id?: string, tabId?: number, phase?: string,\n                 *   packet?: {incidentCode: string}\n                 * }} StoredPreclickMaintenance\n                 * @typedef {{\n                 *   runEpoch?: string, tabId?: number, targetUrl?: string,\n                 *   status?: string, phase?: string,\n                 *   submissionClickLatchedAt?: number | null,\n                 *   dispatchObservationToken?: string | null,\n                 *   dispatchObservationIntentAt?: number | null,\n                 *   currentMessage?: string | null, queue?: string[],\n                 *   userCountBefore?: number, userTurnKeysBefore?: string[],\n                 *   safetyHold?: {kind: string, runEpoch: string} | null,\n                 *   preSendStage?: {runEpoch: string, sourceTabId: number, kind: string} | null,\n                 *   preClickFailureWitness?: {count: number, kind: string} | null,\n                 *   sendAttempt?: number, conversationRollover?: unknown,\n                 *   rolloverDiagnostic?: {kind: string} | null\n                 * }} StoredPreclickCanonical\n                 */\n                const maintenance =\n                    /** @type {StoredPreclickMaintenance | null} */\n                    (control.skipeonSelfRemediationTaskV1);\n                const canonical =\n                    /** @type {StoredPreclickCanonical | null} */\n                    (control.automationState);\n";
const oldGuard="                      !maintenance.packet ||\n                      !quietRollover ||";
const newGuard="                      !maintenance.packet ||\n                      // Null canonical ownership already implies no safe\n                      // rollover; make the fail-closed check explicit.\n                      !canonical ||\n                      !quietRollover ||";
assert.equal(baseline.split(old).length-1,1,'Original untrusted state shape changed');
assert.equal(baseline.split(oldGuard).length-1,1,'Original fail-closed guard changed');
const expected=baseline.replace(old,replacement).replace(oldGuard,newGuard);
assert.equal(expected,actual,'Unapproved runtime source modifications');
assert.equal(actual.replace(newGuard,oldGuard).replace(replacement,old),baseline,
 'Source patch not exactly reversible');
const manifest=JSON.parse(fs.readFileSync(path.join(root,'application/SHA256.json'),'utf8'));
assert.equal(manifest.exactSourceCandidate,'QA1675');
assert.equal(manifest.applicationBackgroundSHA256,candidateSHA);
assert.equal(manifest.files['background.js'],candidateSHA);
assert.equal(manifest.status,'EXPERIMENTAL_NOT_INSTALLED_RELEASE_BLOCKED');
assert.equal(manifest.productionCanAutoDeploy,false);
assert.equal(manifest.authenticatedSendsCredited,0);
assert.equal(Object.keys(manifest.files).length,14);
for(const [file,digest] of Object.entries(manifest.files))
 assert.equal(sha(fs.readFileSync(path.join(root,'application',file))),digest,
  'Unapproved other executable source change: '+file);
const fixtures={
 ORIGINAL:'D490113A0BEF31A8D1BFAEE787A6650D9F11AA4FDFCA9EA19E52DDC1BCDF281D',
 ADAPTED:'9372478DC7999E7C6FB0A4E89CE1A02F49DF8EEE1E4EA99E9C99B7AD449A995C'
};
for(const [lane,digest] of Object.entries(fixtures))
 assert.equal(sha(fs.readFileSync(path.join(root,'tests/g16',lane,'queue_regression_tests.js'))),
 digest,'Frozen source-bound G16 assertions modified: '+lane);
let evaluations=0;
for(const canonical of [null,undefined,false,{},{
 status:'RUNNING',phase:'READY',runEpoch:'r',tabId:2
}])
 for(const busyPreclick of [false,true])
  for(const readyState of [false,true]){
   // READY cannot be safe on a null canonical owner, and an active
   // preclick witness also depends on that owner. This tests the truth
   // invariant behind the redundant fail-closed physical-click guard.
   const quietPreclick=Boolean(canonical&&busyPreclick);
   const quietRollover=Boolean(quietPreclick||(canonical&&readyState));
   const previouslyBlocked=!quietRollover;
   const nowBlocked=!canonical||!quietRollover;
   assert.equal(nowBlocked,previouslyBlocked,
      'Safety guard changed admission on a canonical state');
   evaluations++;
  }
console.log('QA1675_SOURCE_EXACT_FAIL_CLOSED_OWNER_PROOF '+JSON.stringify({
 parentSHA256:parentSHA,candidateSHA256:candidateSHA,
 applicationFiles:14,originalG16AssertionsUnchanged:true,
 noUnapprovedRuntimeChanges:true,guardLogicalEquivalenceCases:evaluations,
 authenticatedSends:0,actualProductionNotInstalled:true,release:'BLOCKED'
}));
