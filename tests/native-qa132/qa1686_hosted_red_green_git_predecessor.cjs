'use strict';
const cp=require('node:child_process'),fs=require('node:fs'),
 path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),
 crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..');
const baseline=cp.execFileSync('git',['show',
'2bab1b4c518eb72892de9526078e3ec8ca262b24:application/background.js'],
{cwd:root,windowsHide:true,timeout:25000,maxBuffer:5*1024*1024});
const sha=b=>crypto.createHash('sha256').update(b).digest('hex').toUpperCase();
assert.equal(sha(baseline),'3718F69280F5A51C3C8C9DF20E0F3804133AE36931D4E26DA48B0004FEBDF65A');
const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'skipeon-qa1686-frozen-owner-'));
try {
 const original=path.join(temporary,'qa1682-background.bin');
 fs.writeFileSync(original,baseline);
 const target=path.join(root,'application/background.js');
 assert.equal(sha(fs.readFileSync(target)),'EAC7B9AE4648A1939A27C07125822ACE9BB00856DDAB872E2BE391ABB23C5FDE');
 const result=cp.spawnSync(process.execPath,[
  path.join(root,'tests/native-qa132/qa1686_exact_postwrite_owner_red_green.cjs'),
  original,target
 ],{cwd:root,encoding:'utf8',timeout:45000,maxBuffer:2*1024*1024,windowsHide:true});
 if(result.stdout)process.stdout.write(result.stdout);
 if(result.stderr)process.stderr.write(result.stderr);
 assert.equal(result.status,0,'Pinned QA1686 malformed-owner regression must pass');
} finally {fs.rmSync(temporary,{recursive:true,force:true});}
