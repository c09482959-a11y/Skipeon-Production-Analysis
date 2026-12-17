postMessage({ type: 'ready', at: Date.now() });

setInterval(() => {
    postMessage({ type: 'tick', at: Date.now() });
}, 30000);