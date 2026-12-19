'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const crypto=require('node:crypto'),cp=require('node:child_process');
const acorn=require('../../quality/node_modules/acorn');
const root=path.resolve(__dirname,'../..');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex').toUpperCase();
const previous='01E07E0811263F1BF4F1AFC76483080F490CCCD2854D1410DE6D7AA91AEFC49C';
const candidate='0BAE918321778451F0F6CA5C0280269CA9062666FDA201916038F2CCFC2FDD5E';
const previousBytes=cp.execFileSync('git',[
 'show','0f1ddc820bc70975846a65ca04d57c37f8ab1780:application/background.js'],{
 cwd:root,windowsHide:true,timeout:25000,maxBuffer:5*1024*1024
});
const currentBytes=fs.readFileSync(path.join(root,'application/background.js'));
assert.equal(hash(previousBytes),previous,'Immutable parent source mismatch');
assert.equal(hash(currentBytes),candidate,'Candidate source SHA mismatch');
const manifest=JSON.parse(fs.readFileSync(path.join(root,'application/SHA256.json'),'utf8'));
assert.equal(manifest.exactSourceCandidate,'QA1672');
assert.equal(manifest.applicationBackgroundSHA256,candidate);
assert.equal(manifest.files['background.js'],candidate);
assert.equal(manifest.productionCanAutoDeploy,false);
assert.equal(manifest.authenticatedSendsCredited,0);
assert.equal(manifest.status,'EXPERIMENTAL_NOT_INSTALLED_RELEASE_BLOCKED');
assert.equal(Object.keys(manifest.files).length,14);
for(const [filename,sha] of Object.entries(manifest.files))
 assert.equal(hash(fs.readFileSync(path.join(root,'application',filename))),sha,
 'Immutable application source changed: '+filename);
function runtimeAstDigest(bytes){
 const tree=acorn.parse(bytes.toString('utf8'),
   {ecmaVersion:'latest',sourceType:'script',allowHashBang:true});
 const semantic=JSON.stringify(tree,(key,value)=>
   ['start','end','loc','range'].includes(key)?undefined:value);
 return {sha:hash(Buffer.from(semantic,'utf8')),topLevelStatements:tree.body.length};
}
const parentAst=runtimeAstDigest(previousBytes);
const candidateAst=runtimeAstDigest(currentBytes);
assert.deepEqual(candidateAst,parentAst,
 'Type-only patch changed executable JavaScript syntax tree');
const frozen={
 ORIGINAL:'D490113A0BEF31A8D1BFAEE787A6650D9F11AA4FDFCA9EA19E52DDC1BCDF281D',
 ADAPTED:'9372478DC7999E7C6FB0A4E89CE1A02F49DF8EEE1E4EA99E9C99B7AD449A995C'
};
for(const [lane,sha] of Object.entries(frozen))
 assert.equal(hash(fs.readFileSync(path.join(root,'tests/g16',lane,'queue_regression_tests.js'))),
   sha,'Frozen G16 test changed: '+lane);
console.log('QA1672_TYPE_ONLY_RUNTIME_AST_EXACT_PARITY '+JSON.stringify({
 parentSourceSHA256:previous,candidateSourceSHA256:candidate,
 parentAst,candidateAst,frozenG16Unchanged:true,sourceFilesVerified:14,
 noRuntimeSemanticChange:true,realSends:0,release:'BLOCKED'
}));