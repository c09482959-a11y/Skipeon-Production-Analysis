'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),
 fs=require('node:fs'),crypto=require('node:crypto'),cp=require('node:child_process');
const root=path.resolve(__dirname,'../..');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const manifest=require('./qa1625_source_boundary_manifest.json');
const fixtureSHA='5985F6D598FD79445F78BDEFC92A6DAC53A2A4B0D19F81D4382376A65B994386';
const newestGuard=require('./qa1628_source_dense_manifest.json');
assert.equal(sha(path.join(root,'application/popup.js')),newestGuard.newPopupSHA256);
let total=0;
for(const lane of ['PRIMARY','IDENTICAL']){
 const file=path.join(__dirname,lane,'qa1625_untrusted_prompt_and_url_85.cjs');
 assert.equal(sha(file),fixtureSHA);
 const q=cp.spawnSync(process.execPath,[file],{cwd:root,encoding:'utf8',timeout:30000,windowsHide:true});
 assert.equal(q.status,0,lane+': '+String(q.stderr||'').slice(-1400));
 const prefix='QA1625_PROMPT_BOUNDARY_SOURCE_EXACT ';
 const line=String(q.stdout).split(/\r?\n/).find(t=>t.startsWith(prefix));
 assert.ok(line,lane+' source result missing');
 const result=JSON.parse(line.slice(prefix.length));
 assert.equal(result.sourceSHA256,manifest.newPopupSHA256);
 assert.ok(result.total>=80);
 assert.equal(result.passing,result.total);
 assert.equal(result.failed,0);
 assert.equal(result.priorUnsafeNumericSourceReproduced,true);
 assert.equal(result.candidateNumericSourceRefused,true);
 assert.equal(result.maliciousUrlCoercions,0);
 assert.equal(result.authenticatedPhysicalSends,0);
 total+=result.passing;
}
assert.ok(total>=160);
console.log('QA1625_PAIRED_SOURCE_BOUNDARY '+JSON.stringify({
 sourceSHA256:manifest.newPopupSHA256,
 passed:total,total,failed:0,fixtureSHA256:fixtureSHA,
 physicalAuthenticatedSends:0,release:'BLOCKED'
}));
