'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const crypto = require('node:crypto');

const file = process.argv[2];
assert.ok(file && fs.existsSync(file), 'Exact candidate popup source file required');
const source = fs.readFileSync(file, 'utf8');
const exactSourceSHA256 = crypto.createHash('sha256').update(source).digest('hex').toUpperCase();
assert.equal(exactSourceSHA256, 'DF703FCADF8C57ACC4065BADC8A5E5CE3F113971C8121C3E87FB04BAC2EC2501', 'QA1643 source provenance mismatch');
const marker = '    function continuousQueueStatus(';
const start = source.indexOf(marker);
const end = source.indexOf('    /** @param {unknown} value', start);
assert.ok(start >= 0 && end > start, 'Source-bound popup function must be present');
const context = vm.createContext({
    retainedSubmissionReview: () => false, Array, Number, Math
});
vm.runInContext(source.slice(start,end),context);
assert.equal(typeof context.continuousQueueStatus,'function');
const baseline = {
    cyclesCompleted:0,
    queue:['test-owned prompt'],
    phase:'SUBMITTING',
    runEpoch:'test-owned-epoch',
    tabId:7,
    submittedUserTurnCommitted:false,
    preSendStage:{runEpoch:'test-owned-epoch',sourceTabId:7,kind:'COMPOSER_NOT_FOUND'}
};
const positive = context.continuousQueueStatus(baseline,1);
assert.match(positive,/Composer not found; retrying editor discovery/);
const invalidStages=['__proto__','constructor','toString','hasOwnProperty','isPrototypeOf','UNKNOWN_STAGE','BUTTON_DISABLED'];
for(const kind of invalidStages) {
    const state={...baseline,preSendStage:{...baseline.preSendStage,kind}};
    const text=context.continuousQueueStatus(state,1);
    assert.ok(text.includes('Preparing text in editor; no Send attempted;'), 'Untrusted stage exposed prototype value: '+kind+'; observed '+text);
    assert.ok(!text.includes('[object Object]') && !text.includes('[native code]'),'Prototype content leaked: '+kind);
}
const mismatch = {...baseline,preSendStage:{...baseline.preSendStage,runEpoch:'other',kind:'COMPOSER_NOT_FOUND'}};
assert.match(context.continuousQueueStatus(mismatch,1),/Preparing text in editor; no Send attempted;/);
console.log('QA1642_POPUP_KNOWN_STAGE',JSON.stringify({
    sourceSHA256:crypto.createHash('sha256').update(source).digest('hex').toUpperCase(),
    positiveKnownStage:1,negativeUntrustedStageCases:invalidStages.length,
    mismatchedEpochCase:1,total:invalidStages.length+2,pass:true
}));
