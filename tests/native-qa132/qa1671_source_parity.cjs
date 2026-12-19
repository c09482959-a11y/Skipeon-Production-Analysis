'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),cp=require('node:child_process'),Module=require('node:module');
const root=path.resolve(__dirname,'../..');
const parentSHA='01E07E0811263F1BF4F1AFC76483080F490CCCD2854D1410DE6D7AA91AEFC49C';
const candidateSHA='377071D92FDFF6EF04EA7837532CD6167754F247D7AA5259EAD1B9BE4EF0D3D0';
const sha=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
const original=cp.execFileSync('git',[
 '-c','safe.directory=F:/SentinelXSetup/Agent/workspace/q1671-unstable-ready-owner',
 '-C',root,'show','0f1ddc820bc70975846a65ca04d57c37f8ab1780:application/background.js'],
 {windowsHide:true,maxBuffer:4*1024*1024});
const candidate=fs.readFileSync(path.join(root,'application/background.js'));
assert.equal(sha(original),parentSHA);
assert.equal(sha(candidate),candidateSHA);
assert.ok(!original.includes(Buffer.from('\r\n'))&&!candidate.includes(Buffer.from('\r\n')));
const before=original.toString('utf8'),after=candidate.toString('utf8');
const start='async function recordUnstableReadyAssistantObservation(state, first) {';
const end='async function waitForSafeSubmissionWindow(state) {';
const a=before.indexOf(start),b=before.indexOf(end,a+start.length);
assert.ok(a>=0&&b>a);
const aBefore=before.slice(a,b),aAfter=after.slice(a,after.indexOf(end,a+start.length));
const oldPatch=
 "    if (!stillOwned() || !await persistState(next, true) ||\n"+
 "        !stillOwned() || next.status !== 'RUNNING') return false;\n"+
 "    // Stop can be written independently while a READY observation persists.\n";
const newPatch=
 "    // Physical-tab and DOM observations can outlive a newer durable queue\n"+
 "    // writer without changing this controller snapshot. A postwrite owner\n"+
 "    // proof cannot detect an overwritten successor tail; verify the full\n"+
 "    // canonical owner and independent session Stop BEFORE persistence too.\n"+
 "    if (!stillOwned() ||\n"+
 "        !await exactReadyPostwriteOwner(state, stillOwned)) return null;\n"+
 "    if (!stillOwned() || !await persistState(next, true) ||\n"+
 "        !stillOwned() || next.status !== 'RUNNING') return false;\n"+
 "    // Stop can be written independently while a READY observation persists.\n";
assert.equal(aBefore.split(oldPatch).length-1,1);
assert.equal(aBefore.replace(oldPatch,newPatch),aAfter);
assert.equal(aAfter.replace(newPatch,oldPatch),aBefore);
assert.equal(before.slice(0,a)+aAfter+before.slice(b),after);
const inventory=JSON.parse(fs.readFileSync(path.join(root,'application/SHA256.json'),'utf8'));
assert.equal(inventory.exactSourceCandidate,'QA1671');
assert.equal(inventory.applicationBackgroundSHA256,candidateSHA);
assert.equal(inventory.files['background.js'],candidateSHA);
assert.equal(Object.keys(inventory.files).length,14);
assert.equal(inventory.status,'EXPERIMENTAL_NOT_INSTALLED_RELEASE_BLOCKED');
assert.equal(inventory.productionCanAutoDeploy,false);
assert.equal(inventory.authenticatedSendsCredited,0);
for(const [name,value] of Object.entries(inventory.files))
 assert.equal(sha(fs.readFileSync(path.join(root,'application',name))),value,name);
console.log('QA1671_UNSTABLE_READY_PREWRITE_EXACT_SOURCE '+JSON.stringify({
 parentSHA256:parentSHA,candidateSHA256:candidateSHA,changedFunction:start,
 allOtherRuntimeBytesIdentical:true,byteReversible:true,
 actualPrewriteCanonicalQueueAndSessionStopGuard:true,
 sourceInventoryItems:14,authenticatedSends:0,release:'BLOCKED'
}));
const suite=process.argv[2];
if(!suite)process.exit(0);
const whitelist=['qa1385-hosted.cjs','qa1409-native-cas-hosted.cjs',
 'qa1429-native-terminal-hosted.cjs','qa1442-native-boundary-hosted.cjs'];
assert.ok(whitelist.includes(suite));
const file=path.join(__dirname,suite);
const frozen=fs.readFileSync(file,'utf8');
const pin='AD7F8B3E8E575479DB446E79AEB38E215A9FF98DFAA0368214075A0F2D579460';
const count=frozen.split(pin).length-1;
assert.ok(count>0&&count<=5);
const rebound=frozen.replaceAll(pin,candidateSHA);
assert.equal(rebound.replaceAll(candidateSHA,pin),frozen);
assert.equal((rebound.match(/assert\./g)||[]).length,(frozen.match(/assert\./g)||[]).length);
console.log('QA1671_REBOUND_UNCHANGED_NATIVE_QA132 '+JSON.stringify({
 fixture:suite,originalSHA256:sha(frozen),actualSourceSHA256:candidateSHA,
 sourceSelectorsRebound:count,assertionsModified:false,release:'BLOCKED'
}));
const m=new Module(file,module);m.filename=file;m.paths=Module._nodeModulePaths(path.dirname(file));m._compile(rebound,file);
