'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const crypto=require('node:crypto'),cp=require('node:child_process');
const ROOT=path.resolve(__dirname,'../..');
const SOURCE=path.join(ROOT,'application','background.js');
const FIXTURE=path.join(__dirname,'qa3828_losttab106.cjs');
const SRC_PIN='961715113DEC160AA6E34F3219A65EDF430E8C9E858321ED6695D39E4928BFE6';
const FIX_PIN='4F5AAB7C87EA251A5BBFA5C095DB840FFC7370710E6797E7564E3C513F6A52D6';
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
assert.equal(sha(SOURCE),SRC_PIN,'Source4 exact-source nonrelease pin');
assert.equal(sha(FIXTURE),FIX_PIN,'Unmodified 104 originals plus two Stop cases fixture pin');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'skipeon-source4-losttab-nonrelease-'));
function run(source,expectSuccess){
 const r=cp.spawnSync(process.execPath,[FIXTURE,source,'fixed'],
   {cwd:ROOT,encoding:'utf8',windowsHide:true,timeout:60000,maxBuffer:8*1024*1024});
 assert.equal(r.error,undefined,String(r.error||''));
 assert.equal(Boolean(r.status===0),expectSuccess,(r.stderr||'').slice(-1300));
 const lines=(r.stdout||'').split(/\r?\n/).filter(x=>x.startsWith('{')&&x.endsWith('}'));
 assert.equal(lines.length,1,'Exactly one structured source-bound receipt required');
 return JSON.parse(lines[0]);
}
try {
 const positives=[];
 for(const lane of ['PRIMARY','IDENTICAL']){
   const d=run(SOURCE,true);
   assert.equal(d.sourceSHA256.toUpperCase(),SRC_PIN);
   assert.equal(d.total,106);assert.equal(d.passed,106);assert.equal(d.failed,0);
   assert.equal(d.unsafeWrites,0);assert.equal(d.physicalSends,0);assert.equal(d.chromeActions,0);
   assert.equal(d.changedOwnerCasesDenied,102);
   assert.equal(d.unchangedOwnerControls,4);
   assert(d.rows.every(x=>x.pass===true));
   const stop=d.rows.filter(x=>x.writer==='LOST_TAB'&&
       ['STOP_AFTER_FIRST_WRITE','STOP_DURING_SECOND_WRITE'].includes(x.change));
   assert.equal(stop.length,2);
   assert(stop.every(x=>x.returned===false&&x.postAwaitWrites===false));
   positives.push({lane,cases:d.passed,
      caseKeys:d.rows.map(x=>x.writer+'/'+x.persistence+'/'+x.change),
      stopCases:stop.map(x=>x.change)});
 }
 assert.deepEqual(positives[0].caseKeys,positives[1].caseKeys);
 const original=fs.readFileSync(SOURCE,'utf8');
 const guard='record.skipeonStopRecoveryFenceV1===null && stillOwned()';
 assert.equal(original.split(guard).length,2,'Single exact source guard mutation target');
 const mutantPath=path.join(tmp,'UNSAFE_STOP_FENCE_MUTANT_DO_NOT_INSTALL.js');
 fs.writeFileSync(mutantPath,original.replace(guard,'true && stillOwned()'),'utf8');
 const mutant=run(mutantPath,false);
 assert.equal(mutant.total,106);
 assert(mutant.failed>=2,'Unsafe Stop bypass mutation must be caught');
 const unsafe=mutant.rows.filter(x=>['STOP_AFTER_FIRST_WRITE','STOP_DURING_SECOND_WRITE'].includes(x.change));
 assert.equal(unsafe.length,2);
 assert(unsafe.some(x=>x.postAwaitWrites===true && x.pass===false),
   'A falsely accepted late Stop must be detected');
 assert.equal(mutant.physicalSends,0);assert.equal(mutant.chromeActions,0);
 console.log('SOURCE4_TWO_STAGE_LOST_TAB_NONRELEASE '+JSON.stringify({
   schema:'skipeon-source4-two-stage-losttab-106-paired-mutation-v1',
   sourceSHA256:SRC_PIN,fixtureSHA256:FIX_PIN,
   positiveCases:212,pairedCopiedCaseIDs:true,negativeMutantFailed:mutant.failed,
   physicalSends:0,productionInstalled:false,
   G16Original:'RED',G17:'BLOCKED',G18:'BLOCKED',releaseAuthority:false
 }));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
