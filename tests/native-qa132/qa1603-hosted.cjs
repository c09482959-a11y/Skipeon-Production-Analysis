'use strict';
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),
assert=require('node:assert/strict'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const sourceSHA='18A3AEAA92211958F6B39DAEE87BF39D59EE61A7B208AD64A75D62D70A756DB2';
const fixtureSHA='926341BFB5646BAD960CD6EC843A032F64725B2836B59C12DAC94B4E7D870B3C';
assert.equal(sha(path.join(root,'application/background.js')),sourceSHA);
let passed=0;
for(const lane of ['PRIMARY','IDENTICAL']){
 const f=path.join(__dirname,lane,'qa1603_second_create_stop_owner_23.cjs');
 assert.equal(sha(f),fixtureSHA,'independent paired test fixture mutated');
 const p=cp.spawnSync(process.execPath,[f],{cwd:root,encoding:'utf8',
  timeout:25000,windowsHide:true,maxBuffer:4*1024*1024});
 assert.equal(p.status,0,lane+': '+String(p.stderr||'').slice(-850));
 const marker='QA1603_SECOND_CREATE_STOP_OWNER ';
 const line=String(p.stdout).split(/\r?\n/).find(x=>x.startsWith(marker));
 assert.ok(line,lane+' evidence missing');
 const j=JSON.parse(line.slice(marker.length));
 assert.equal(j.sourceSHA256,sourceSHA);
 assert.equal(j.passing,23);
 assert.equal(j.negative,22);
 assert.equal(j.positive,1);
 assert.equal(j.authenticatedPhysicalSends,0);
 passed+=j.passing;
}
assert.equal(passed,46);
console.log('QA1603_PAIRED_SECOND_CREATE '+JSON.stringify({
 sourceSHA256:sourceSHA,passing:passed,total:46,failing:0,
 physicalAuthenticatedSends:0,release:'BLOCKED'}));
