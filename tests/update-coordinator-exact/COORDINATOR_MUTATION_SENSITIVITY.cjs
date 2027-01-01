
'use strict';
// Test-only adversarial mutations in temporary folders. Never edit source checkout.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const cp=require('node:child_process');
const root=__dirname;
const original=fs.readFileSync(path.join(root,'coordinator_original.cjs'));
const candidate=fs.readFileSync(path.join(root,'coordinator_trial.cjs'),'utf8');
const harness=fs.readFileSync(path.join(root,'COORDINATOR_BEHAVIOR_DIFFERENTIAL.cjs'));
const mutations=[
 ['weaken_version_order','return x[i]>y[i];return false;','return x[i]<y[i];return false;'],
 ['disable_channel_binding','m.channel!==channel||m.extensionId!==extensionId||','false&&m.channel!==channel||m.extensionId!==extensionId||'],
 ['disable_phase_validation',"!['PREPARE','COMMITTED','ABORTED'].includes(m.phase)",'false'],
 ['ignore_authorization',"if(!await a.authorized(m))return result('HOLD_UNAUTHORIZED_RELEASE');","if(false)return result('HOLD_UNAUTHORIZED_RELEASE');"],
 ['permit_unverified_payload',"if(!await verifyPayload(m,a.readFile,a.sha256))return result('HOLD_PAYLOAD_INTEGRITY');","if(false)return result('HOLD_PAYLOAD_INTEGRITY');"],
 ['skip_rollback_protection',"if(prior&&m.generation<prior.generation)return result('HOLD_GENERATION_ROLLBACK');","if(false)return result('HOLD_GENERATION_ROLLBACK');"],
 ['skip_prior_update_pending',"if(prior&&!['VERIFIED','ABORTED'].includes(prior.phase)&&!same)return result('HOLD_PRIOR_UPDATE_PENDING');","if(false)return result('HOLD_PRIOR_UPDATE_PENDING');"]
];
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'skipeon-v7o3-mutation-'));
try{
 const results=[];
 for(const [id,needle,replacement] of mutations){
   assert.equal(candidate.split(needle).length,2,'MUTATION_SOURCE_IDENTICAL_'+id);
   const folder=path.join(dir,id);
   fs.mkdirSync(folder);
   fs.writeFileSync(path.join(folder,'coordinator_original.cjs'),original);
   fs.writeFileSync(path.join(folder,'coordinator_trial.cjs'),candidate.replace(needle,replacement));
   fs.writeFileSync(path.join(folder,'COORDINATOR_BEHAVIOR_DIFFERENTIAL.cjs'),harness);
   const run=cp.spawnSync(process.execPath,[path.join(folder,'COORDINATOR_BEHAVIOR_DIFFERENTIAL.cjs')],{cwd:folder,encoding:'utf8',timeout:20000,maxBuffer:1024*1024});
   const detected=run.status!==0 && (run.stderr||'').includes('AssertionError');
   assert.ok(detected,'CRITICAL_MUTANT_UNDETECTED_'+id);
   results.push({id,detected});
 }
 console.log(JSON.stringify({passed:results.length,total:7,allMutantsDetected:true,mutants:results}));
} finally {
 fs.rmSync(dir,{recursive:true,force:true});
}
