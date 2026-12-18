    await test('QA1471 startup failure after emergency Stop may not schedule fallback execution',async()=>{
        const store={automationState:null,isRunning:false,
            automationUserStop:true,automationRunEpoch:null,
            automationSupersededRuns:[]};
        let fallback=0,launches=0;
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
                await ctx.chrome.storage.session.set({
                    skipeonStopRecoveryFenceV1:{nonce:'new-stop-after-commit'}});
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
                        if(Array.isArray(keys))return Object.fromEntries(keys
                            .filter(key=>Object.hasOwn(store,key))
                            .map(key=>[key,structuredClone(store[key])]));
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
        assert.equal(launches,0,'revoked Stop must prevent Send execution');
        assert.equal(fallback,0,'revoked Stop must prevent ensureExecution fallback');
    });

    await test('QA1471 startup failure after new in-memory Stop must not schedule fallback execution',async()=>{
        const store={automationState:null,isRunning:false,
            automationUserStop:true,automationRunEpoch:null,
            automationSupersededRuns:[]};
        let fallback=0,launches=0;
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
                ctx.stopRequestRevision+=1;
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
                        if(Array.isArray(keys))return Object.fromEntries(keys
                            .filter(key=>Object.hasOwn(store,key))
                            .map(key=>[key,structuredClone(store[key])]));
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
        assert.equal(launches,0,'concurrent Stop must prevent Send execution');
        assert.equal(fallback,0,'concurrent Stop must prevent ensureExecution fallback');
    });

    await test('QA1471 valid committed Start remains recoverable after heartbeat fails',async()=>{
        const store={automationState:null,isRunning:false,
            automationUserStop:true,automationRunEpoch:null,
            automationSupersededRuns:[]};
        let fallback=0,launches=0;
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
                // No Stop after the committed Start; durable owner remains unchanged.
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
                        if(Array.isArray(keys))return Object.fromEntries(keys
                            .filter(key=>Object.hasOwn(store,key))
                            .map(key=>[key,structuredClone(store[key])]));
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
        assert.equal(fallback,1,'Still-owned committed run must retain recovery liveness');
    });

    await test('QA1471 startup failure rejects durable Stop bit changed after Start commit',async()=>{
        const store={automationState:null,isRunning:false,
            automationUserStop:true,automationRunEpoch:null,
            automationSupersededRuns:[]};
        let fallback=0,launches=0;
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
                await ctx.chrome.storage.local.set({automationUserStop:true});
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
                        if(Array.isArray(keys))return Object.fromEntries(keys
                            .filter(key=>Object.hasOwn(store,key))
                            .map(key=>[key,structuredClone(store[key])]));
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
        assert.equal(launches,0,'revoked durable owner must prevent Send execution');
        assert.equal(fallback,0,'revoked durable owner must prevent ensureExecution fallback');
    });

    await test('QA1471 startup failure rejects durable run epoch changed after Start commit',async()=>{
        const store={automationState:null,isRunning:false,
            automationUserStop:true,automationRunEpoch:null,
            automationSupersededRuns:[]};
        let fallback=0,launches=0;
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
                await ctx.chrome.storage.local.set({automationRunEpoch:'foreign-run'});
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
                        if(Array.isArray(keys))return Object.fromEntries(keys
                            .filter(key=>Object.hasOwn(store,key))
                            .map(key=>[key,structuredClone(store[key])]));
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
        assert.equal(launches,0,'revoked durable owner must prevent Send execution');
        assert.equal(fallback,0,'revoked durable owner must prevent ensureExecution fallback');
    });

    await test('QA1471 startup failure rejects durable queue identity changed after Start commit',async()=>{
        const store={automationState:null,isRunning:false,
            automationUserStop:true,automationRunEpoch:null,
            automationSupersededRuns:[]};
        let fallback=0,launches=0;
        let ctx;
        ctx=makeContext({
            executionPromise:Promise.resolve(),isRunning:false,
            restoreInFlight:false,startInFlight:false,
            AUTOMATION_STATE_KEY:'automationState',
            AUTOMATION_STOP_KEY:'automationUserStop',
            AUTOMATION_EPOCH_KEY:'automationRunEpoch',
            normalizeChatTargetUrl:v=>v,
            serializedStorageMutation:fn=>fn(),
            lastStateFingerprint:null,lastStateWrittenAt:0,
            redundantMessageCacheRemoved:false,
            startHeartbeat:async()=>{
                await ctx.chrome.storage.local.set({automationState:{...store.automationState,queue:['hijacked']}});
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
                        if(Array.isArray(keys))return Object.fromEntries(keys
                            .filter(key=>Object.hasOwn(store,key))
                            .map(key=>[key,structuredClone(store[key])]));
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
        assert.equal(launches,0,'revoked durable owner must prevent Send execution');
        assert.equal(fallback,0,'revoked durable owner must prevent ensureExecution fallback');
    });

    await test('QA1471 valid committed Start tolerates reordered Chrome storage keys during fallback',async()=>{
        const store={automationState:null,isRunning:false,
            automationUserStop:true,automationRunEpoch:null,
            automationSupersededRuns:[]};
        let fallback=0,launches=0;
        let ctx;
        ctx=makeContext({
            executionPromise:Promise.resolve(),isRunning:false,
            restoreInFlight:false,startInFlight:false,
            AUTOMATION_STATE_KEY:'automationState',
            AUTOMATION_STOP_KEY:'automationUserStop',
            AUTOMATION_EPOCH_KEY:'automationRunEpoch',
            normalizeChatTargetUrl:v=>v,
            serializedStorageMutation:fn=>fn(),
            lastStateFingerprint:null,lastStateWrittenAt:0,
            redundantMessageCacheRemoved:false,
            startHeartbeat:async()=>{
                const reverse=x=>Array.isArray(x)?x.map(reverse):
                    x&&typeof x==='object'?
                      Object.fromEntries(Object.entries(x).reverse()
                        .map(([k,v])=>[k,reverse(v)])):x;
                store.automationState=reverse(store.automationState);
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
                        if(Array.isArray(keys))return Object.fromEntries(keys
                            .filter(key=>Object.hasOwn(store,key))
                            .map(key=>[key,structuredClone(store[key])]));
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
        assert.equal(fallback,1,'Still-owned committed run must retain recovery liveness');
    });

