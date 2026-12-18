'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),
fs=require('node:fs'),crypto=require('node:crypto'),cp=require('node:child_process');
const root=path.resolve(__dirname,'../..');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const sourceSHA='BA7DB0AEF13C1C21A61D8A629E34F9F27CCAEFCCD02C8DBAD219C662ECED964F';
const currentApplicationSHA='29246841FDC3A637AD61EF559D791AC94AA79714AEEBCEE819E72B4EDD7AEA21';
const fixtureSHA='34050887766E2BA74BF4812F2A9717D0BBC77D0F505142FC05D9065E5C0BD30A';
assert.equal(sha(path.join(root,'application/popup.js')),currentApplicationSHA);
let total=0;
for(const lane of ['PRIMARY','IDENTICAL']){
 const file=path.join(__dirname,lane,'qa1612_corrupted_edit_boundary_15.cjs');
 assert.equal(sha(file),fixtureSHA);
 const p=cp.spawnSync(process.execPath,[file],{cwd:root,encoding:'utf8',timeout:30000,windowsHide:true});
 assert.equal(p.status,0,lane+': '+String(p.stderr||'').slice(-1300));
 const marker='QA1612_CORRUPTED_CANONICAL_EDIT ';
 const line=String(p.stdout).split(/\r?\n/).find(x=>x.startsWith(marker));
 assert.ok(line,lane+': missing native source-bound outcome');
 const result=JSON.parse(line.slice(marker.length));
 assert.equal(result.sourceSHA256,sourceSHA);
 assert.equal(result.total,15);
 assert.equal(result.passing,15);
 assert.equal(result.negative,12);
 assert.equal(result.positive,3);
 assert.equal(result.historicalMalformedNumberReachedTransform,true);
 assert.equal(result.candidateMalformedNumberBlockedBeforeTransform,true);
 assert.equal(result.physicalAuthenticatedSends,0);
 total+=result.passing;
}
assert.equal(total,30);
console.log('QA1612_PAIRED_CANONICAL_EDIT '+JSON.stringify({
 sourceSHA256:sourceSHA,passing:total,total,failed:0,
 historicalUnsafeBoundaryReproduced:true,
 protectedCorruptCanonicalEntries:true,physicalAuthenticatedSends:0,
 release:'BLOCKED'
}));
