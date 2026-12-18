'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),
 crypto=require('node:crypto'),cp=require('node:child_process');
const root=path.resolve(__dirname,'../..');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const manifest=require('./qa1628_source_dense_manifest.json');
const fixtureSHA='FC7D2B1411B7C3C6C414910F2AD315C2BDBBBE06D64F187E424F33AB7DCFBCD3';
assert.equal(sha(path.join(root,'application/popup.js')),manifest.newPopupSHA256);
let total=0;
for(const lane of ['PRIMARY','IDENTICAL']){
 const f=path.join(__dirname,lane,'qa1628_sparse_dense_prompt_guard_82.cjs');
 assert.equal(sha(f),fixtureSHA,'paired immutable source fixture');
 const q=cp.spawnSync(process.execPath,[f],{cwd:root,encoding:'utf8',timeout:30000,windowsHide:true});
 assert.equal(q.status,0,lane+': '+String(q.stderr||'').slice(-1450));
 const prefix='QA1628_DENSE_PROMPT_SOURCE ';
 const line=String(q.stdout).split(/\r?\n/).find(x=>x.startsWith(prefix));
 assert.ok(line,lane+' source-bound result');
 const result=JSON.parse(line.slice(prefix.length));
 assert.equal(result.sourceSHA256,manifest.newPopupSHA256);
 assert.equal(result.passed,result.total);
 assert.equal(result.failed,0);
 assert.ok(result.total>=80);
 assert.equal(result.previousSparseArrayAccepted,true);
 assert.equal(result.previousSavedSparseAccepted,true);
 assert.equal(result.candidateSparseArrayRejected,true);
 assert.equal(result.candidateSavedSparseRejected,true);
 assert.equal(result.physicalAuthenticatedSends,0);
 total+=result.passed;
}
assert.ok(total>=160);
console.log('QA1628_DENSE_PROMPT_PAIRED '+JSON.stringify({
 sourceSHA256:manifest.newPopupSHA256,
 passed:total,total,failed:0,fixtureSHA256:fixtureSHA,
 physicalAuthenticatedSends:0,release:'BLOCKED'
}));
