'use strict';
document.querySelector('#ping').addEventListener('click', async () => {
  const response = await chrome.runtime.sendMessage({type: 'QA_SYNTHETIC_PING'});
  document.querySelector('#status').textContent = response?.type || 'missing';
});
