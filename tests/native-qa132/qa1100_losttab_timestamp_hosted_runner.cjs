'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),
 crypto=require('node:crypto'),path=require('node:path'),
 cp=require('node:child_process');
const root=path.resolve(__dirname,'../..');
const source=path.join(root,'application/background.js');
const test=path.join(__dirname,'qa1100_actual_losttab_timestamp_source_exact_nonrelease.cjs');
const SOURCE='2981C4DA9E70C55644A16FAD1FF0C4D92EC68212656F6F0755D5C77409B039B6';
const TEST='88AB66233263925174FBD732DC48A882A10A54437F5C22C88D509D7BF9B40CD3';
const sha=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').toUpperCase();
assert.equal(sha(source),SOURCE,'EXACT_V1098_SOURCE_HASH_CHANGED');
assert.equal(sha(test),TEST,'V1100_HOSTED_NEGATIVE_TEST_CHANGED');
function run(mutate){
 const proc=cp.spawnSync(process.execPath,[test,source,SOURCE,...(mutate?['--remove-timestamp-guard']:[])],
 {cwd:root,encoding:'utf8',timeout:50000,windowsHide:true,maxBuffer:4*1024*1024});
 assert.ifError(proc.error);
 const d=JSON.parse(proc.stdout);
 assert.equal(d.sourceSHA256,SOURCE);
 assert.equal(d.tests,11);
 return {proc,d};
}
const base=run(false);
assert.equal(base.proc.status,0);
assert.equal(base.d.passed,11);assert.equal(base.d.failed.length,0);
assert.equal(base.d.physicalSends,0);
const bad=run(true);
assert.equal(bad.proc.status,2,'UNSAFE_NULL_TIMESTAMP_MUTANT_UNDETECTED');
assert.ok(bad.d.passed<11);
for(const name of ['reject waiting with malicious valueOf timestamp',
                  'reject waiting with throwing coercion timestamp',
                  'reject submitting with object click latch'])
 assert.ok(bad.d.failed.some(x=>x.name===name),'MUTANT_NOT_KILLED:'+name);
console.log('V1098_TIMESTAMP_SOURCE_BOUND_11_AND_UNSAFE_MUTANT_NONRELEASE '+
 JSON.stringify({sourceSHA256:SOURCE,casesPassed:11,mutationKilled:true,
 originalG16Credit:false,originalQA132Credit:false,realSends:0,release:'BLOCKED'}));
