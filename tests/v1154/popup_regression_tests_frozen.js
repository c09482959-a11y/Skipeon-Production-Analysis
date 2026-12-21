'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.join(__dirname,'..');
const source=fs.readFileSync(path.join(root,'popup.js'),'utf8');
const html=fs.readFileSync(path.join(root,'popup.html'),'utf8');
const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);

async function boot(initial,opts={}){
    const callbacks={};
    class Element {
        constructor(id){
            this.id=id;this.style={};this.disabled=false;
            this.value='';this.textContent='';this.innerHTML='';
            this.children=[];this.listeners={};
            this.selectionStart=0;this.selectionEnd=0;
        }
        addEventListener(type,fn){this.listeners[type]=fn;}
        replaceChildren(...children){this.children=children;}
        appendChild(child){this.children.push(child);}
        focus(){}
        setSelectionRange(start,end){this.selectionStart=start;this.selectionEnd=end;}
        getAttribute(){return null;}
        setAttribute(){}
        async click(){if(this.listeners.click)return this.listeners.click.call(this);}
    }
    const elements=Object.fromEntries(ids.map(id=>[id,new Element(id)]));
    const storage={...initial};
    const sent=[];
    const createdTabs=[];
    const confirmations=[...(opts.confirmations||[])];
    const document={
        addEventListener:(type,fn)=>{callbacks[type]=fn;},
        getElementById:id=>elements[id],
        createElement:tag=>new Element(tag)
    };
    const chrome={
        storage:{onChanged:{addListener:fn=>{callbacks.storage=fn;}},local:{
            get:async (keys,callback)=>{
                let result;
                if(typeof keys==='string')result={[keys]:storage[keys]};
                else if(Array.isArray(keys)){
                    result=Object.fromEntries(keys.map(k=>[k,storage[k]]));
                }else result={...storage};
                if(callback)queueMicrotask(()=>callback(result));
                return result;
            },
            set:async data=>Object.assign(storage,data),
            remove:async key=>{delete storage[key];}
        }},
        tabs:{
            query:async query=>query && query.url
                ? (opts.availableTabs || [])
                : [opts.tab || {id:4,url:'https://chatgpt.com/c/saved'}],
            create:async properties=>{
                const tab={id:88,url:properties.url};
                createdTabs.push(tab);
                return tab;
            }
        },
        runtime:{
            onMessage:{addListener:fn=>{callbacks.message=fn;}},
            sendMessage:async req=>{
                sent.push(req);
                if(opts.sendResponse) return opts.sendResponse(req);
                return {ok:true,started:true};
            }
        }
    };
    const ctx=vm.createContext({
        document,chrome,window:{open:()=>{}},
        setTimeout:()=>{},
        confirm:()=>confirmations.shift()===true,
        prompt:()=>null,console,URL,
        queueMicrotask
    });
    vm.runInContext(source,ctx);
    callbacks.DOMContentLoaded();
    await new Promise(resolve=>setImmediate(resolve));
    return {elements,storage,sent,callbacks,confirmations,createdTabs};
}

const results=[];
async function test(name,fn){
    try{await fn();results.push(true);console.log('PASS '+name);}
    catch(e){results.push(false);console.error('FAIL '+name,e);}
}

(async()=>{
    await test('Persisted ATTENTION_REQUIRED loads unsent queue and preserves warning',async()=>{
        const p=await boot({
            isRunning:false,
            automationState:{
                status:'ATTENTION_REQUIRED',requiresReview:true,
                recoveryReason:'Send uncertain',
                queue:['<img src=x onerror=alert(1)>','second command']
            },
            sequences:{original:['original first','original second']}
        },{confirmations:[false]});
        assert.equal(p.elements['messages-list'].children.length,2);
        assert.match(p.elements['messages-list'].children[0].textContent,/^1: <img/);
        assert.equal(p.elements['new-message'].disabled,true);
        assert.match(p.elements['status-indicator'].textContent,/Automatically recovering/);
        assert.equal(p.elements['send-messages'].style.display,'none');
        assert.ok(p.sent.some(r=>r.action==='statusProbe'));
        assert.equal(p.sent.filter(r=>r.action==='startSequence').length,0);
    });

    await test('Start after an uncertain stopped run needs no approval modal',async()=>{
        const p=await boot({
            isRunning:false,automationState:{status:'STOPPED',requiresReview:true,
                queue:['possibly submitted'],tabId:8,
                targetUrl:'https://chatgpt.com/c/previous'}
        },{tab:{id:9,url:'https://chatgpt.com/c/new'},confirmations:[false,false]});
        await p.elements['send-messages'].click();
        const start=p.sent.find(r=>r.action==='startSequence');
        assert.ok(start);
        assert.equal(start.tabId,9);
        assert.equal(start.reviewAcknowledged,false);
        assert.equal(start.allowTargetChange,true);
        assert.equal(start.messages[0],'possibly submitted');
        assert.equal(p.confirmations.length,2);
    });

    await test('Changed ChatGPT tab automatically starts with archived prior target',async()=>{
        const p=await boot({isRunning:false,
            automationState:{status:'STOPPED',queue:['remaining'],tabId:5,
                targetUrl:'https://chatgpt.com/c/a'}},
            {tab:{id:9,url:'https://chatgpt.com/c/b'},confirmations:[false]});
        await p.elements['send-messages'].click();
        const sent=p.sent.find(r=>r.action==='startSequence');
        assert.ok(sent);
        assert.equal(sent.allowTargetChange,true);
        assert.equal(p.confirmations.length,1);
    });

    await test('Popup refuses Settings and shared-link pages without inventing an owned tab',async()=>{
        const p=await boot({messages:['queued prompt'],isRunning:false},{
            tab:{id:4,url:'https://chatgpt.com/settings'},
            availableTabs:[
                {id:20,url:'https://chatgpt.com/share/abcdef'},
                {id:21,url:'https://chatgpt.com/library'}
            ]
        });
        await p.elements['send-messages'].click();
        assert.equal(p.createdTabs.length,0);
        assert.equal(p.sent.filter(s=>s.action==='startSequence').length,0);
        assert.match(p.elements['status-indicator'].textContent,/Select the original ChatGPT tab/);
    });

    await test('Popup adopts only the previously recorded exact ChatGPT tab',async()=>{
        const p=await boot({messages:['queued prompt'],isRunning:false,
            automationState:{status:'STOPPED',phase:'READY',tabId:21,
                targetUrl:'https://chatgpt.com/c/real-conversation',queue:[]}}, {
            tab:{id:4,url:'https://chatgpt.com/settings'},
            availableTabs:[
                {id:20,url:'https://chatgpt.com/share/abcdef'},
                {id:21,url:'https://chatgpt.com/c/real-conversation'}
            ]
        });
        await p.elements['send-messages'].click();
        assert.equal(p.createdTabs.length,0);
        const start=p.sent.find(s=>s.action==='startSequence');
        assert.ok(start);
        assert.equal(start.tabId,21);
    });

    await test('Popup tracks durable manual Stop and never keeps stale running banner',async()=>{
        const state={status:'RUNNING',phase:'READY',queue:['pending'],
            sourceSequence:['pending'],repeatContinuously:true,
            cyclesCompleted:0};
        const p=await boot({isRunning:true,automationUserStop:false,
            automationState:state,messages:['pending']});
        assert.match(p.elements['status-indicator'].textContent,
            /Continuous loop running/);
        const stopped={...state,status:'STOPPED',phase:'STOPPED'};
        p.storage.automationState=stopped;
        p.storage.automationUserStop=true;
        p.storage.isRunning=false;
        assert.equal(typeof p.callbacks.storage,'function');
        p.callbacks.storage({
            automationState:{oldValue:state,newValue:stopped},
            automationUserStop:{oldValue:false,newValue:true},
            isRunning:{oldValue:true,newValue:false}
        },'local');
        await new Promise(resolve=>setImmediate(resolve));
        assert.match(p.elements['status-indicator'].textContent,
            /Stopped with 1 pending prompts/);
        assert.doesNotMatch(p.elements['status-indicator'].textContent,
            /Continuous loop running/);
        assert.equal(p.elements['send-messages'].style.display,'block');
        assert.equal(p.elements['stop-automation'].style.display,'none');
        assert.equal(p.elements['messages-list'].children[0].textContent,'1: pending');
        assert.equal(p.sent.filter(x=>x.action==='startSequence').length,0);
    });

    await test('Popup storage listener ignores irrelevant changes and foreign storage areas',async()=>{
        const p=await boot({messages:['pending'],automationState:{
            status:'STOPPED',phase:'STOPPED',queue:['pending']
        },automationUserStop:true,isRunning:false});
        const before=p.elements['status-indicator'].textContent;
        assert.equal(typeof p.callbacks.storage,'function');
        p.callbacks.storage({showReviewBanner:{newValue:false}},'local');
        p.callbacks.storage({automationState:{newValue:{status:'RUNNING'}}},'sync');
        await new Promise(resolve=>setImmediate(resolve));
        assert.equal(p.elements['status-indicator'].textContent,before);
        assert.equal(p.sent.filter(x=>x.action==='startSequence').length,0);
    });

    await test('Explicit Stop latch defeats a stale RUNNING state on popup live update',async()=>{
        const old={status:'RUNNING',queue:['pending'],
            repeatContinuously:true,cyclesCompleted:0};
        const p=await boot({automationState:old,
            automationUserStop:false,isRunning:true,
            messages:['pending']});
        p.storage.automationUserStop=true;
        p.callbacks.storage({
            automationUserStop:{oldValue:false,newValue:true}
        },'local');
        await new Promise(resolve=>setImmediate(resolve));
        assert.match(p.elements['status-indicator'].textContent,
            /Stop is latched/);
        assert.doesNotMatch(p.elements['status-indicator'].textContent,
            /Continuous loop running/);
        assert.equal(p.elements['send-messages'].style.display,'block');
        assert.equal(p.sent.filter(x=>x.action==='startSequence').length,0);
        assert.deepEqual(Array.from(p.storage.messages),['pending']);
    });

    await test('Running queue is authoritative and editing controls stay disabled',async()=>{
        const p=await boot({
            isRunning:true,
            automationState:{status:'RUNNING',queue:['remaining']},
            messages:['stale duplicate'],
            sequences:{saved:['original']}
        });
        assert.equal(p.elements['messages-list'].children[0].textContent,'1: remaining');
        assert.equal(p.elements['new-message'].disabled,true);
        assert.equal(p.elements['save-sequence'].disabled,true);
        assert.equal(p.elements['stop-automation'].style.display,'block');
    });

    await test('Rejected start shows failure without claiming RUNNING',async()=>{
        const p=await boot({messages:['hello'],isRunning:false},{
            sendResponse:req=>req.action==='startSequence'
                ? {ok:false,error:'state conflict'} : {ok:true}
        });
        await p.elements['send-messages'].click();
        assert.equal(p.elements['send-messages'].style.display,'block');
        assert.equal(p.elements['stop-automation'].style.display,'none');
        assert.match(p.elements['status-indicator'].textContent,/POPUP_START_FAILURE/);
        assert.doesNotMatch(p.elements['status-indicator'].textContent,/Continuous loop running/);
    });

    await test('Legacy review event wakes automatic recovery without stopping queue',async()=>{
        const p=await boot({isRunning:true,automationState:{
            status:'RUNNING',queue:['pending']
        }});
        p.storage.automationState={
            status:'ATTENTION_REQUIRED',requiresReview:true,
            queue:['pending'],recoveryReason:'click ambiguous'
        };
        p.callbacks.message({action:'automationReviewRequired',reason:'click ambiguous'});
        await new Promise(resolve=>setImmediate(resolve));
        assert.match(p.elements['status-indicator'].textContent,/Automatically recovering/);
        assert.equal(p.elements['send-messages'].style.display,'none');
        assert.ok(p.sent.some(x=>x.action==='statusProbe'));
        assert.equal(p.elements['messages-list'].children[0].textContent,'1: pending');
    });


    await test('Explicit Clear delegates to canonical owner without a second approval dialog',async()=>{
        const p=await boot({isRunning:false,
            automationState:{status:'STOPPED',queue:['still owed']}},
            {confirmations:[false]});
        await p.elements['clear-messages'].click();
        assert.equal(p.sent.filter(r=>r.action==='discardStoppedQueue').length,1);
        assert.equal(p.confirmations.length,1);
    });

    await test('Confirmed Clear delegates canonical queue discard instead of changing only mirror',async()=>{
        const p=await boot({
            isRunning:false,automationState:{
                status:'ATTENTION_REQUIRED',requiresReview:true,
                queue:['uncertain command']
            }
        },{
            confirmations:[true],
            sendResponse:req=>req.action==='discardStoppedQueue'
                ? {ok:true,discarded:true}
                : {ok:true,started:true}
        });
        await p.elements['clear-messages'].click();
        assert.ok(p.sent.some(r=>r.action==='discardStoppedQueue'));
        assert.equal(p.elements['messages-list'].children.length,0);
    });


    await test('Durable Stop clears controller, preserves saved sequence and permits modal-free Start',async()=>{
        let persisted;
        const p=await boot({isRunning:true,messages:['maybe sent'],
            sequences:{saved:['maybe sent']},selectedSequence:'saved',
            automationState:{status:'RUNNING',queue:['maybe sent']}},{
            sendResponse:req=>{
                if(req.action==='stopSequence'){
                    persisted.automationUserStop=true;
                    persisted.automationState={status:'STOPPED',phase:'READY',
                        stopResetVersion:3,queue:[]};
                    return {ok:true,stopLatched:true,controllerReset:true};
                }
                return {ok:true,started:true};
            },confirmations:[false]
        });
        persisted=p.storage;
        await p.elements['stop-automation'].click();
        assert.equal(p.storage.automationState.queue.length,0);
        assert.deepEqual(p.storage.sequences.saved,['maybe sent']);
        assert.doesNotMatch(p.elements['status-indicator'].textContent,/POPUP_STOP_FAILURE/);
        await p.elements['send-messages'].click();
        assert.equal(p.sent.filter(x=>x.action==='startSequence').length,1);
        assert.equal(p.confirmations.length,1);
    });

    await test('Unresolved completion reports partial result, not successful finish',async()=>{
        const p=await boot({isRunning:true,automationState:{
            status:'RUNNING',queue:['pending']
        }});
        p.callbacks.message({action:'automationFinished',unresolvedCount:0,cycleUnresolvedCount:2});
        assert.match(p.elements['status-indicator'].textContent,/2 unverified occurrence/);
        assert.equal(p.elements['status-indicator'].style.background,'#fff8e1');
        assert.equal(p.elements['stop-automation'].style.display,'none');
    });

    await test('Reload with unresolved completion does not repopulate original saved prompts',async()=>{
        const p=await boot({
            isRunning:false,
            automationState:{status:'COMPLETED',queue:[],
                currentCycleUnresolved:1,unresolvedSubmissions:[]}, 
            sequences:{original:['should not be requeued']}
        });
        assert.equal(p.elements['messages-list'].children.length,0);
        assert.match(p.elements['status-indicator'].textContent,/1 unverified occurrence/);
    });


    await test('Duplicate Start response reports existing run without error',async()=>{
        const p=await boot({messages:['old done','last prompt'],isRunning:false},{
            tab:{id:4,url:'https://chatgpt.com/c/saved'},
            sendResponse:async req=>{
                if(req.action==='startSequence'){
                    p.storage.automationState={status:'RUNNING',
                        queue:['last prompt'],runEpoch:'same-run'};
                    p.storage.isRunning=true;
                    return {ok:true,started:true,resumed:true,remaining:1};
                }
                return {ok:true};
            }
        });
        await p.elements['send-messages'].click();
        assert.match(p.elements['status-indicator'].textContent,
            /Existing automation is already running/);
        assert.equal(p.elements['messages-list'].children.length,1);
        assert.equal(p.elements['messages-list'].children[0].textContent,'1: last prompt');
        assert.equal(p.elements['stop-automation'].style.display,'block');
    });

    await test('Replaced Start reports automatic handoff with canonical new queue',async()=>{
        const p=await boot({messages:['new one','new two'],isRunning:false},{
            sendResponse:async req=>{
                if(req.action==='startSequence'){
                    p.storage.automationState={status:'RUNNING',
                        queue:['new two'],runEpoch:'new-run'};
                    p.storage.isRunning=true;
                    return {ok:true,started:true,replaced:true};
                }
                return {ok:true};
            }
        });
        await p.elements['send-messages'].click();
        assert.match(p.elements['status-indicator'].textContent,
            /Previous automation safely superseded/);
        assert.equal(p.elements['messages-list'].children.length,1);
        assert.equal(p.elements['messages-list'].children[0].textContent,'1: new two');
        assert.equal(p.elements['stop-automation'].style.display,'block');
    });


    await test('Late worker shutdown transparently reports takeover, not a Start failure',async()=>{
        const p=await boot({messages:['fresh work'],isRunning:false},{
            sendResponse:async req=>{
                if(req.action==='startSequence'){
                    p.storage.automationState={
                        status:'RUNNING',queue:['fresh work'],runEpoch:'fresh'};
                    p.storage.isRunning=true;
                    return {ok:true,started:true,recovered:true};
                }
                return {ok:true};
            }
        });
        await p.elements['send-messages'].click();
        assert.match(p.elements['status-indicator'].textContent,
            /Previous worker is draining/);
        assert.equal(p.elements['stop-automation'].style.display,'block');
        assert.equal(p.elements['messages-list'].children.length,1);
        assert.doesNotMatch(p.elements['status-indicator'].textContent,/Unable to start/);
    });


    await test('Non-ChatGPT active tab cannot borrow an unrelated ChatGPT tab',async()=>{
        const p=await boot({messages:['send']},{
            tab:{id:5,url:'https://example.com/'},
            availableTabs:[{id:42,url:'https://chatgpt.com/c/saved'}]
        });
        await p.elements['send-messages'].click();
        assert.equal(p.sent.filter(x=>x.action==='startSequence').length,0);
        assert.equal(p.createdTabs.length,0);
        assert.match(p.elements['status-indicator'].textContent,/Select the original ChatGPT tab/);
    });

    await test('No ChatGPT tabs cannot authorize an arbitrary replacement at Start',async()=>{
        const p=await boot({messages:['send']},{
            tab:{id:5,url:'https://example.com/'},
            availableTabs:[]
        });
        await p.elements['send-messages'].click();
        assert.equal(p.sent.filter(x=>x.action==='startSequence').length,0);
        assert.equal(p.createdTabs.length,0);
        assert.match(p.elements['status-indicator'].textContent,/Select the original ChatGPT tab/);
    });

    await test('Variables never trigger a blocking popup and remain controller-owned',async()=>{
        const p=await boot({messages:['Hello {{name}}']},{confirmations:[false]});
        await p.elements['send-messages'].click();
        const start=p.sent.find(x=>x.action==='startSequence');
        assert.ok(start);
        assert.equal(start.messages[0],'Hello {{name}}');
        assert.equal(p.confirmations.length,1);
    });

    await test('Save Sequence automatically generates a non-modal descriptive name',async()=>{
        const p=await boot({messages:['keep this']},{confirmations:[false]});
        await p.elements['save-sequence'].click();
        const names=Object.keys(p.storage.sequences||{});
        assert.equal(names.length,1);
        assert.match(names[0],/^Sequence /);
        assert.deepEqual(Array.from(p.storage.sequences[names[0]]),['keep this']);
        assert.equal(p.confirmations.length,1);
    });


    await test('A clean new queue with historical unresolved items reports both accurately',async()=>{
        const p=await boot({isRunning:true,
            automationState:{status:'RUNNING',queue:['current']},
            messages:['current']});
        p.callbacks.message({action:'automationFinished',
            unresolvedCount:0,historicalUnresolvedCount:3,successCount:1});
        assert.match(p.elements['status-indicator'].textContent,
            /Current queue processed without complete success proof/);
        assert.match(p.elements['status-indicator'].textContent,
            /3 unresolved prompts from previous runs/);
        assert.equal(p.elements['status-indicator'].style.background,'#fff8e1');
    });

    await test('A restarted popup shows inherited unresolved debt after clean completion',async()=>{
        const p=await boot({isRunning:false,automationUserStop:false,
            automationState:{status:'COMPLETED',queue:[],
                runUnresolvedStartCount:2,
                unresolvedSubmissions:[{message:'old1'},{message:'old2'}]},
            sequences:{original:['not to replay automatically']}});
        assert.equal(p.elements['messages-list'].children.length,0);
        assert.match(p.elements['status-indicator'].textContent,
            /2 earlier unresolved prompts remain preserved/);
    });


    await test('Legacy rating banner cannot interrupt automatic queue recovery',async()=>{
        const p=await boot({
            showReviewBanner:true,
            isRunning:true,automationUserStop:false,
            automationState:{status:'RUNNING',queue:['work remains']},
            messages:['work remains']
        });
        assert.equal(p.elements['review-prompt'].style.display,'none');
        assert.equal(p.elements['stop-automation'].style.display,'block');
    });

    await test('Successful completion hides unsolicited review banner',async()=>{
        const p=await boot({
            isRunning:true,showReviewBanner:true,
            automationState:{status:'RUNNING',queue:['done']}
        });
        p.callbacks.message({action:'automationFinished',
            unresolvedCount:0,historicalUnresolvedCount:0,successCount:1});
        assert.equal(p.elements['review-prompt'].style.display,'none');
        assert.match(p.elements['status-indicator'].textContent,
            /Automation finished/);
    });

    await test('RUNNING popup shows the entire immutable saved sequence even when pending queue shrinks',async()=>{
        const originals=['command one','command two','command three'];
        const p=await boot({
            isRunning:true,
            selectedSequence:'saved',
            sequences:{saved:[...originals]},
            automationState:{
                status:'RUNNING',
                queue:['command three'],
                sourceSequence:[...originals],
                repeatSequence:[...originals],
                cyclesCompleted:0,repeatContinuously:true
            }
        });
        assert.deepEqual(p.elements['messages-list'].children.map(x=>x.textContent),
            originals.map((x,i)=>(i+1)+': '+x));
        assert.match(p.elements['status-indicator'].textContent,/1 queued prompts remaining/);
        assert.deepEqual(Array.from(p.storage.sequences.saved),originals);
        assert.equal(p.elements['stop-automation'].style.display,'block');
    });

    await test('Stop retains the full sequence and Start submits its complete command list',async()=>{
        const originals=['first','second','third'];
        let p;
        p=await boot({
            isRunning:true,selectedSequence:'saved',
            sequences:{saved:[...originals]},
            automationState:{
                status:'RUNNING',phase:'WAITING',
                queue:['third'],currentMessage:'third',
                sourceSequence:[...originals],
                repeatSequence:[...originals],
                submittedUserTurnCommitted:true
            }
        },{
            sendResponse:async req=>{
                if(req.action==='stopSequence'){
                    p.storage.automationState={
                        status:'STOPPED',phase:'STOPPED',
                        queue:['third'],currentMessage:'third',
                        sourceSequence:[...originals],
                        repeatSequence:[...originals],
                        requiresReview:true,
                        recoveryReason:'Stopped with possible Send'
                    };
                    p.storage.automationUserStop=true;
                    p.storage.isRunning=false;
                    p.storage.messages=[...originals];
                    return {ok:true,stopLatched:true};
                }
                return {ok:true,started:true};
            }
        });
        await p.elements['stop-automation'].click();
        assert.deepEqual(p.elements['messages-list'].children.map(x=>x.textContent),
            originals.map((x,i)=>(i+1)+': '+x));
        assert.deepEqual(Array.from(p.storage.sequences.saved),originals);
        await p.elements['send-messages'].click();
        const start=p.sent.find(x=>x.action==='startSequence');
        assert.ok(start);
        assert.deepEqual(Array.from(start.messages),originals);
        assert.equal(start.reviewAcknowledged,false);
    });

    await test('Reopened stopped popup restores source sequence even with an empty pending queue',async()=>{
        const originals=['alpha','beta','gamma'];
        const p=await boot({
            automationUserStop:true,isRunning:false,
            automationState:{
                status:'STOPPED',phase:'STOPPED',
                queue:[],sourceSequence:[...originals],
                repeatSequence:[...originals]
            },
            messages:[]
        });
        assert.equal(p.elements['messages-list'].children.length,3);
        assert.deepEqual(p.elements['messages-list'].children.map(x=>x.textContent),
            originals.map((x,i)=>(i+1)+': '+x));
        await p.elements['send-messages'].click();
        const start=p.sent.find(x=>x.action==='startSequence');
        assert.ok(start);
        assert.deepEqual(Array.from(start.messages),originals);
    });

    await test('In-flight submitted command is reported separately from unsent queue work',async()=>{
        const state={status:'RUNNING',phase:'WAITING',
            queue:['current'],repeatContinuously:true,cyclesCompleted:0,
            sourceSequence:['current'],submittedUserTurnCommitted:true};
        const p=await boot({isRunning:true,automationState:state,
            sequences:{saved:['current']},selectedSequence:'saved'});
        const banner=p.elements['status-indicator'].textContent;
        assert.match(banner,/0 completed cycle\(s\)/);
        assert.match(banner,/1 queued prompts remaining/);
        assert.match(banner,/One command submitted and awaiting ChatGPT response/);
        assert.match(banner,/0 remaining after active prompt/);
        assert.equal(p.sent.filter(x=>x.action==='startSequence').length,0);
        await p.callbacks.storage({automationState:{newValue:state}},'local');
        await new Promise(resolve=>setImmediate(resolve));
        assert.match(p.elements['status-indicator'].textContent,
            /One command submitted and awaiting ChatGPT response/);
    });
    await test('Unconfirmed Send is not falsely reported as submitted',async()=>{
        const p=await boot({isRunning:true,automationState:{
            status:'RUNNING',phase:'SUBMITTING',queue:['current'],
            repeatContinuously:true,cyclesCompleted:0,
            sourceSequence:['current'],submittedUserTurnCommitted:false}});
        assert.match(p.elements['status-indicator'].textContent,
            /Preparing text in editor; no Send attempted/);
        assert.doesNotMatch(p.elements['status-indicator'].textContent,
            /One command submitted and awaiting/);
        assert.match(p.elements['status-indicator'].textContent,
            /1 remaining after active prompt/);
    });

    await test('Selected template cannot overwrite a distinct editable draft on popup reopen',async()=>{
        const p=await boot({isRunning:false,
            messages:['unsaved edit','second draft'],
            sequences:{template:['original saved prompt']},selectedSequence:'template'});
        assert.deepEqual(p.storage.messages,['unsaved edit','second draft']);
        assert.equal(p.elements['messages-list'].children[0].textContent,'1: unsaved edit');
        assert.deepEqual(p.storage.sequences.template,['original saved prompt']);
        assert.equal(p.storage.selectedSequence,'template');
    });
    await test('Cleared editable draft remains empty despite selected saved template',async()=>{
        const p=await boot({isRunning:false,messages:[],
            sequences:{template:['original saved prompt']},selectedSequence:'template'});
        assert.deepEqual(p.storage.messages,[]);
        assert.equal(p.elements['messages-list'].children.length,0);
        assert.deepEqual(p.storage.sequences.template,['original saved prompt']);
    });
    await test('Missing editable cache can initialize from explicitly selected saved sequence',async()=>{
        const p=await boot({isRunning:false,
            sequences:{template:['original saved prompt']},selectedSequence:'template'});
        assert.deepEqual(Array.from(p.storage.messages),['original saved prompt']);
        assert.equal(p.elements['messages-list'].children[0].textContent,'1: original saved prompt');
    });

    await test('Post-run COMPLETED_WITH_UNRESOLVED restores explicitly cached original prompt across popup reopen',async()=>{
        const original='P'.repeat(1758);
        const state={status:'COMPLETED_WITH_UNRESOLVED',queue:[],
            currentCycleUnresolved:1,
            unresolvedSubmissions:[{kind:'DEFERRED_UNCONFIRMED_SEND',replayAllowed:false}]};
        const first=await boot({messages:[original],isRunning:false,automationUserStop:false,
            automationState:state,sequences:{old:['UNCERTAIN_NOT_REPLAYABLE']},selectedSequence:'old'});
        assert.equal(first.elements['messages-list'].children.length,1);
        assert.match(first.elements['messages-list'].children[0].textContent,/1758 characters/);
        assert.equal(first.storage.messages[0],original);
        assert.match(first.elements['status-indicator'].textContent,/1 unverified occurrence/);
        assert.equal(first.sent.filter(x=>x.action==='startSequence').length,0);
        first.callbacks.message({action:'automationFinished',unresolvedCount:1,
            historicalUnresolvedCount:0,verifiedComplete:false});
        assert.equal(first.elements['messages-list'].children.length,1);
        assert.equal(first.storage.messages[0],original);
        const reopened=await boot({...first.storage});
        assert.equal(reopened.elements['messages-list'].children.length,1);
        assert.equal(reopened.storage.messages[0],original);
        assert.equal(reopened.sent.filter(x=>x.action==='startSequence').length,0);
    });
    await test('Previously COMPLETED with historical unresolved debt retains explicit new editable cache',async()=>{
        const draft='restored user source marker not a replay';
        const state={status:'COMPLETED',queue:[],unresolvedSubmissions:[
            {kind:'old_unverified',message:'historic',replayAllowed:false}]};
        const p=await boot({messages:[draft],automationState:state,isRunning:false,
            sequences:{old:['do not infer new queue from saved old']},selectedSequence:'old'});
        assert.equal(p.elements['messages-list'].children.length,1);
        assert.equal(p.elements['messages-list'].children[0].textContent,'1: '+draft);
        assert.equal(p.storage.messages[0],draft);
        assert.match(p.elements['status-indicator'].textContent,/earlier unresolved/);
        assert.equal(p.sent.filter(x=>x.action==='startSequence').length,0);
    });
    await test('Completed unverified run with explicitly cleared editable cache stays empty',async()=>{
        const p=await boot({messages:[],isRunning:false,automationUserStop:false,
            automationState:{status:'COMPLETED_WITH_UNRESOLVED',queue:[],
                currentCycleUnresolved:1,unresolvedSubmissions:[]},
            sequences:{old:['old uncertain item']},selectedSequence:'old'});
        assert.equal(p.elements['messages-list'].children.length,0);
        assert.deepEqual(p.storage.messages,[]);
        assert.equal(p.sent.filter(x=>x.action==='startSequence').length,0);
    });
    await test('Automation-finished UI notice does not erase saved source or authorize another Send',async()=>{
        const q='A'.repeat(1100);
        const p=await boot({messages:[q],isRunning:true,automationUserStop:false,
            automationState:{status:'RUNNING',queue:['some pending'],sourceSequence:[q]}});
        assert.equal(p.elements['messages-list'].children.length,1);
        p.callbacks.message({action:'automationFinished',unresolvedCount:1,verifiedComplete:false});
        assert.equal(p.elements['messages-list'].children.length,1);
        assert.deepEqual(Array.from(p.storage.messages),[q]);
        assert.equal(p.elements['stop-automation'].style.display,'none');
        assert.equal(p.sent.filter(x=>x.action==='startSequence').length,0);
    });

    const count=results.filter(Boolean).length;
    console.log('POPUP RESULTS: '+count+'/'+results.length+' passed');
    if(count!==results.length)process.exitCode=1;
})();
