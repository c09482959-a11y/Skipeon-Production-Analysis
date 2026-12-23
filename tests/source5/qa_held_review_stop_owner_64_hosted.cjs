'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {spawnSync}=require('node:child_process');
const {createHash}=require('node:crypto');

const root=path.resolve(__dirname,'..','..');
const sourceBytes=fs.readFileSync(path.join(root,'application','background.js'));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex').toUpperCase();
const applicationSHA='96AA1AF46B48A4AC010C66184DE90DB6FA69E5BE6BAFB758530F1DADDDFACFAC';
assert.equal(hash(sourceBytes),applicationSHA,'No source substitution');
const modernManifest=JSON.parse(fs.readFileSync(path.join(root,'tests','g16_modern',
    'G16_MODERN_SIX_LANE_SOURCE_MANIFEST.json'),'utf8'));
const legacyManifest=JSON.parse(fs.readFileSync(path.join(root,'tests','g16',
    'G16_SOURCE_MANIFEST.json'),'utf8'));
const lanes=[
    ['LEGACY_ORIGINAL',path.join('tests','g16','ORIGINAL','queue_regression_tests.js'),
        legacyManifest.exactFixtureSHA256.ORIGINAL],
    ['LEGACY_ADAPTED',path.join('tests','g16','ADAPTED','queue_regression_tests.js'),
        legacyManifest.exactFixtureSHA256.ADAPTED],
    ...['ADAPTED','ORIGINAL_MODERN','FROZEN'].flatMap(kind=>
        ['PRIMARY','IDENTICAL'].map(copy=>
            [kind+'_'+copy,path.join('tests','g16_modern',kind,copy,'tests',
                'queue_regression_tests.js'),modernManifest.fixtureSHA256[kind][copy]]
        )
    )
];
const cases=[
    ['OWNER_POSITIVE','',true],
    ['LOCAL_MANUAL_STOP','durableControl.automationUserStop=true;',false],
    ['LOCAL_STOP_PRIORITY','durableControl.skipeonStopPriorityIntentV1={revision:13};',false],
    ['SESSION_EMERGENCY_STOP','sessionStop={revision:29};',false],
    ['FOREIGN_DURABLE_EPOCH',"durableControl.automationRunEpoch='foreign-run';",false],
    ['CHANGED_DURABLE_QUEUE_TAIL',"durableControl.automationState.queue[1]='another unrelated prompt';",false],
    ['CHANGED_DURABLE_CURRENT_MESSAGE',"durableControl.automationState.currentMessage='another prompt';",false],
    ['CHANGED_DURABLE_TAB','durableControl.automationState.tabId=999;',false]
];
const template="await test('NATIVE_HELD_STOP_TEST',async()=>{\n        const state={status:'RUNNING',phase:'SUBMITTING',runEpoch:'held-run',tabId:33,\n            targetUrl:'https://chatgpt.com/c/a',\n            queue:['possible previous send','unsent successor'],\n            sourceSequence:['possible previous send','unsent successor'],\n            repeatSequence:['possible previous send','unsent successor'],\n            currentMessage:'possible previous send',\n            submissionClickLatchedAt:Date.now()-20000,sendAttempt:1,\n            userCountBefore:0,userTurnKeysBefore:[],\n            recoveryReason:'old pending'};\n        const original=structuredClone(state);\n        let sessionStop=null,writes=0,clicks=0;\n        const durableControl={isRunning:true,automationUserStop:false,\n            automationRunEpoch:state.runEpoch,\n            skipeonStopPriorityIntentV1:null,\n            automationState:structuredClone(state)};\n        SCENARIO_MUTATION\n        const ctx=makeContext({isRunning:true,\n            chrome:{storage:{\n                local:{get:async()=>structuredClone(durableControl)},\n                session:{get:async()=>({skipeonStopRecoveryFenceV1:sessionStop})}\n            }},\n            persistState:async candidate=>{\n                writes++;durableControl.automationState=structuredClone(candidate);return true;\n            },\n            clickOrConfirmSubmission:async()=>{\n                clicks++;throw Error('FORBIDDEN_SECOND_SEND');\n            }\n        });\n        evaluate(ctx,between('async function reconcileOrSubmit(',\n            'async function observeResponse('));\n        const result=await ctx.retainExpiredIntentForReview(state);\n        assert.equal(result,EXPECTED_RETURN);\n        assert.equal(writes,EXPECTED_WRITES);\n        assert.equal(clicks,0);\n        assert.deepEqual([...state.queue],original.queue);\n        assert.equal(state.currentMessage,original.currentMessage);\n        assert.equal(state.submissionClickLatchedAt,original.submissionClickLatchedAt);\n        if(EXPECTED_RETURN) {\n            assert.equal(state.acknowledgementReviewHold,true);\n            assert.equal(state.requiresReview,true);\n        } else {\n            assert.deepEqual(state,original);\n        }\n    });\n";
(async()=>{
    let passed=0;
    for(const [lane,relative,fixtureSHA] of lanes) {
        const canonical=fs.readFileSync(path.join(root,relative));
        assert.equal(hash(canonical),fixtureSHA,lane+' original fixture SHA');
        const text=canonical.toString('utf8');
        const matches=[...text.matchAll(/await test\('((?:\\'|[^'])+)'/g)];
        assert.equal(matches.length,324,lane+' mandatory original case count');
        assert.equal(matches[80][1],
            'Accepted pending-Send metadata becomes visible only after committed storage');
        for(const [name,mutation,positive] of cases) {
            const body=template.replace('NATIVE_HELD_STOP_TEST','SOURCE_EXACT_HELD_'+lane+'_'+name)
                .replace('SCENARIO_MUTATION',mutation)
                .replaceAll('EXPECTED_RETURN',positive?'true':'false')
                .replaceAll('EXPECTED_WRITES',positive?'1':'0');
            const replacement=text.slice(0,matches[80].index)+body+
                text.slice(matches[81].index);
            // Mandatory original test assertions on disk are never changed:
            // all new cases run in disposable, SHA-pinned source-exact VMs.
            const sandbox=fs.mkdtempSync(path.join(os.tmpdir(),'skipeon-held-stop-'));
            try {
                fs.mkdirSync(path.join(sandbox,'tests'));
                fs.writeFileSync(path.join(sandbox,'background.js'),sourceBytes);
                fs.writeFileSync(path.join(sandbox,'tests','queue_regression_tests.js'),replacement);
                const result=spawnSync(process.execPath,['tests/queue_regression_tests.js'],{
                    cwd:sandbox,env:{...process.env,SKI_QUEUE_CASE_ORDINAL:'81'},
                    encoding:'utf8',timeout:30000,maxBuffer:3*1024*1024
                });
                assert.equal(result.error,undefined,name+' process error');
                assert.equal(result.status,0,name+' '+(result.stderr||'').slice(0,900));
                assert.match(result.stdout||'',/REGRESSION RESULTS: 1\/1 passed/,
                    'Exact-source case did not pass: '+lane+' '+name);
                assert.equal((result.stderr||'').trim(),'','No hidden assertion failures');
                passed++;console.log('PASS '+lane+' '+name);
            } finally {
                fs.rmSync(sandbox,{recursive:true,force:true,maxRetries:5,retryDelay:150});
            }
        }
    }
    assert.equal(passed,64);
    console.log(JSON.stringify({
        schema:'skipeon-g16-held-possible-send-stop-owner-source-exact-hosted-64-v1',
        passed,total:64,positiveOwnerCases:8,failClosedNegativeCases:56,
        sourceSHA256:applicationSHA,exactFixtureManifests:true,eightG16Lanes:8,physicalSends:0,
        productionWrites:0,originalG16AssertionsModified:false,
        releaseAuthority:false
    }));
})().catch(error=>{console.error(error);process.exitCode=1});
