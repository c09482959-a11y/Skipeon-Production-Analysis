'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),
 fs=require('node:fs'),crypto=require('node:crypto'),cp=require('node:child_process');
const root=path.resolve(__dirname,'../..');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const fixtureSHA='0FE0653597F006C710366A4F24A4A96BB0C30B6C2FCE6A3F84ADC83646488D46';
const sourceSHA='7EBD8F8C50C17CF7906CB2C5547C6F4D0283B026F2712989F6803A0B77797CF0';
assert.equal(sha(path.join(root,'tests/application-hosted.mjs')),sourceSHA);
let total=0;
for(const lane of ['PRIMARY','IDENTICAL']){
 const f=path.join(__dirname,lane,'qa1619_mv3_source_worker_attach_11.cjs');
 assert.equal(sha(f),fixtureSHA);
 const p=cp.spawnSync(process.execPath,[f],{cwd:root,encoding:'utf8',timeout:30000,windowsHide:true});
 assert.equal(p.status,0,lane+': '+String(p.stderr||'').slice(-1400));
 const marker='QA1619_MV3_ATTACH_SOURCE_EXACT ';
 const line=String(p.stdout).split(/\r?\n/).find(x=>x.startsWith(marker));
 assert.ok(line,lane+' worker boundary result missing');
 const result=JSON.parse(line.slice(marker.length));
 assert.equal(result.testSHA256,sourceSHA);
 assert.equal(result.passed,11);
 assert.equal(result.failed,0);
 assert.equal(result.retryOnlyExactMissingTarget,true);
 assert.equal(result.maxAttempts,3);
 assert.equal(result.unrelatedErrorsFailClosed,true);
 total+=result.passed;
}
assert.equal(total,22);
console.log('QA1619_MV3_ATTACH_PAIRED '+JSON.stringify({
 sourceSHA256:sourceSHA,passing:total,total,failed:0,
 authenticatedPhysicalSends:0,release:'BLOCKED'
}));
