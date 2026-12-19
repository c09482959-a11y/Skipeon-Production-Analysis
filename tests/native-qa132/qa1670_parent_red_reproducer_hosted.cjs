'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const cp=require('node:child_process'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..');
const expectedParent='F29B2E0D28F5A462CD71F85FE5FFFC115B5223284E5E33986775DCA87649B5D4';
const expectedCandidate='01E07E0811263F1BF4F1AFC76483080F490CCCD2854D1410DE6D7AA91AEFC49C';
const sha=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
const parent=cp.execFileSync('git',[
 'show','eced6b9a508a77f50ef236c2e22ab62535804da8:application/background.js'],
 {cwd:root,windowsHide:true,maxBuffer:6*1024*1024,timeout:20000});
assert.equal(sha(parent),expectedParent,'Not exact frozen QA1666 parent');
assert.equal(sha(fs.readFileSync(path.join(root,'application/background.js'))),expectedCandidate,
 'Not exact staged QA1670 candidate');
const source=path.join(root,'tests/qa1670-parent-background.js');
fs.writeFileSync(source,parent);
assert.equal(sha(fs.readFileSync(source)),expectedParent);
const file=path.join(__dirname,'qa1670_red_parent_only.cjs');
const original=fs.readFileSync(file,'utf8');
assert.ok(original.includes("const candidate='"+expectedParent+"';"));
const result=cp.spawnSync(process.execPath,[file],{
 cwd:root,windowsHide:true,encoding:'utf8',
 timeout:25000,maxBuffer:3*1024*1024,
 env:{...process.env,QA1670_EXPECTED_SHA:expectedParent}
});
assert.ifError(result.error);
const line=result.stdout.split(/\r?\n/).find(x=>
 x.startsWith('QA1670_ACTUAL_BUSY_READY_REPLACEMENT_OWNER '));
assert.ok(line,'Source-bound original red case results unavailable: '+String(result.stderr).slice(0,650));
const info=JSON.parse(line.slice('QA1670_ACTUAL_BUSY_READY_REPLACEMENT_OWNER '.length));
assert.equal(sha(fs.readFileSync(source)),info.actualSourceSHA256);
assert.equal(info.cases,25);
assert.equal(info.passed,23);
assert.equal(info.failures.length,2);
assert.deepEqual(info.failures.map(x=>x.name).sort(),[
 'queue tail changes during observation sleep',
 'queue tail changes during physical tab read'
]);
assert.equal(result.status,1,'Expected negative red result must fail, not be promoted to PASS');
assert.equal(info.physicalTabsCreated,0);
assert.equal(info.authenticatedSends,0);
console.log('QA1670_FROZEN_PARENT_RED_REPRODUCED '+JSON.stringify({
 schema:'QA1670_HOSTED_NATIVE_RED_VERIFIED_WITH_NONZERO_CHILD_EXIT_v1',
 sourceSHA256:expectedParent,candidateSHA256:expectedCandidate,
 allOriginal25TestExpectationsUnchanged:true,
 cases:info.cases,parentPassed:info.passed,parentFailed:2,
 detectedStaleQueueTailRaceNames:info.failures.map(x=>x.name),
 expectedChildExit:1,actualChildExit:result.status,
 noSuppressionsOrWaivers:true,physicalSends:0,release:'BLOCKED'
}));
