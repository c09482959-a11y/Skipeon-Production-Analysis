'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const crypto=require('node:crypto'),cp=require('node:child_process'),Module=require('node:module');
const root=path.resolve(__dirname,'../..');
const previous='F29B2E0D28F5A462CD71F85FE5FFFC115B5223284E5E33986775DCA87649B5D4';
const candidate='01E07E0811263F1BF4F1AFC76483080F490CCCD2854D1410DE6D7AA91AEFC49C';
const sha=b=>crypto.createHash('sha256').update(b).digest('hex').toUpperCase();
const original=cp.execFileSync('git',[
 '-c','safe.directory=F:/SentinelXSetup/Agent/workspace/q1670-g16-source-api-qualification',
 '-C',root,'show','eced6b9a508a77f50ef236c2e22ab62535804da8:application/background.js'],
 {windowsHide:true,maxBuffer:4*1024*1024});
const actual=fs.readFileSync(path.join(root,'application/background.js'));
assert.equal(sha(original),previous);
assert.equal(sha(actual),candidate);
assert.ok(!original.includes(Buffer.from('\r\n'))&&!actual.includes(Buffer.from('\r\n')));
const parent=original.toString('utf8'),source=actual.toString('utf8');
const start='async function recordBusyReadyObservation(state, snapshot) {';
const end='// A visually finished response can keep changing its DOM signature';
const a=parent.indexOf(start),b=parent.indexOf(end,a+start.length);
assert.ok(a>=0&&b>a);
const fragment=parent.slice(a,b),after=source.slice(a,source.indexOf(end,a+start.length));
const beforePatch=
 "    if (!stillOwned() || !await persistState(next, true) || !stillOwned() ||\n"+
 "        next.status !== 'RUNNING')\n"+
 "        return false;\n"+
 "    // An independently published Stop or newer run can invalidate the\n";
const afterPatch=
 "    // The awaited physical-tab and DOM reads can outlive another local\n"+
 "    // writer. Prove the COMPLETE canonical queue/epoch and independent\n"+
 "    // session Stop before publishing a replacement READY receipt; the\n"+
 "    // postwrite guard alone cannot detect an overwritten successor tail.\n"+
 "    if (!stillOwned() ||\n"+
 "        !await exactReadyPostwriteOwner(state, stillOwned)) return null;\n"+
 "    if (!stillOwned() || !await persistState(next, true) || !stillOwned() ||\n"+
 "        next.status !== 'RUNNING')\n"+
 "        return false;\n"+
 "    // An independently published Stop or newer run can invalidate the\n";
assert.equal(fragment.split(beforePatch).length-1,1);
assert.equal(fragment.replace(beforePatch,afterPatch),after);
assert.equal(after.replace(afterPatch,beforePatch),fragment);
assert.equal(parent.slice(0,a)+after+parent.slice(b),source);
const inventory=JSON.parse(fs.readFileSync(path.join(root,'application/SHA256.json'),'utf8'));
assert.equal(inventory.exactSourceCandidate,'QA1670');
assert.equal(inventory.applicationBackgroundSHA256,candidate);
assert.equal(inventory.files['background.js'],candidate);
assert.equal(Object.keys(inventory.files).length,14);
assert.equal(inventory.status,'EXPERIMENTAL_NOT_INSTALLED_RELEASE_BLOCKED');
assert.equal(inventory.productionCanAutoDeploy,false);
assert.equal(inventory.authenticatedSendsCredited,0);
for(const [file,digest] of Object.entries(inventory.files)){
 assert.equal(sha(fs.readFileSync(path.join(root,'application',file))),digest,
  'Other runtime source drift: '+file);
}
console.log('QA1670_CURRENT_BUSY_READY_CANONICAL_PREWRITE_SOURCE_PARITY '+JSON.stringify({
 parentSHA256:previous,candidateSHA256:candidate,changedSourceFunction:start,
 exactChangeCount:1,otherRuntimeBytesIdentical:true,byteReversible:true,
 applicationFiles:14,originalG16AssertionsModified:false,
 fullDurableLocalAndSessionPrewriteGate:true,physicalSends:0,release:'BLOCKED'
}));
const suite=process.argv[2];if(!suite)process.exit(0);
const allowed=['qa1385-hosted.cjs','qa1409-native-cas-hosted.cjs',
 'qa1429-native-terminal-hosted.cjs','qa1442-native-boundary-hosted.cjs'];
assert.ok(allowed.includes(suite),'Only original unchanged QA132 fixture');
const file=path.join(__dirname,suite);
const frozen=fs.readFileSync(file,'utf8');
const pin='AD7F8B3E8E575479DB446E79AEB38E215A9FF98DFAA0368214075A0F2D579460';
const n=frozen.split(pin).length-1;
assert.ok(n>0&&n<=5,'Original SHA pin missing');
const rebound=frozen.replaceAll(pin,candidate);
assert.equal(rebound.replaceAll(candidate,pin),frozen);
assert.equal((frozen.match(/assert\./g)||[]).length,(rebound.match(/assert\./g)||[]).length);
console.log('QA1670_REBOUND_ORIGINAL_QA132_NO_ASSERTION_CHANGE '+JSON.stringify({
 fixture:suite,frozenSHA256:sha(frozen),pinReplacements:n,
 sourceSHA256:candidate,waivers:0,release:'BLOCKED'
}));
const m=new Module(file,module);m.filename=file;m.paths=Module._nodeModulePaths(path.dirname(file));m._compile(rebound,file);
