    await test('QA1472 must reject emergency Stop asserted during fallback storage read',async()=>{
        const store={automationState:null,isRunning:false,
            automationUserStop:true,automationRunEpoch:null,
            automationSupersededRuns:[]};
        let fallback=0,launches=0,injected=0,heartbeatFailed=false;
        let ctx;
        ctx=makeContext({
            executionPromise:Promise.resolve(),isRunning:false,
            restoreInFlight:false,startInFlight:false,
            AUTOMATION_STATE_KEY:'automationState',
            AUTOMATION_STOP_KEY:'automationUserStop',
            AUTOMATION_EPOCH_KEY:'automationRunEpoch',
            normalizeChatTargetUrl:v=>v,
            serializedStorageMutation:fn=>fn(),
            durableStateFingerprint:()=> 'fp',
            lastStateFingerprint:null,lastStateWrittenAt:0,
            redundantMessageCacheRemoved:false,
            startHeartbeat:async()=>{
                heartbeatFailed=true;
                throw Error('POST_COMMIT_HEARTBEAT_ERROR');
            },
            awaitPostRebootQuiescence:async()=>true,
            ensureExecution:()=>{fallback++;},
            runState:()=>{launches++;},
            chrome:{
                tabs:{get:async id=>({id,windowId:4,incognito:false,
                    status:'complete',url:'https://chatgpt.com/c/same'})},
                storage:{local:{
                    get:async keys=>{
                        if(typeof keys==='string')return {[keys]:store[keys]};
                        if(Array.isArray(keys)){
                            const snapshot=Object.fromEntries(keys
                              .filter(key=>Object.hasOwn(store,key))
                              .map(key=>[key,structuredClone(store[key])]));
                            if(heartbeatFailed && !injected &&
                               keys.includes('automationState')){
                               injected++;await ctx.chrome.storage.session.set({skipeonStopRecoveryFenceV1:{nonce:'late-stop'}});
                            }
                            return snapshot;
                        }
                        return structuredClone(store);
                    },
                    set:async values=>Object.assign(store,structuredClone(values))
                }}
            }
        });
        evaluate(ctx,between('async function startSequence(', 'async function stopSequence('));
        vm.runInContext(between('function sameDurableSerializedOwners(',
            '// Normalize developer-visible failures'),ctx);
        await ctx.startSequence({tabId:33,messages:['safe synthetic'],replaceRunning:true});
        await new Promise(resolve=>setImmediate(resolve));
        assert.equal(store.automationState.status,'RUNNING','synthetic Start was committed');
        assert.equal(launches,0,'Recovery deferred to ensureExecution, not direct runState');
        assert.equal(injected,1,'Stop must occur after durable read snapshot');
        assert.equal(fallback,0,'Revoked owner must not run recovery fallback');
    });

    await test('QA1472 must reject fresh Stop priority nonce during fallback storage read',async()=>{
        const store={automationState:null,isRunning:false,
            automationUserStop:true,automationRunEpoch:null,
            automationSupersededRuns:[]};
        let fallback=0,launches=0,injected=0,heartbeatFailed=false;
        let ctx;
        ctx=makeContext({
            executionPromise:Promise.resolve(),isRunning:false,
            restoreInFlight:false,startInFlight:false,
            AUTOMATION_STATE_KEY:'automationState',
            AUTOMATION_STOP_KEY:'automationUserStop',
            AUTOMATION_EPOCH_KEY:'automationRunEpoch',
            normalizeChatTargetUrl:v=>v,
            serializedStorageMutation:fn=>fn(),
            durableStateFingerprint:()=> 'fp',
            lastStateFingerprint:null,lastStateWrittenAt:0,
            redundantMessageCacheRemoved:false,
            startHeartbeat:async()=>{
                heartbeatFailed=true;
                throw Error('POST_COMMIT_HEARTBEAT_ERROR');
            },
            awaitPostRebootQuiescence:async()=>true,
            ensureExecution:()=>{fallback++;},
            runState:()=>{launches++;},
            chrome:{
                tabs:{get:async id=>({id,windowId:4,incognito:false,
                    status:'complete',url:'https://chatgpt.com/c/same'})},
                storage:{local:{
                    get:async keys=>{
                        if(typeof keys==='string')return {[keys]:store[keys]};
                        if(Array.isArray(keys)){
                            const snapshot=Object.fromEntries(keys
                              .filter(key=>Object.hasOwn(store,key))
                              .map(key=>[key,structuredClone(store[key])]));
                            if(heartbeatFailed && !injected &&
                               keys.includes('automationState')){
                               injected++;store.skipeonStopPriorityIntentV1={schema:'skipeon-stop-priority-intent-v1',recordedAt:Date.now(),nonce:'late-priority'};
                            }
                            return snapshot;
                        }
                        return structuredClone(store);
                    },
                    set:async values=>Object.assign(store,structuredClone(values))
                }}
            }
        });
        evaluate(ctx,between('async function startSequence(', 'async function stopSequence('));
        vm.runInContext(between('function sameDurableSerializedOwners(',
            '// Normalize developer-visible failures'),ctx);
        await ctx.startSequence({tabId:33,messages:['safe synthetic'],replaceRunning:true});
        await new Promise(resolve=>setImmediate(resolve));
        assert.equal(store.automationState.status,'RUNNING','synthetic Start was committed');
        assert.equal(launches,0,'Recovery deferred to ensureExecution, not direct runState');
        assert.equal(injected,1,'Stop must occur after durable read snapshot');
        assert.equal(fallback,0,'Revoked owner must not run recovery fallback');
    });

