import { contextBridge, ipcRenderer, webUtils } from 'electron';

window.addEventListener('message', (event) => {
  if (event.source !== globalThis.window || event.data !== 'lagotto:connect') {
    return;
  }

  const [port] = event.ports;

  if (port) {
    ipcRenderer.postMessage('review', null, [port]);
  }
});

// Only a real file has a path, so the page cannot name a folder that the reader did not drop.
contextBridge.exposeInMainWorld('lagotto', {
  dropFolder: (file: File): Promise<unknown> =>
    ipcRenderer.invoke('dropFolder', webUtils.getPathForFile(file)),
  nextFolder: (): Promise<unknown> => ipcRenderer.invoke('nextFolder'),
});
