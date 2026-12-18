'use strict';
const cp=require('node:child_process'),fs=require('node:fs'),crypto=require('node:crypto'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const background=path.join(root,'application/background.js');
const expectedSource='9B0C00D257321D8A49D40168E7E42127D04A80804186C981F79283B2DF6A452C';
const expectedFixture='FDD70EDDBFD0E445AEF004B0C7C970B3E79771E51FA181C2D1ABE29AB08C01A7';
assert.equal(sha(background),expectedSource);
let total=0;
for(const lane of ['PRIMARY','IDENTICAL']){
 const file=path.join(__dirname,lane,'qa1599_postwrite_create_stop_owner_18.cjs');
 assert.equal(sha(file),expectedFixture,'paired immutable lane integrity');
 const r=cp.spawnSync(process.execPath,[file],{cwd:root,encoding:'utf8',timeout:20000,windowsHide:true,maxBuffer:4*1024*1024});
 assert.equal(r.status,0,lane+' '+(r.stderr||'').slice(-1000));
 const mark='QA1599_PRECREATE_DURABLE_FENCE ';
 const line=(r.stdout||'').split(/\r?\n/).find(x=>x.startsWith(mark));
 assert.ok(line,lane+' source-bound JSON case result missing');
 const report=JSON.parse(line.slice(mark.length));
 assert.equal(report.sourceSHA256,expectedSource);
 assert.equal(report.passed,18);
 assert.equal(report.negative,17);
 assert.equal(report.positive,1);
 assert.equal(report.actualPhysicalChatGPTSends,0);
 total+=report.passed;
}
assert.equal(total,36);
console.log('QA1599_PAIRED_STOP_OWNER '+JSON.stringify({sourceSHA256:expectedSource,
 passing:total,total,failed:0,unauthenticated:true,noPhysicalSends:true,
 release:'BLOCKED'}));
