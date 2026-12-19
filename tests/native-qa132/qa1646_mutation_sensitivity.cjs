'use strict';
// QA1645: six source-exact behavior mutants, never deploy an altered worker.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
const cp=require('node:child_process');
const expected='2FF76B9642B5AE92B62D2933155FFA2AA95C053BDCBF29981DCDE3BC4B0B89AD';
const digest=b=>crypto.createHash('sha256').update(b).digest('hex').toUpperCase();
const sourcePath=path.resolve(__dirname,'../../application/background.js');
const testPath=path.join(__dirname,'qa1646_stale_owner_source_bound.cjs');
const source=fs.readFileSync(sourcePath,'utf8');
const test=fs.readFileSync(testPath,'utf8');
assert.equal(digest(source),expected,'Exact QA1645 source required');
assert.equal(test.split(expected).length-1,1,'Only one source-hash pin may be rebound');
const mutants=[
 ['owner identity','sourceGuard!==sourceBefore||','false||'],
 ['source URL owner','sourceGuard.sourceUrl!==before.sourceUrl||','false||'],
 ['queue identity','s.queue!==before.queue||','false||'],
 ['source tab','sourceGuard.sourceTabId!==before.sourceTabId||','false||'],
 ['click latch','sourceGuard.clickLatchedAt!==before.clickAt||','false||'],
 ['cycle','s.cyclesCompleted!==before.cycle||','false||']
];
const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'skipeon-qa1645-mut-'));
const results=[];
try {
 for(const [i,[name,needle,replacement]] of mutants.entries()){
  assert.equal(source.split(needle).length-1,1,'Mutation site no longer unique: '+name);
  const modified=source.replace(needle,replacement);
  const newSha=digest(modified);
  const rebind=test.replace(expected,newSha);
  assert.equal(rebind.replace(newSha,expected),test,'Test changes beyond source SHA prohibited');
  assert.equal((test.match(/assert\./g)||[]).length,(rebind.match(/assert\./g)||[]).length);
  const src=path.join(temporary,i+'-background.js');
  const testCopy=path.join(temporary,i+'-source-only-rebound.cjs');
  fs.writeFileSync(src,modified);
  fs.writeFileSync(testCopy,rebind);
  const result=cp.spawnSync(process.execPath,[testCopy,src,'green'],{
    encoding:'utf8',windowsHide:true,timeout:20000});
  assert.equal(result.error,undefined,'Mutation execution error '+name);
  assert.notEqual(result.status,0,'Unsafe mutant survived: '+name);
  assert.match(result.stderr,/Stale owner admitted|Owner guard threw/,
    'Mutant must fail behavioral guard, not provenance check: '+name);
  results.push({name,mutantSha256:newSha,killed:true});
 }
} finally {
 fs.rmSync(temporary,{recursive:true,force:true});
}
assert.equal(digest(fs.readFileSync(sourcePath)),expected,'Exact application source was modified');
assert.equal(results.length,6);
console.log('QA1645_SIX_BEHAVIORAL_MUTANTS '+JSON.stringify({
  sourceSHA256:expected,total:6,killed:6,originalAssertionsUnchanged:true,
  sourceMutantsTemporaryOnly:true,authenticatedSends:0,release:'BLOCKED',results
}));
