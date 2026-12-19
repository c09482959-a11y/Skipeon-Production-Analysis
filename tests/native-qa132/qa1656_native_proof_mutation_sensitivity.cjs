'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
const child=require('node:child_process');
const sourcePath=path.resolve(__dirname,'../../application/background.js');
const testPath=path.join(__dirname,'qa1656_native_proof_postawait_source_bound.cjs');
const original=fs.readFileSync(sourcePath,'utf8');
const expected='70B759C49C31E54A6982C1D25A83C6C975D86C7B2011ED815EC88B688413AC44';
const sha=value=>crypto.createHash('sha256').update(value).digest('hex').toUpperCase();
assert.equal(sha(original),expected,'QA1648 exact source');
const mutations=[
 ['remove-postawait-native-proof-fence',
  '     JSON.stringify(p)!==before.nativeProof)',
  '     false)'],
 ['replace-captured-proof-after-await',
  ' const x=await currentOccurrence(s);',
  ' const x=await currentOccurrence(s);\n before.nativeProof=JSON.stringify(p);']
];
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'skipeon-qa1656-mut-'));
const results=[];
try {
 for(const [index,[name,needle,replacement]] of mutations.entries()){
  assert.equal(original.split(needle).length-1,1,'Mutation site drift: '+name);
  const mutant=original.replace(needle,replacement);
  const file=path.join(dir,index+'-background.js');
  fs.writeFileSync(file,mutant);
  const run=child.spawnSync(process.execPath,[testPath,file,'green'],{
   windowsHide:true,encoding:'utf8',timeout:20000});
  assert.equal(run.error,undefined,'Node process error: '+name);
  assert.notEqual(run.status,0,'Unsafe mutant survived: '+name);
  assert.match(run.stderr,/Changed native proof identity admitted|negativeCases/,
   'Regression must reject the behavioral proof mutation: '+name);
  results.push({name,killed:true,mutantSHA256:sha(mutant)});
 }
} finally {
 fs.rmSync(dir,{recursive:true,force:true});
}
assert.equal(sha(fs.readFileSync(sourcePath)),expected);
assert.equal(results.length,2);
console.log('QA1648_PROOF_MUTATIONS_KILLED '+JSON.stringify({
 sourceSHA256:expected,killed:results.length,total:mutations.length,
 originalBehavioralAssertionsUnchanged:true,physicalSends:0,release:'BLOCKED',
 results
}));
