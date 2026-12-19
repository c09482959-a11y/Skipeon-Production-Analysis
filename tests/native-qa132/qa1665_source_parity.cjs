'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const crypto=require('node:crypto'),cp=require('node:child_process'),Module=require('node:module');
const root=path.resolve(__dirname,'../..');
const parentSHA='A8111E18FAA20AA24DF818717D47E8B8B76DF9C449486CFC73C2A1664F1AA133';
const candidateSHA='20D387D2E7D3BC5B64A34F30E3C4FC5355BC7BF6B63F204FE5396BDF2205C5D1';
const sha=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
const source=fs.readFileSync(path.join(root,'application/background.js'),'utf8');
const parent=cp.execFileSync('git',['-c',
 'safe.directory=F:/SentinelXSetup/Agent/workspace/q1665-g16-causal-oracle',
 '-C',root,'show','602f97e4c5bb2a15d3e7446a1157e78577a5a0c0:application/background.js'],
 {maxBuffer:4*1024*1024,windowsHide:true}).toString('utf8');
assert.equal(sha(parent),parentSHA);
assert.equal(sha(source),candidateSHA);
assert.ok(!parent.includes('\r\n')&&!source.includes('\r\n'));
const old=
 "        // A durable acknowledgement may return after a successor Start,\n"+
 "        // newer queue revision, or Manual Stop. Never publish old tab IDs.\n"+
 "        if (!stillExactFirstSendBindingOwner()) return false;\n"+
 "        Object.assign(state, next);\n"+
 "        lockedTabId = tabId;\n"+
 "        return true;\n";
const next=
 "        // A durable acknowledgement may return after a successor Start,\n"+
 "        // newer queue revision, or Manual Stop. Never publish old tab IDs.\n"+
 "        // Revalidate the independently durable local and emergency-session\n"+
 "        // Stop owners AFTER the awaited canonical write, not just the\n"+
 "        // still-live in-memory owner before that write.\n"+
 "        if (!stillExactFirstSendBindingOwner() ||\n"+
 "            !await exactReadyPostwriteOwner(next,\n"+
 "                stillExactFirstSendBindingOwner)) return false;\n"+
 "        Object.assign(state, next);\n"+
 "        lockedTabId = tabId;\n"+
 "        return true;\n";
assert.equal(parent.split(old).length-1,1,'Original binding source changed');
assert.equal(parent.replace(old,next),source,'Unrelated executable source mutation');
assert.equal(source.replace(next,old),parent,'Source patch is not byte reversible');
const manifest=JSON.parse(fs.readFileSync(path.join(root,'application/SHA256.json'),'utf8'));
assert.equal(manifest.exactSourceCandidate,'QA1665');
assert.equal(manifest.applicationBackgroundSHA256,candidateSHA);
assert.equal(manifest.files['background.js'],candidateSHA);
assert.equal(Object.keys(manifest.files).length,14);
assert.equal(manifest.productionCanAutoDeploy,false);
assert.equal(manifest.authenticatedSendsCredited,0);
assert.equal(manifest.status,'EXPERIMENTAL_NOT_INSTALLED_RELEASE_BLOCKED');
for(const [name,digest] of Object.entries(manifest.files))
 assert.equal(sha(fs.readFileSync(path.join(root,'application',name))),digest,'Unexpected source drift '+name);
console.log('QA1665_EXACT_SOURCE_TWO_STORE_FIRST_SEND_BINDING '+JSON.stringify({
 parentSHA256:parentSHA,candidateSHA256:candidateSHA,
 exactChangedFunction:'repairRecordedFirstSendTabBinding',
 mandatoryDurableTwoStorePostwriteRevalidation:true,
 allOtherRuntimeBytesIdentical:true,sourceInventoryFiles:14,
 physicalSends:0,release:'BLOCKED'
}));
const suite=process.argv[2];
if(!suite)process.exit(0);
const allowed=['qa1385-hosted.cjs','qa1409-native-cas-hosted.cjs',
 'qa1429-native-terminal-hosted.cjs','qa1442-native-boundary-hosted.cjs'];
assert.ok(allowed.includes(suite),'Only frozen original native QA132 suite allowed');
const file=path.join(__dirname,suite),original=fs.readFileSync(file,'utf8');
const pin='AD7F8B3E8E575479DB446E79AEB38E215A9FF98DFAA0368214075A0F2D579460';
const count=original.split(pin).length-1;
assert.ok(count>0&&count<=5,'Original QA132 source pin must exist');
const rebound=original.replaceAll(pin,candidateSHA);
assert.equal(rebound.replaceAll(candidateSHA,pin),original);
assert.equal((rebound.match(/assert\./g)||[]).length,(original.match(/assert\./g)||[]).length);
console.log('QA1665_IMMUTABLE_NATIVE_ASSERTIONS_REBOUND '+JSON.stringify({
 suite,originalFixtureSHA256:sha(original),newSourceSHA256:candidateSHA,sourceSelectorsRebound:count
}));
const m=new Module(file,module);m.filename=file;m.paths=Module._nodeModulePaths(path.dirname(file));m._compile(rebound,file);
