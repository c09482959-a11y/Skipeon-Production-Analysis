'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const cp=require('node:child_process'),Module=require('node:module'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const expected='5B5C10D5420632C0D2960384C3A38854A048B4D9C996B7B0B5AD84645FA933A3';
const parentSHA='7C5DC0F164BFDA241784669BFC75584ABD015DB8D8A22AF72147296005A0FB1D';
const hash=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
const actual=fs.readFileSync(path.join(root,'application/background.js'));
assert.equal(hash(actual),expected,'QA1658B candidate source must be exact');
const parent=cp.execFileSync('git',['-C',root,'show','e8a7a42d0ad6ce81665529ea43e8a8ab7e4a329b:application/background.js'],{maxBuffer:4*1024*1024,windowsHide:true});
assert.equal(hash(parent),parentSHA,'Immutable QA1657B parent mismatch');
// Every insertion is a syntactically inert JSDoc comment. Nothing else,
// including line endings, can change from the immutable parent.
const inserts=[
 ['/** @param {string} workerVersion */','function createControllerUpdateHandshake('],
 ['/** @param {unknown} running */','function durableStateFingerprint('],
 ['/** @param {string} code @param {string} disposition */','function recordDevelopmentTurnEvent('],
 ['/** @param {string} kind */','function observePreClickFailureWitness('],
 ['/** @param {string} taskId @param {string} expectedPhase */','async function selfRepairDurableChange('],
 ['/** @param {string} extensionId */','function ackPathSenderMatches('],
 ['/** @param {string} code @param {number} now */','function ackPathNextRecord('],
 ['/** @type {{status: string, attemptedAt?: number, lastSuccessfulWriteAt?: number | null}} */','let liveDiagnosticLastResult='],
 ['/**\n * @param {boolean} epochMatches\n * @param {boolean} stopped\n * @param {number} at\n */','function diagnosticReceiptBindingReason('],
 ['/**\n * @param {string} action\n * @param {string | null} source\n * @param {number} pendingCount\n * @param {number} at\n */','function appendLifecycleControlReceipt('],
 ['/** @param {number} now */','function productionHealthUpdate(']
];
let restored=actual.toString('utf8');
for(const [annotation,owner] of inserts){
 const needle=annotation+'\n'+owner;
 assert.equal(restored.split(needle).length-1,1,'Missing/duplicate source-contract annotation '+owner);
 restored=restored.replace(needle,owner);
}
assert.deepEqual(Buffer.from(restored),parent,'Executable bytes or newline format changed');
const inventory=JSON.parse(fs.readFileSync(path.join(root,'application/SHA256.json'),'utf8'));
assert.equal(inventory.applicationBackgroundSHA256,expected,'Inventory source hash');
assert.equal(inventory.files['background.js'],expected,'Per-file exact hash');
console.log('QA1658B_IMMUTABLE_EXECUTABLE_PARITY '+JSON.stringify({baselineSHA256:parentSHA,candidateSHA256:expected,insertedJSDocCount:inserts.length,allExecutableBytesIdentical:true,sourceInventoryPinned:true,noSuppressionOrBehaviorAlteration:true}));
const suite=process.argv[2];
if(!suite)process.exit(0);
const allowed=['qa1385-hosted.cjs','qa1409-native-cas-hosted.cjs','qa1429-native-terminal-hosted.cjs','qa1442-native-boundary-hosted.cjs'];
assert.ok(allowed.includes(suite),'Only original four QA132 suites authorized');
const source=path.join(__dirname,suite),original=fs.readFileSync(source,'utf8');
const oldPIN='AD7F8B3E8E575479DB446E79AEB38E215A9FF98DFAA0368214075A0F2D579460';
const occurrences=original.split(oldPIN).length-1;assert.ok(occurrences>0&&occurrences<=5);
const derived=original.replaceAll(oldPIN,expected);
assert.equal(derived.replaceAll(expected,oldPIN),original,'Only source hash selector rebound');
assert.equal((derived.match(/assert\./g)||[]).length,(original.match(/assert\./g)||[]).length);
console.log('QA1658B_ORIGINAL_SUITE_REBOUND '+JSON.stringify({suite,originalSuiteSHA256:hash(original),sourceSHA256:expected,pins:occurrences,originalAssertionsUnchanged:true}));
const m=new Module(source,module);m.filename=source;m.paths=Module._nodeModulePaths(path.dirname(source));m._compile(derived,source);
