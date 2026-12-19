'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const cp=require('node:child_process'),Module=require('node:module');
const root=path.resolve(__dirname,'../..'),sha=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
const parentSha='5B5C10D5420632C0D2960384C3A38854A048B4D9C996B7B0B5AD84645FA933A3';
const candidateSha='8ACA5CDF084E127B9F1FF186990A9A35ED3C847EF6145C2F794CEE461C233CAC';
const candidate=fs.readFileSync(path.join(root,'application/background.js'));
const base=cp.execFileSync('git',[
 '-c','safe.directory=F:/SentinelXSetup/Agent/workspace/q1659-independent-contracts',
 '-C',root,'show','305a25543b0b2754e1bc728baa7b2de0a5b7f714:application/background.js'
],{windowsHide:true,maxBuffer:4*1024*1024});
assert.equal(sha(base),parentSha,'Immutable QA1658B baseline differs');
assert.equal(sha(candidate),candidateSha,'QA1659 candidate source identity differs');
assert.ok(!candidate.includes(Buffer.from('\r\n')) && !base.includes(Buffer.from('\r\n')),
 'Unexpected line-ending reserialization');
const previous=base.toString('utf8').split('\n'),current=candidate.toString('utf8').split('\n');
let priorIndex=0,inserted=0;
for(const line of current){
 if(priorIndex<previous.length && line===previous[priorIndex]){priorIndex++;continue;}
 assert.match(line,/^\s*\/\*\* @(?:param|type)\b.*\*\/\s*$/,
  'A non-JSDoc executable line was added, changed, or moved');
 inserted++;
}
assert.equal(priorIndex,previous.length,'All original source lines must remain intact');
assert.equal(inserted,31,'Expected exact count of source-only contracts');
const inventory=JSON.parse(fs.readFileSync(path.join(root,'application/SHA256.json'),'utf8'));
assert.equal(inventory.exactSourceCandidate,'QA1659');
assert.equal(inventory.applicationBackgroundSHA256,candidateSha);
assert.equal(inventory.files['background.js'],candidateSha);
assert.equal(Object.keys(inventory.files).length,14);
assert.equal(inventory.productionCanAutoDeploy,false);
assert.equal(inventory.authenticatedSendsCredited,0);
for(const [name,digest] of Object.entries(inventory.files))
 assert.equal(sha(fs.readFileSync(path.join(root,'application',name))),digest,'Application identity drift '+name);
console.log('QA1659_EXACT_SOURCE_EQUIVALENCE '+JSON.stringify({
 parentSHA256:parentSha,candidateSHA256:candidateSha,contracts:inserted,
 originalExecutableSourceLinesUnchanged:true,sourceFiles:14,noSuppressions:true,
 release:'BLOCKED',authenticatedSends:0
}));
const suite=process.argv[2];
if(!suite)process.exit(0);
const allow=['qa1385-hosted.cjs','qa1409-native-cas-hosted.cjs',
 'qa1429-native-terminal-hosted.cjs','qa1442-native-boundary-hosted.cjs'];
assert.ok(allow.includes(suite),'Unapproved native suite');
const testPath=path.join(__dirname,suite),original=fs.readFileSync(testPath,'utf8');
const pin='AD7F8B3E8E575479DB446E79AEB38E215A9FF98DFAA0368214075A0F2D579460';
const n=original.split(pin).length-1;
assert.ok(n>=1&&n<=5,'Original exact suite pin missing');
const test=original.replaceAll(pin,candidateSha);
assert.equal(test.replaceAll(candidateSha,pin),original,
 'Original native fixture mutated beyond exact SHA pin');
assert.equal((test.match(/assert\./g)||[]).length,
 (original.match(/assert\./g)||[]).length,
 'Original native assertions changed');
console.log('QA1659_NATIVE_ORIGINAL_ASSERTIONS '+JSON.stringify({
 suite,fixtureSHA256:sha(original),pinsRebound:n,sourceSHA256:candidateSha
}));
const m=new Module(testPath,module);m.filename=testPath;
m.paths=Module._nodeModulePaths(path.dirname(testPath));
m._compile(test,testPath);
