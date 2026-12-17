'use strict';
chrome.runtime.onInstalled.addListener(() => {
  void chrome.storage.local.set({ syntheticInstalled: true });
});
chrome.runtime.onMessage.addListener((message, _sender, reply) => {
  if (message && message.type === 'QA_SYNTHETIC_PING') {
    reply({ type: 'QA_SYNTHETIC_PONG', mv3: chrome.runtime.getManifest().manifest_version });
  }
});
