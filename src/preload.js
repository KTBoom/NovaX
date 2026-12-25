const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('mobaApi', {
  sessions: {
    bulkEdit: (patch, opts) => ipcRenderer.invoke('sessions:bulkEdit', patch, opts),
    list: () => ipcRenderer.invoke('sessions:list'),
    save: (session) => ipcRenderer.invoke('sessions:save', session),
    saveMany: (sessions) => ipcRenderer.invoke('sessions:saveMany', sessions),
    delete: (id) => ipcRenderer.invoke('sessions:delete', id),
    deleteMany: (ids) => ipcRenderer.invoke('sessions:deleteMany', ids),
    moveToFolder: (sessionId, folderName) => ipcRenderer.invoke('sessions:moveToFolder', { sessionId, folderName }),
    moveManyToFolder: (sessionIds, folderName) => ipcRenderer.invoke('sessions:moveToFolder', { sessionIds, folderName }),
    exportFile: (opts) => ipcRenderer.invoke('sessions:exportFile', opts),
    importFile: (opts) => ipcRenderer.invoke('sessions:importFile', opts),
    getLast: () => ipcRenderer.invoke('sessions:getLast'),
    saveLast: (list) => ipcRenderer.invoke('sessions:saveLast', list)
  },
  folders: {
    list: () => ipcRenderer.invoke('folders:list'),
    icons: () => ipcRenderer.invoke('folders:icons'),
    save: (payload) => ipcRenderer.invoke('folders:save', payload),
    create: (name) => ipcRenderer.invoke('folders:create', name),
    rename: (oldName, newName) => ipcRenderer.invoke('folders:rename', { oldName, newName }),
    delete: (name, deleteSessions = false) => ipcRenderer.invoke('folders:delete', { name, deleteSessions })
  },
  dialog: {
    pickFile: (options) => ipcRenderer.invoke('dialog:pickFile', options)
  },
  customIcons: {
    list: () => ipcRenderer.invoke('customIcons:list'),
    addFromDialog: () => ipcRenderer.invoke('customIcons:addFromDialog'),
    delete: (id) => ipcRenderer.invoke('customIcons:delete', id)
  },
  credentials: {
    status: () => ipcRenderer.invoke('credentials:status'),
    unlock: (password) => ipcRenderer.invoke('credentials:unlock', password),
    lock: () => ipcRenderer.invoke('credentials:lock'),
    onLocked: (cb) => {
      const listener = (_e, payload) => cb(payload);
      ipcRenderer.on('credentials:locked', listener);
      return () => ipcRenderer.removeListener('credentials:locked', listener);
    },
    setMasterPassword: (payload) => ipcRenderer.invoke('credentials:setMasterPassword', payload),
    removeMasterPassword: (currentPassword) => ipcRenderer.invoke('credentials:removeMasterPassword', currentPassword),
    list: () => ipcRenderer.invoke('credentials:list'),
    save: (item) => ipcRenderer.invoke('credentials:save', item),
    delete: (id) => ipcRenderer.invoke('credentials:delete', id),
    deleteAll: (kind) => ipcRenderer.invoke('credentials:deleteAll', kind),
    renameGroup: (oldGroup, newGroup) => ipcRenderer.invoke('credentials:renameGroup', { oldGroup, newGroup }),
    deleteGroup: (group, deleteEntries = false) => ipcRenderer.invoke('credentials:deleteGroup', { group, deleteEntries }),
    exportFile: () => ipcRenderer.invoke('credentials:exportFile'),
    importFile: () => ipcRenderer.invoke('credentials:importFile')
  },
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    save: (next) => ipcRenderer.invoke('settings:save', next)
  },
  colors: {
    importFile: (opts) => ipcRenderer.invoke('colors:importFile', opts),
    exportFile: (payload) => ipcRenderer.invoke('colors:exportFile', payload)
  },
  highlights: {
    list: () => ipcRenderer.invoke('highlights:list'),
    save: (ruleSets) => ipcRenderer.invoke('highlights:save', ruleSets),
    importFile: () => ipcRenderer.invoke('highlights:importFile'),
    exportFile: (payload) => ipcRenderer.invoke('highlights:exportFile', payload)
  },
  presets: {
    get: () => ipcRenderer.invoke('presets:get'),
    save: (type, preset) => ipcRenderer.invoke('presets:save', { type, preset })
  },
  term: {
    openLocal: (payload) => ipcRenderer.invoke('term:openLocal', payload),
    openSsh: (payload) => ipcRenderer.invoke('term:openSsh', payload),
    openTelnet: (payload) => ipcRenderer.invoke('term:openTelnet', payload),
    probeSsh: (payload) => ipcRenderer.invoke('term:probeSsh', payload),
    write: (tabId, data) => ipcRenderer.send('term:write', { tabId, data }),
    resize: (tabId, cols, rows) => ipcRenderer.send('term:resize', { tabId, cols, rows }),
    close: (tabId) => ipcRenderer.send('term:close', { tabId }),
    onData: (cb) => {
      const listener = (_e, payload) => cb(payload);
      ipcRenderer.on('term:data', listener);
      return () => ipcRenderer.removeListener('term:data', listener);
    },
    onStatus: (cb) => {
      const listener = (_e, payload) => cb(payload);
      ipcRenderer.on('term:status', listener);
      return () => ipcRenderer.removeListener('term:status', listener);
    },
    onExit: (cb) => {
      const listener = (_e, payload) => cb(payload);
      ipcRenderer.on('term:exit', listener);
      return () => ipcRenderer.removeListener('term:exit', listener);
    },
    onCwd: (cb) => {
      const listener = (_e, payload) => cb(payload);
      ipcRenderer.on('term:cwd', listener);
      return () => ipcRenderer.removeListener('term:cwd', listener);
    }
  },
  sftp: {
    list: (tabId, remotePath) => ipcRenderer.invoke('sftp:list', { tabId, remotePath }),
    mkdir: (tabId, remotePath) => ipcRenderer.invoke('sftp:mkdir', { tabId, remotePath }),
    rename: (tabId, oldPath, newPath) => ipcRenderer.invoke('sftp:rename', { tabId, oldPath, newPath }),
    delete: (tabId, remotePath, isDir) => ipcRenderer.invoke('sftp:delete', { tabId, remotePath, isDir }),
    upload: (tabId, remoteDir) => ipcRenderer.invoke('sftp:upload', { tabId, remoteDir }),
    uploadPaths: (tabId, remoteDir, localPaths) =>
      ipcRenderer.invoke('sftp:uploadPaths', { tabId, remoteDir, localPaths }),
    download: (tabId, remotePath, fileName) => ipcRenderer.invoke('sftp:download', { tabId, remotePath, fileName }),
    downloadFolder: (tabId, remotePath, folderName) =>
      ipcRenderer.invoke('sftp:downloadFolder', { tabId, remotePath, folderName }),
    chmod: (tabId, remotePath, mode) => ipcRenderer.invoke('sftp:chmod', { tabId, remotePath, mode }),
    onProgress: (cb) => {
      const listener = (_e, payload) => cb(payload);
      ipcRenderer.on('sftp:progress', listener);
      return () => ipcRenderer.removeListener('sftp:progress', listener);
    },
    readFile: (tabId, remotePath) => ipcRenderer.invoke('sftp:readFile', { tabId, remotePath }),
    writeFile: (tabId, remotePath, content) =>
      ipcRenderer.invoke('sftp:writeFile', { tabId, remotePath, content }),
    editExternal: (tabId, remotePath, isNewFile) =>
      ipcRenderer.invoke('sftp:editExternal', { tabId, remotePath, isNewFile })
  },
  monitor: {
    poll: (tabId) => ipcRenderer.invoke('monitor:poll', { tabId })
  },
  knownHosts: {
    list: () => ipcRenderer.invoke('knownHosts:list'),
    delete: (id) => ipcRenderer.invoke('knownHosts:delete', id),
    deleteAll: () => ipcRenderer.invoke('knownHosts:deleteAll'),
    onHostKeyPrompt: (cb) => {
      const listener = (_e, payload) => cb(payload);
      ipcRenderer.on('ssh:hostKeyPrompt', listener);
      return () => ipcRenderer.removeListener('ssh:hostKeyPrompt', listener);
    },
    respondHostKey: (requestId, decision) =>
      ipcRenderer.send('ssh:hostKeyResponse', { requestId, decision })
  },
  tunnels: {
    list: () => ipcRenderer.invoke('tunnels:list'),
    save: (tunnel) => ipcRenderer.invoke('tunnels:save', tunnel),
    delete: (id) => ipcRenderer.invoke('tunnels:delete', id),
    start: (id) => ipcRenderer.invoke('tunnels:start', id),
    stop: (id) => ipcRenderer.invoke('tunnels:stop', id),
    onStatus: (cb) => {
      const listener = (_e, payload) => cb(payload);
      ipcRenderer.on('tunnels:status', listener);
      return () => ipcRenderer.removeListener('tunnels:status', listener);
    }
  },
  snippets: {
    list: () => ipcRenderer.invoke('snippets:list'),
    save: (snippet) => ipcRenderer.invoke('snippets:save', snippet),
    delete: (id) => ipcRenderer.invoke('snippets:delete', id),
    renameCategory: (oldCategory, newCategory) => ipcRenderer.invoke('snippets:renameCategory', oldCategory, newCategory),
    deleteCategory: (category) => ipcRenderer.invoke('snippets:deleteCategory', category)
  },
  sshKeys: {
    list: () => ipcRenderer.invoke('sshKeys:list'),
    generate: (opts) => ipcRenderer.invoke('sshKeys:generate', opts),
    delete: (name) => ipcRenderer.invoke('sshKeys:delete', name),
    deploy: (payload) => ipcRenderer.invoke('sshKeys:deploy', payload)
  },
  netTools: {
    ping: (host, timeoutMs) => ipcRenderer.invoke('netTools:ping', host, timeoutMs),
    dns: (host) => ipcRenderer.invoke('netTools:dns', host),
    tracerouteStart: (opts) => ipcRenderer.invoke('netTools:tracerouteStart', opts),
    tracerouteStop: (runId) => ipcRenderer.invoke('netTools:tracerouteStop', runId),
    onTracerouteEvent: (cb) => {
      const listener = (_e, payload) => cb(payload);
      ipcRenderer.on('netTools:tracerouteEvent', listener);
      return () => ipcRenderer.removeListener('netTools:tracerouteEvent', listener);
    }
  },
  termLog: {
    getStatus: (tabId) => ipcRenderer.invoke('termLog:getStatus', tabId),
    toggle: (tabId, enabled) => ipcRenderer.invoke('termLog:toggle', tabId, enabled),
    saveOutput: (payload) => ipcRenderer.invoke('termLog:saveOutput', payload),
    openFile: (tabId) => ipcRenderer.invoke('termLog:openFile', tabId),
    openFolder: () => ipcRenderer.invoke('termLog:openFolder')
  },
  shells: {
    list: () => ipcRenderer.invoke('shells:list')
  },
  app: {
    exit: () => ipcRenderer.send('app:exit'),
    checkUpdate: () => ipcRenderer.invoke('app:checkUpdate'),
    openExternal: (url) => ipcRenderer.invoke('app:openExternal', url),
    clipboardWrite: (text, opts) => ipcRenderer.invoke('app:clipboardWrite', text, opts),
    clipboardClearIfMatch: (expectedText) => ipcRenderer.invoke('app:clipboardClearIfMatch', expectedText)
  }
});
