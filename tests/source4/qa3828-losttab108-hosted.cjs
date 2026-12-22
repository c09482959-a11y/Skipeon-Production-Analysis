'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const crypto=require('node:crypto'),cp=require('node:child_process');
const ROOT=path.resolve(__dirname,'../..');
const SOURCE=path.join(ROOT,'application','background.js');
const FIXTURE=path.join(__dirname,'qa3828_losttab108.cjs');
const SOURCE_PIN='4F38E5D090FB426260F0ACFBECF8146347247F6A61ED2654EB8C7117C732022A';
const FIXTURE_PIN='87CE5BCBE328582646740C32E8E98F84C64613CF297C3935286098986A25D45C';
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
assert.equal(sha(SOURCE),SOURCE_PIN,'Source4 identity mismatch');
assert.equal(sha(FIXTURE),FIXTURE_PIN,'Expanded source-bound 108-case fixture modified');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'skipeon-source4-108-'));
function run(sourceFile,expectedSuccess){
  const proc=cp.spawnSync(process.execPath,[FIXTURE,sourceFile,'fixed'],{
    cwd:ROOT,encoding:'utf8',windowsHide:true,timeout:60000,maxBuffer:8*1024*1024
  });
  assert.equal(proc.error,undefined,String(proc.error||''));
  assert.equal(proc.status===0,expectedSuccess,(proc.stderr||'').slice(-1100));
  const lines=(proc.stdout||'').split(/\r?\n/).filter(l=>l.startsWith('{')&&l.endsWith('}'));
  assert.equal(lines.length,1,'one JSON receipt');
  const result=JSON.parse(lines[0]);
  assert.equal(result.total,108);
  assert.equal(result.physicalSends,0);assert.equal(result.chromeActions,0);
  return result;
}
function rejectedAfterAcknowledgment(result,key,shouldBeUnsafe){
  const cases=result.rows.filter(x=>x.writer==='LOST_TAB'&&
     x.persistence==='SUCCESS'&&x.change===key);
  assert.equal(cases.length,1,'one exact post-ack test '+key);
  const c=cases[0];
  assert.equal(c.postAwaitWrites,shouldBeUnsafe);
  assert.equal(c.returned,shouldBeUnsafe);
  assert.equal(c.pass,!shouldBeUnsafe);
}
function writeMutant(name,code){
  const p=path.join(temp,name+'.js');
  fs.writeFileSync(p,code,'utf8');return p;
}
try {
  const positive=[];
  for(const lane of ['PRIMARY','IDENTICAL']){
    const v=run(SOURCE,true);
    assert.equal(v.sourceSHA256.toUpperCase(),SOURCE_PIN);
    assert.equal(v.passed,108);assert.equal(v.failed,0);
    assert.equal(v.unsafeWrites,0);assert.equal(v.changedOwnerCasesDenied,104);
    assert.equal(v.unchangedOwnerControls,4);
    assert(v.rows.every(r=>r.pass===true));
    for(const type of ['STOP_AFTER_FIRST_WRITE','STOP_DURING_SECOND_WRITE',
       'PHYSICAL_LOST_AFTER_FIRST_ACK','RECEIPT_ROTATED_AFTER_FIRST_ACK'])
       rejectedAfterAcknowledgment(v,type,false);
    positive.push({lane,cases:108,
      keys:v.rows.map(r=>r.writer+'/'+r.persistence+'/'+r.change)});
  }
  assert.deepEqual(positive[0].keys,positive[1].keys);
  const current=fs.readFileSync(SOURCE,'utf8');
  const stopGuard='record.skipeonStopRecoveryFenceV1===null && stillOwned()';
  assert.equal(current.split(stopGuard).length,2);
  const stop=run(writeMutant('STOP_FENCE_BYPASS',current.replace(stopGuard,'true && stillOwned()')),false);
  assert(stop.failed>=2,'unsafe Stop bypass detected');
  for(const type of ['STOP_AFTER_FIRST_WRITE','STOP_DURING_SECOND_WRITE'])
    rejectedAfterAcknowledgment(stop,type,true);
  const physical='        const lastPhysical=await unique();';
  assert.equal(current.split(physical).length,2);
  const physicalMutant=current.replace(physical,'        const lastPhysical={id:b.tabId};');
  const physicalRun=run(writeMutant('PHYSICAL_OWNER_FABRICATION',physicalMutant),false);
  assert(physicalRun.failed>=1,'fabricated physical owner detected');
  rejectedAfterAcknowledgment(physicalRun,'PHYSICAL_LOST_AFTER_FIRST_ACK',true);
  const anchor='        const lastPhysical=await unique();';
  const comparator=[
    '            !sameDurableSerializedOwners(',
    '                JSON.stringify(await readDurableDispatchEvidence(s)),',
    '                JSON.stringify(r))) return false;'
  ].join('\n');
  const anchorIndex=current.indexOf(anchor);
  assert(anchorIndex>=0);
  const suffix=current.slice(anchorIndex);
  assert.equal(suffix.split(comparator).length,2);
  const wrongReceipt=current.slice(0,anchorIndex)+
    suffix.replace(comparator,'            false) return false;');
  const receiptRun=run(writeMutant('RECEIPT_RECHECK_BYPASS',wrongReceipt),false);
  assert(receiptRun.failed>=1,'wrong durable receipt detected');
  rejectedAfterAcknowledgment(receiptRun,'RECEIPT_ROTATED_AFTER_FIRST_ACK',true);
  console.log('SOURCE4_PHYSICAL_RECEIPT_FENCES_NONRELEASE '+JSON.stringify({
    schema:'skipeon-source4-108-primary-identical-physical-receipt-stop-mutation-v1',
    sourceSHA256:SOURCE_PIN,fixtureSHA256:FIXTURE_PIN,
    originalCasesPreserved:104,passing:216,negativeMutantsKilled:3,
    stopMutantFailed:stop.failed,physicalMutantFailed:physicalRun.failed,
    receiptMutantFailed:receiptRun.failed,originalMandatory:'RED',
    installedProduction:false,physicalSends:0,G17:'BLOCKED',G18:'BLOCKED',
    releaseAuthority:false
  }));
}finally{fs.rmSync(temp,{recursive:true,force:true});}
