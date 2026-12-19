'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const crypto=require('node:crypto'),cp=require('node:child_process'),Module=require('node:module');
const root=path.resolve(__dirname,'../..');
const parentSHA='8ACA5CDF084E127B9F1FF186990A9A35ED3C847EF6145C2F794CEE461C233CAC';
const candidateSHA='C1C4DDB9883220F4EA525809A05DE7AE3E3950E1C6973E3191D8405531725BE9';
const hash=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
const source=fs.readFileSync(path.join(root,'application/background.js'));
assert.equal(hash(source),candidateSHA,'QA1660B source identity mismatch');
const baseline=cp.execFileSync('git',[
 '-c','safe.directory=F:/SentinelXSetup/Agent/workspace/q1660b-independent-source-contracts',
 '-C',root,'show','38fb35daae494d9576cbd6d0d28de8f15657f165:application/background.js'
],{windowsHide:true,maxBuffer:4*1024*1024});
assert.equal(hash(baseline),parentSHA,'QA1659 baseline hash mismatch');
assert.ok(!source.includes(Buffer.from('\r\n'))&&!baseline.includes(Buffer.from('\r\n')));
const oldLines=baseline.toString('utf8').split('\n'),newLines=source.toString('utf8').split('\n');
let originalIndex=0,annotations=0,consolidations=0;
for(const line of newLines){
 if(line===oldLines[originalIndex]){originalIndex++;continue;}
 if(oldLines[originalIndex]==='    /** @param {number} index */' &&
    line==='    /** @param {unknown} key @param {number} index */'){
  originalIndex++;consolidations++;continue;
 }
 assert.match(line,/^\s*\/\*\* @param .+ \*\/$/,'Non-annotation executable source change detected');
 annotations++;
}
assert.equal(originalIndex,oldLines.length,'Prior source line removed/reordered');
assert.equal(annotations,22,'Expected exact JSDoc-only insertions');
assert.equal(consolidations,1,'Expected one consolidated prior index contract');
const inventory=JSON.parse(fs.readFileSync(path.join(root,'application/SHA256.json'),'utf8'));
assert.equal(inventory.exactSourceCandidate,'QA1660B');
assert.equal(inventory.applicationBackgroundSHA256,candidateSHA);
assert.equal(inventory.files['background.js'],candidateSHA);
assert.equal(Object.keys(inventory.files).length,14);
assert.equal(inventory.productionCanAutoDeploy,false);
assert.equal(inventory.authenticatedSendsCredited,0);
for(const [name,digest] of Object.entries(inventory.files))
 assert.equal(hash(fs.readFileSync(path.join(root,'application',name))),digest,'Other app file modified '+name);
console.log('QA1660B_EXACT_RUNTIME_PARITY '+JSON.stringify({
 candidateSHA256:candidateSHA,parentSHA256:parentSHA,
 jsdocOnlyInsertions:annotations,consolidatedDuplicateComment:consolidations,
 originalExecutableLinesByteIdentical:true,applicationFiles:14,
 noSuppressions:true,release:'BLOCKED',physicalSends:0
}));
const suite=process.argv[2];
if(!suite)process.exit(0);
const allowed=['qa1385-hosted.cjs','qa1409-native-cas-hosted.cjs',
 'qa1429-native-terminal-hosted.cjs','qa1442-native-boundary-hosted.cjs'];
assert.ok(allowed.includes(suite),'Unauthorized native suite');
const file=path.join(__dirname,suite);
const original=fs.readFileSync(file,'utf8');
const oldPin='AD7F8B3E8E575479DB446E79AEB38E215A9FF98DFAA0368214075A0F2D579460';
const count=original.split(oldPin).length-1;
assert.ok(count>0&&count<=5,'Expected original native frozen SHA pin');
const derived=original.replaceAll(oldPin,candidateSHA);
assert.equal(derived.replaceAll(candidateSHA,oldPin),original,'Original assertions modified');
assert.equal((original.match(/assert\./g)||[]).length,(derived.match(/assert\./g)||[]).length);
console.log('QA1660B_NATIVE_ORIGINAL_ASSERTIONS '+JSON.stringify({
 suite,originalTestSHA256:hash(original),sourceSHA256:candidateSHA,pinsRebound:count
}));
const m=new Module(file,module);
m.filename=file;m.paths=Module._nodeModulePaths(path.dirname(file));m._compile(derived,file);
