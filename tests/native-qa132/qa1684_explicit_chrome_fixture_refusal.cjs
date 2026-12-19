'use strict';
const path=require('node:path'),fs=require('node:fs'),cp=require('node:child_process'),
 assert=require('node:assert/strict'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..');
const source=path.join(root,'application/background.js'),
 loader=path.join(root,'tests/native-qa132/qa1684_strict_original_vm_context_loader.cjs');
const hash=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
assert.equal(hash(source),'3718F69280F5A51C3C8C9DF20E0F3804133AE36931D4E26DA48B0004FEBDF65A');
const rows=[];
for(const lane of ['ORIGINAL','ADAPTED']){
 const fixture=path.join(root,'tests/g16',lane,'queue_regression_tests.js');
 assert.equal(hash(fixture),lane==='ORIGINAL'?
 'D490113A0BEF31A8D1BFAEE787A6650D9F11AA4FDFCA9EA19E52DDC1BCDF281D':
 '9372478DC7999E7C6FB0A4E89CE1A02F49DF8EEE1E4EA99E9C99B7AD449A995C');
 const output=cp.spawnSync(process.execPath,['--require',loader,fixture],{
  cwd:root,env:{...process.env,QA1683_CURRENT_SOURCE:source,SKI_QUEUE_CASE_ORDINAL:'1'},
  encoding:'utf8',timeout:30000,maxBuffer:8*1024*1024,windowsHide:true
 });
 const result=(output.stdout||'')+'\n'+(output.stderr||'');
 assert.equal(output.status,1,'An explicit Chrome fixture may not be overridden by a harness adapter');
 assert.ok(result.includes('Refusing to replace an explicitly supplied Chrome fixture'),
  'One original browser mock was silently overwritten');
 rows.push({lane,explicitChromeFixtureRefused:true});
}
console.log('QA1684_EXPLICIT_CHROME_COLLISION_NEGATIVE_PROOF '+JSON.stringify({
 originalAssertionsUnchanged:true,cases:rows.length,negativeAllPassed:true,
 noUnapprovedBrowserOverride:true,release:'BLOCKED',rows
}));