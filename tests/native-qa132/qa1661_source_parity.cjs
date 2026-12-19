'use strict';
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
const crypto=require('node:crypto'),assert=require('node:assert/strict'),Module=require('node:module');
const root=path.resolve(__dirname,'../..');
const originalSHA='C1C4DDB9883220F4EA525809A05DE7AE3E3950E1C6973E3191D8405531725BE9';
const candidateSHA='30E98410DA57A487612FDA8CD34D24F0835C55FC3703595585F70FAE2597F6DD';
const hash=s=>crypto.createHash('sha256').update(s).digest('hex').toUpperCase();
const current=fs.readFileSync(path.join(root,'application/background.js'));
const prior=cp.execFileSync('git',['-c',
 'safe.directory=F:/SentinelXSetup/Agent/workspace/q1661-g16-owner-fault-proofs',
 '-C',root,'show','277d6238c3787d87312417787f175c6e8671d5b9:application/background.js'],
 {windowsHide:true,maxBuffer:4*1024*1024});
assert.equal(hash(current),candidateSHA,'QA1661 runtime-source drift');
assert.equal(hash(prior),originalSHA,'QA1660B immutable parent drift');
assert.ok(!current.includes(Buffer.from('\r\n')) && !prior.includes(Buffer.from('\r\n')));
const before=Buffer.from(
  "const keys=[AUTOMATION_STATE_KEY,AUTOMATION_EPOCH_KEY,\n"+
  "            AUTOMATION_STOP_KEY,'skipeonStopPriorityIntentV1'];\n"+
  "        const validLocal=control => Boolean(control &&\n"+
  "            control[AUTOMATION_STOP_KEY]===false &&");
const after=Buffer.from(
  "const keys=[AUTOMATION_STATE_KEY,AUTOMATION_EPOCH_KEY,\n"+
  "            AUTOMATION_STOP_KEY,'skipeonStopPriorityIntentV1','isRunning'];\n"+
  "        const validLocal=control => Boolean(control &&\n"+
  "            control.isRunning===true &&\n"+
  "            control[AUTOMATION_STOP_KEY]===false &&");
const parentString=prior.toString('utf8'),candidateString=current.toString('utf8');
assert.equal(parentString.split(before.toString()).length-1,1,'Missing unique prior READY safety owner');
assert.equal(parentString.replace(before.toString(),after.toString()),candidateString,
 'Source delta is not precisely the documented Stop-owner guard');
assert.equal(candidateString.replace(after.toString(),before.toString()),parentString);
const inventory=JSON.parse(fs.readFileSync(path.join(root,'application/SHA256.json'),'utf8'));
assert.equal(inventory.exactSourceCandidate,'QA1661');
assert.equal(inventory.applicationBackgroundSHA256,candidateSHA);
assert.equal(inventory.files['background.js'],candidateSHA);
assert.equal(Object.keys(inventory.files).length,14);
assert.equal(inventory.productionCanAutoDeploy,false);
assert.equal(inventory.authenticatedSendsCredited,0);
for(const [name,digest] of Object.entries(inventory.files))
 assert.equal(hash(fs.readFileSync(path.join(root,'application',name))),digest,'Other application file drift: '+name);
console.log('QA1661_EXACT_NATIVE_STOP_OWNER_SOURCE_PATCH '+JSON.stringify({
 candidateSHA256:candidateSHA,parentSHA256:originalSHA,
 addedChromeStorageReadKey:'isRunning',requiredIsRunningValue:true,
 exactTwoLineSourceDelta:true,nonrelease:true,sourceInventoryFiles:14,
 authenticatedSends:0
}));
const suite=process.argv[2];
if(!suite)process.exit(0);
const allowed=['qa1385-hosted.cjs','qa1409-native-cas-hosted.cjs',
 'qa1429-native-terminal-hosted.cjs','qa1442-native-boundary-hosted.cjs'];
assert.ok(allowed.includes(suite),'Unauthorized original QA132 test suite');
const file=path.join(__dirname,suite),original=fs.readFileSync(file,'utf8');
const priorNativePin='AD7F8B3E8E575479DB446E79AEB38E215A9FF98DFAA0368214075A0F2D579460';
const n=original.split(priorNativePin).length-1;
assert.ok(n>0&&n<=5,'Original QA132 source-pin not found');
const derived=original.replaceAll(priorNativePin,candidateSHA);
assert.equal(derived.replaceAll(candidateSHA,priorNativePin),original,
 'Frozen original QA132 assertions modified');
assert.equal((derived.match(/assert\./g)||[]).length,(original.match(/assert\./g)||[]).length);
console.log('QA1661_ORIGINAL_QA132_ASSERTIONS_UNMODIFIED '+JSON.stringify({suite,sourceSHA256:candidateSHA,originalSuiteSHA256:hash(original),solePinReplacements:n}));
const m=new Module(file,module);m.filename=file;m.paths=Module._nodeModulePaths(path.dirname(file));m._compile(derived,file);
