'use strict';
// Diagnostic-only adaptation of seven pre-owner-storage legacy VM setups.
// NEVER substitute this for the mandatory unmodified original/ADAPTED G16 gate.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),
 crypto=require('node:crypto'),assert=require('node:assert/strict'),
 cp=require('node:child_process');
const root=path.resolve(__dirname,'../..');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex').toUpperCase();
const read=p=>fs.readFileSync(p,'utf8');
const actual=path.join(root,'application/background.js');
assert.equal(hash(fs.readFileSync(actual)),'AD7F8B3E8E575479DB446E79AEB38E215A9FF98DFAA0368214075A0F2D579460');
const expectedFixtures={"ORIGINAL":"D490113A0BEF31A8D1BFAEE787A6650D9F11AA4FDFCA9EA19E52DDC1BCDF281D","ADAPTED":"9372478DC7999E7C6FB0A4E89CE1A02F49DF8EEE1E4EA99E9C99B7AD449A995C"};
const expectedFailureNamesSHA='0B4BF4C1C727AFF70AECA2E0419A8D6E0E3665F76560BEB5178CA61EDB675B30';
const oldMarker="    for (const fragment of fragments) vm.runInContext(fragment, context);\n    // Complete native diagnostic dependencies only when the caller's";
const replacement="    for (const fragment of fragments) vm.runInContext(fragment, context);\n    // QA1542 DIAGNOSTIC ONLY: load actual existing post-write owner\n    // dependencies into the two legacy cases, without replacing mocks,\n    // altering a Send path, or changing original case/assertion content.\n    if ([11,157].includes(nextCaseOrdinal)) {\n      for (const [name,from,to] of [\n        ['sameDurableSerializedOwners','function sameDurableSerializedOwners(',null],\n        ['requireManualReview','async function requireManualReview(', 'function normalizeChatTargetUrl('],\n        ['exactReadyPostwriteOwner','async function exactReadyPostwriteOwner(', 'async function recordBusyReadyObservation(']\n      ]) {\n        if (vm.runInContext('typeof '+name,context)==='undefined') {\n          const exactFragment=to ? between(from,to) : between(from,'\\n}\\n')+'\\n}';\n          vm.runInContext(exactFragment,context);\n        }\n      }\n    }\n    // QA1481 independent diagnostic only: historical extracted tests did not\n    // supply Chrome storage. Preserve each case body and assertion unchanged.\n    if (QA1481_FOCUSED.has(nextCaseOrdinal) &&\n        typeof context.reconcileOrSubmit==='function') {\n        const live=context.reconcileOrSubmit;\n        // Real source comparator, not a permissive replacement.\n        if (vm.runInContext('typeof sameDurableSerializedOwners',context)==='undefined')\n            vm.runInContext(between('function sameDurableSerializedOwners(', '\\n}\\n')+'\\n}',context);\n        context.reconcileOrSubmit=async (state,...args)=>{\n            if (!state.runEpoch && !Number.isFinite(state.startedAt))\n                state.startedAt=8675309;\n            const clone=v=>JSON.parse(JSON.stringify(v));\n            const local={\n                automationState:clone(state),\n                automationUserStop:false,\n                automationRunEpoch:state.runEpoch||null,\n                skipeonStopPriorityIntentV1:null\n            };\n            if(!context.chrome)context.chrome={};\n            if(!context.chrome.storage)context.chrome.storage={};\n            const priorLocal=context.chrome.storage.local;\n            context.chrome.storage.local={\n                ...(priorLocal||{}),\n                get:async keys=>{\n                    const names=typeof keys==='string'?[keys]:keys||Object.keys(local);\n                    return Object.fromEntries(names.filter(k=>Object.hasOwn(local,k))\n                        .map(k=>[k,clone(local[k])]));\n                }\n            };\n            if(!context.chrome.storage.session)context.chrome.storage.session={\n                get:async keys=>({skipeonStopRecoveryFenceV1:null})\n            };\n            const priorPersist=context.persistState;\n            context.persistState=async (candidate,...options)=>{\n                const response=await priorPersist(candidate,...options);\n                // Only successful mocked persistence changes the simulated\n                // canonical record; rejected and throwing writes cannot.\n                if(response!==false){\n                    local.automationState=clone(candidate);\n                    local.automationRunEpoch=candidate.runEpoch||null;\n                }\n                return response;\n            };\n            return live(state,...args);\n        };\n    }\n    // QA1484 source-exact independent legacy VM diagnostic. The original\n    // case 303 mocks a successful commit but has no Chrome local/session\n    // storage to read back the committed READY owner. Supply only that\n    // missing canonical local/session proof; preserve test body/assertions.\n    if ([8,53,183,186,187,303,311].includes(nextCaseOrdinal)) {\n        if (vm.runInContext('typeof sameDurableSerializedOwners',context)==='undefined')\n            vm.runInContext(between('function sameDurableSerializedOwners(', '\\n}\\n')+'\\n}',context);\n        const clone=v=>JSON.parse(JSON.stringify(v));\n        const local={\n            automationState:null,\n            automationRunEpoch:null,\n            automationUserStop:false,\n            skipeonStopPriorityIntentV1:null\n        };\n        const priorPersist=context.persistState;\n        context.persistState=async(candidate,...args)=>{\n            const outcome=await priorPersist(candidate,...args);\n            if (outcome!==false && outcome!==null) {\n                local.automationState=clone(candidate);\n                local.automationRunEpoch=candidate.runEpoch;\n            }\n            return outcome;\n        };\n        if (!context.chrome) context.chrome={};\n        if (!context.chrome.storage) context.chrome.storage={};\n        context.chrome.storage.local={\n            get:async keys=>Object.fromEntries(keys.filter(key=>\n                Object.hasOwn(local,key)).map(key=>[key,clone(local[key])]))\n        };\n        context.chrome.storage.session={\n            get:async()=>({skipeonStopRecoveryFenceV1:null})\n        };\n    }\n    // QA1545 DIAGNOSTIC ONLY: positive ACK legacy mocks omit Chrome native\n    // local/session records entirely; actual controller's post-write owner\n    // proof is left unchanged and must read a real accepted canonical state.\n    if ([11,157].includes(nextCaseOrdinal)) {\n        const durable={automationState:null,automationRunEpoch:null,\n            automationUserStop:false,skipeonStopPriorityIntentV1:null};\n        const nativeClone=v=>JSON.parse(JSON.stringify(v));\n        if (!context.chrome)context.chrome={};\n        if (!context.chrome.storage)context.chrome.storage={};\n        context.chrome.storage.local={\n            ...(context.chrome.storage.local||{}),\n            get:async keys=>{\n                const list=typeof keys==='string'?[keys]:Array.isArray(keys)?keys:Object.keys(durable);\n                return Object.fromEntries(list.filter(k=>Object.hasOwn(durable,k))\n                     .map(k=>[k,nativeClone(durable[k])]));\n            }\n        };\n        context.chrome.storage.session={\n            ...(context.chrome.storage.session||{}),\n            get:async()=>({skipeonStopRecoveryFenceV1:null})\n        };\n        const originalPersist=context.persistState;\n        context.persistState=async(candidate,...args)=>{\n            const response=await originalPersist(candidate,...args);\n            if(response!==false && response!==null) {\n                durable.automationState=nativeClone(candidate);\n                durable.automationRunEpoch=candidate.runEpoch||null;\n            }\n            return response;\n        };\n    }\n    // Old ordinal 8/53 VM fixtures omit the mandatory run epoch entirely.\n    // Inject a diagnostic-only synthetic epoch into those two test inputs\n    // before invoking exact current-source READY. No test assertion changes.\n    if ([8,53].includes(nextCaseOrdinal) &&\n        typeof context.waitForSafeSubmissionWindow==='function') {\n        const actualReady=context.waitForSafeSubmissionWindow;\n        context.waitForSafeSubmissionWindow=(state,...args)=>{\n            if (!state.runEpoch) state.runEpoch='legacy-diagnostic-owned-run';\n            if (!state.phase) state.phase='READY';\n            return actualReady(state,...args);\n        };\n    }\n    // Complete native diagnostic dependencies only when the caller's";
const insertBefore="const requestedOrdinal = process.env.SKI_QUEUE_CASE_ORDINAL === undefined";
const insertText="const QA1481_FOCUSED = new Set([15,72,73,79,81,197,276]);\n";
const dirname=fs.mkdtempSync(path.join(root,'tests/g16','.qa1481-'));
const names=text=>[...text.matchAll(/await test\('([^']+)'/g)].map(x=>x[1]);
const checks=text=>(text.match(/assert\./g)||[]).length;
let passing=0,unwaived=0;
const lanes=[];
try {
 fs.copyFileSync(actual,path.join(dirname,'background.js'));
 for(const lane of ['ORIGINAL','ADAPTED']) {
  const originalPath=path.join(root,'tests/g16',lane,'queue_regression_tests.js');
  const rawOriginal=fs.readFileSync(originalPath);
  assert.equal(hash(rawOriginal),expectedFixtures[lane],lane+' original G16 fixture mutated');
  const original=rawOriginal.toString('utf8').replace(/\r\n/g,'\n');
  assert.equal(original.split(oldMarker).length,2,lane+' unique source extraction anchor');
  assert.equal(original.split(insertBefore).length,2,lane+' unique ordinal anchor');
  const adapted=original.replace(oldMarker,replacement).replace(insertBefore,insertText+insertBefore);
  assert.deepEqual(names(adapted),names(original),'all 324 case names intact');
  assert.equal(names(original).length,324);
  assert.equal(checks(adapted),checks(original),'all assertion references intact');
  const laneDir=path.join(dirname,lane);fs.mkdirSync(laneDir);
  const diagPath=path.join(laneDir,'queue_regression_tests.js');
  fs.writeFileSync(diagPath,adapted,'utf8');
  const z=cp.spawnSync(process.execPath,[diagPath],{
    cwd:root,windowsHide:true,encoding:'utf8',timeout:130000,maxBuffer:16*1024*1024});
  assert.equal(z.status,1,'legacy diagnostic must RETAIN remaining 77 G16 failures');
  const output=(z.stdout||'')+'\n'+(z.stderr||'');
  const lines=output.split(/\r?\n/);
  const passed=lines.filter(x=>x.startsWith('PASS ')).length;
  const failed=lines.filter(x=>x.startsWith('FAIL ')).map(x=>
    x.slice(5).split(' AssertionError')[0].split(' TypeError')[0]);
  console.log('QA1542_EXACT_DIAGNOSTIC_FAILURE_NAMES '+JSON.stringify({diagnostic:__filename,lane,passed,failed}));
  assert.equal(passed,247,lane+' correct independent diagnostic PASS count');
  assert.equal(failed.length,77,lane+' remaining unwaived original assertions');
  assert.equal(hash(Buffer.from(JSON.stringify(failed))),expectedFailureNamesSHA,
    lane+' exact remaining 77 failure identities must equal QA1479');
  lanes.push({lane,originalFixtureSHA256:expectedFixtures[lane],
    unchangedCaseCount:324,unchangedAssertReferences:checks(original),
    passing:passed,unwaived:failed.length,diagnosticFixtureSHA256:hash(Buffer.from(adapted))});
  passing+=passed;unwaived+=failed.length;
 }
 assert.equal(passing,494);assert.equal(unwaived,154);
 console.log('QA1481_DIAGNOSTIC_ONLY '+JSON.stringify({
   sourceSHA256:'AD7F8B3E8E575479DB446E79AEB38E215A9FF98DFAA0368214075A0F2D579460',passing,unwaived,lanes,
   originalMandatoryG16Waived:false,originalMandatoryG16StillFailed182:true,
   release:'BLOCKED',authenticatedSends:0}));
}finally{fs.rmSync(dirname,{recursive:true,force:true});}
