'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),
fs=require('node:fs'),crypto=require('node:crypto'),cp=require('node:child_process');
const root=path.resolve(__dirname,'../..');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const manifest=require('./qa1617_source_selection_manifest.json');
const fixtureSHA='F3AB5343BA02BE5F6D4F0FDC3AD6DDE165174AE61014216D245869B749776896';
assert.equal(sha(path.join(root,'application/popup.js')),manifest.newPopupSHA256);
let total=0;
for(const lane of ['PRIMARY','IDENTICAL']){
 const file=path.join(__dirname,lane,'qa1617_saved_sequence_source_exact_30.cjs');
 assert.equal(sha(file),fixtureSHA,'paired fixture byte-exact SHA256');
 const p=cp.spawnSync(process.execPath,[file],{cwd:root,encoding:'utf8',timeout:30000,windowsHide:true});
 assert.equal(p.status,0,lane+': '+String(p.stderr||'').slice(-1200));
 const mark='QA1617_VALIDATED_SAVED_SEQUENCE ';
 const line=String(p.stdout).split(/\r?\n/).find(x=>x.startsWith(mark));
 assert.ok(line,lane+' exact source result missing');
 const result=JSON.parse(line.slice(mark.length));
 assert.equal(result.sourceSHA256,manifest.newPopupSHA256);
 assert.equal(result.passing,result.total);
 assert.ok(result.total>=30,'at least thirty actual source probes');
 assert.equal(result.failed,0);
 assert.equal(result.invalidSelectedSequencesCannotBeLoaded,true);
 assert.equal(result.actualDropdownAndStoppedResetFunctionsExercised,true);
 assert.equal(result.authenticatedPhysicalSends,0);
 total+=result.passing;
}
assert.ok(total>=60);
console.log('QA1617_PAIRED_SAVED_SEQUENCE '+JSON.stringify({
 sourceSHA256:manifest.newPopupSHA256,
 passing:total,total,failed:0,fixtureSHA256:fixtureSHA,
 physicalAuthenticatedSends:0,release:'BLOCKED'
}));
