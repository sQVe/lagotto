import { ipcRenderer } from 'electron';

window.addEventListener('message', (event) => {
  if (event.source !== globalThis.window || event.data !== 'lagotto:connect') {
    return;
  }

  const [port] = event.ports;

  if (port) {
    ipcRenderer.postMessage('review', null, [port]);
  }
});
