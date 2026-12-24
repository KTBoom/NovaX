const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const {
  MAX_EDITOR_FILE_BYTES,
  buildExternalEditTempPath,
  readLocalFileWithLimit,
  readSftpFileWithLimit,
  deleteSftpPathRecursive,
  sanitizeDownloadFolderName,
  resolveSafeChildPath
} = require('../stability-utils');

function registerSftpHandlers(ipcMain, { dialog, getMainWindow, terminals, getSettings, sendToRenderer }) {
  function getSftp(tabId) {
    const entry = terminals.get(tabId);
    if (!entry || entry.kind !== 'ssh' || !entry.client) {
      return Promise.reject(new Error('Active tab is not an SSH session.'));
    }
    if (entry.sftp) return Promise.resolve(entry.sftp);

    return new Promise((resolve, reject) => {
      entry.client.sftp((err, sftp) => {
        if (err) return reject(err);
        entry.sftp = sftp;
        resolve(sftp);
      });
    });
  }

  function isLocalTab(tabId) {
    const entry = terminals.get(tabId);
    return !entry || entry.kind !== 'ssh';
  }

  function listLocalFiles(dirPath) {
    const resolved = dirPath && fs.existsSync(dirPath) ? path.resolve(dirPath) : os.homedir();
    const raw = fs.readdirSync(resolved, { withFileTypes: true });
    const entries = [];
    for (const d of raw) {
      const full = path.join(resolved, d.name);
      let size = 0;
      let mtime = 0;
      try {
        const st = fs.statSync(full);
        size = st.size || 0;
        mtime = st.mtimeMs || 0;
      } catch {}
      entries.push({
        name: d.name,
        isDir: d.isDirectory(),
        size,
        mtime,
        perms: d.isDirectory() ? 'drwxr-xr-x' : '-rw-r--r--'
      });
    }
    entries.sort((a, b) => (a.isDir === b.isDir ? a.name.localeCompare(b.name) : a.isDir ? -1 : 1));
    return { path: resolved, entries, mode: 'local' };
  }

  const applyUploadPreserveDate = async (sftp, localPath, remotePath) => {
    if (getSettings().sshPreserveDates === false) return;
    try {
      const st = fs.statSync(localPath);
      await new Promise((resolve) => {
        sftp.utimes(remotePath, Math.floor(st.atimeMs / 1000), Math.floor(st.mtimeMs / 1000), () => resolve());
      });
    } catch {}
  };

  const applyDownloadPreserveDate = async (sftp, remotePath, localPath) => {
    if (getSettings().sshPreserveDates === false) return;
    try {
      const st = await new Promise((resolve, reject) => {
        sftp.stat(remotePath, (err, stats) => (err ? reject(err) : resolve(stats)));
      });
      if (st?.mtime) {
        fs.utimesSync(localPath, st.atime || st.mtime, st.mtime);
      }
    } catch {}
  };

  const emitSftpProgress = (tabId, payload) => {
    sendToRenderer('sftp:progress', { tabId, ...payload });
  };

  ipcMain.handle('sftp:list', async (_event, { tabId, remotePath }) => {
    const entry = terminals.get(tabId);
    if (isLocalTab(tabId)) {
      const target = remotePath && remotePath !== '/' && remotePath !== '.'
        ? remotePath
        : (entry?.cwd || os.homedir());
      return listLocalFiles(target);
    }

    const sftp = await getSftp(tabId);
    const targetPath = await new Promise((resolve, reject) => {
      sftp.realpath(remotePath || '.', (err, absPath) => {
        if (err) reject(err);
        else resolve(absPath);
      });
    });

    const list = await new Promise((resolve, reject) => {
      sftp.readdir(targetPath, (err, entries) => {
        if (err) reject(err);
        else resolve(entries);
      });
    });

    const entries = list
      .map((item) => ({
        name: item.filename,
        isDir: item.longname.startsWith('d'),
        size: item.attrs?.size ?? 0,
        mtime: item.attrs?.mtime ? item.attrs.mtime * 1000 : 0,
        perms: item.longname.split(/\s+/)[0] || ''
      }))
      .sort((a, b) => (a.isDir === b.isDir ? a.name.localeCompare(b.name) : a.isDir ? -1 : 1));

    return { path: targetPath, entries, mode: 'sftp' };
  });

  ipcMain.handle('sftp:mkdir', async (_event, { tabId, remotePath }) => {
    if (isLocalTab(tabId)) {
      fs.mkdirSync(remotePath, { recursive: true });
      return { ok: true };
    }
    const sftp = await getSftp(tabId);
    await new Promise((resolve, reject) => {
      sftp.mkdir(remotePath, (err) => (err ? reject(err) : resolve()));
    });
    return { ok: true };
  });

  ipcMain.handle('sftp:delete', async (_event, { tabId, remotePath, isDir }) => {
    if (isLocalTab(tabId)) {
      fs.rmSync(remotePath, { recursive: Boolean(isDir), force: true });
      return { ok: true };
    }
    const sftp = await getSftp(tabId);
    await deleteSftpPathRecursive(sftp, remotePath, Boolean(isDir));
    return { ok: true };
  });

  ipcMain.handle('sftp:rename', async (_event, { tabId, oldPath, newPath }) => {
    if (isLocalTab(tabId)) {
      fs.renameSync(oldPath, newPath);
      return { ok: true };
    }
    const sftp = await getSftp(tabId);
    await new Promise((resolve, reject) => {
      sftp.rename(oldPath, newPath, (err) => (err ? reject(err) : resolve()));
    });
    return { ok: true };
  });

  ipcMain.handle('sftp:upload', async (_event, { tabId, remoteDir }) => {
    const pick = await dialog.showOpenDialog(getMainWindow(), {
      title: 'Upload file(s) to current directory',
      properties: ['openFile', 'multiSelections']
    });
    if (pick.canceled || !pick.filePaths.length) return { canceled: true };

    const totalFiles = pick.filePaths.length;
    if (isLocalTab(tabId)) {
      const destDir = remoteDir && fs.existsSync(remoteDir) ? remoteDir : os.homedir();
      pick.filePaths.forEach((localPath, idx) => {
        const name = path.basename(localPath);
        emitSftpProgress(tabId, {
          direction: 'upload',
          fileName: totalFiles > 1 ? `(${idx + 1}/${totalFiles}) ${name}` : name,
          pct: Math.round(((idx + 1) / totalFiles) * 100),
          done: idx + 1 === totalFiles
        });
        fs.copyFileSync(localPath, path.join(destDir, name));
      });
      return { ok: true, count: totalFiles };
    }

    const sftp = await getSftp(tabId);
    for (let i = 0; i < totalFiles; i++) {
      const localPath = pick.filePaths[i];
      const name = path.basename(localPath);
      const label = totalFiles > 1 ? `(${i + 1}/${totalFiles}) ${name}` : name;
      const remotePath = path.posix.join(remoteDir || '/', name);
      let lastEmit = 0;
      emitSftpProgress(tabId, { direction: 'upload', fileName: label, pct: 0, done: false });
      await new Promise((resolve, reject) => {
        sftp.fastPut(localPath, remotePath, {
          step: (transferred, _chunk, total) => {
            const now = Date.now();
            if (now - lastEmit < 80 && transferred < total) return;
            lastEmit = now;
            const pct = total > 0 ? Math.min(100, Math.round((transferred / total) * 100)) : 100;
            emitSftpProgress(tabId, { direction: 'upload', fileName: label, transferred, total, pct, done: false });
          }
        }, (err) => (err ? reject(err) : resolve()));
      });
      await applyUploadPreserveDate(sftp, localPath, remotePath);
      emitSftpProgress(tabId, { direction: 'upload', fileName: label, pct: 100, done: i + 1 === totalFiles });
    }
    return { ok: true, count: totalFiles };
  });

  ipcMain.handle('sftp:uploadPaths', async (_event, { tabId, remoteDir, localPaths }) => {
    if (!Array.isArray(localPaths) || !localPaths.length) return { ok: false };
    const filesOnly = localPaths.filter((p) => fs.existsSync(p) && fs.statSync(p).isFile());
    if (!filesOnly.length) return { ok: false };

    const totalFiles = filesOnly.length;
    if (isLocalTab(tabId)) {
      const destDir = remoteDir && fs.existsSync(remoteDir) ? remoteDir : os.homedir();
      filesOnly.forEach((localPath, idx) => {
        const name = path.basename(localPath);
        fs.copyFileSync(localPath, path.join(destDir, name));
        emitSftpProgress(tabId, {
          direction: 'upload',
          fileName: totalFiles > 1 ? `(${idx + 1}/${totalFiles}) ${name}` : name,
          pct: Math.round(((idx + 1) / totalFiles) * 100),
          done: idx + 1 === totalFiles
        });
      });
      return { ok: true, count: totalFiles };
    }

    const sftp = await getSftp(tabId);
    for (let i = 0; i < totalFiles; i++) {
      const localPath = filesOnly[i];
      const name = path.basename(localPath);
      const label = totalFiles > 1 ? `(${i + 1}/${totalFiles}) ${name}` : name;
      const remotePath = path.posix.join(remoteDir || '/', name);
      let lastEmit = 0;
      emitSftpProgress(tabId, { direction: 'upload', fileName: label, pct: 0, done: false });
      await new Promise((resolve, reject) => {
        sftp.fastPut(localPath, remotePath, {
          step: (transferred, _chunk, total) => {
            const now = Date.now();
            if (now - lastEmit < 80 && transferred < total) return;
            lastEmit = now;
            const pct = total > 0 ? Math.min(100, Math.round((transferred / total) * 100)) : 100;
            emitSftpProgress(tabId, { direction: 'upload', fileName: label, transferred, total, pct, done: false });
          }
        }, (err) => (err ? reject(err) : resolve()));
      });
      await applyUploadPreserveDate(sftp, localPath, remotePath);
      emitSftpProgress(tabId, { direction: 'upload', fileName: label, pct: 100, done: i + 1 === totalFiles });
    }
    return { ok: true, count: totalFiles };
  });

  ipcMain.handle('sftp:download', async (_event, { tabId, remotePath, fileName }) => {
    const baseName = fileName || path.basename(remotePath);
    const save = await dialog.showSaveDialog(getMainWindow(), {
      title: 'Save file as...',
      defaultPath: baseName
    });
    if (save.canceled || !save.filePath) return { canceled: true };

    if (isLocalTab(tabId)) {
      emitSftpProgress(tabId, { direction: 'download', fileName: baseName, pct: 0, done: false });
      fs.copyFileSync(remotePath, save.filePath);
      emitSftpProgress(tabId, { direction: 'download', fileName: baseName, pct: 100, done: true });
      return { ok: true, localPath: save.filePath };
    }

    const sftp = await getSftp(tabId);
    let lastEmit = 0;
    emitSftpProgress(tabId, { direction: 'download', fileName: baseName, pct: 0, done: false });
    await new Promise((resolve, reject) => {
      sftp.fastGet(remotePath, save.filePath, {
        step: (transferred, _chunk, total) => {
          const now = Date.now();
          if (now - lastEmit < 80 && transferred < total) return;
          lastEmit = now;
          const pct = total > 0 ? Math.min(100, Math.round((transferred / total) * 100)) : 100;
          emitSftpProgress(tabId, { direction: 'download', fileName: baseName, transferred, total, pct, done: false });
        }
      }, (err) => (err ? reject(err) : resolve()));
    });
    await applyDownloadPreserveDate(sftp, remotePath, save.filePath);
    emitSftpProgress(tabId, { direction: 'download', fileName: baseName, pct: 100, done: true });
    return { ok: true, localPath: save.filePath };
  });

  ipcMain.handle('sftp:downloadFolder', async (_event, { tabId, remotePath, folderName }) => {
    const pick = await dialog.showOpenDialog(getMainWindow(), {
      title: `Select destination folder for "${folderName || path.posix.basename(remotePath)}"`,
      properties: ['openDirectory', 'createDirectory']
    });
    if (pick.canceled || !pick.filePaths.length) return { canceled: true };

    const safeName = sanitizeDownloadFolderName(folderName || path.posix.basename(String(remotePath || '')), 'folder');
    const destRoot = resolveSafeChildPath(pick.filePaths[0], pick.filePaths[0], safeName);
    fs.mkdirSync(destRoot, { recursive: true });

    if (isLocalTab(tabId)) {
      emitSftpProgress(tabId, { direction: 'download', fileName: `${safeName}/`, pct: 0, done: false });
      fs.cpSync(remotePath, destRoot, { recursive: true });
      emitSftpProgress(tabId, { direction: 'download', fileName: `${safeName}/`, pct: 100, done: true });
      return { ok: true, localDir: destRoot, fileCount: 1 };
    }

    const sftp = await getSftp(tabId);
    const filesToGet = [];
    const dirsToMake = [destRoot];

    const walkRemote = async (curRemote, curLocal) => {
      const entries = await new Promise((resolve, reject) => {
        sftp.readdir(curRemote, (err, list) => (err ? reject(err) : resolve(list || [])));
      });
      for (const item of entries) {
        if (!item.filename || item.filename === '.' || item.filename === '..') continue;
        const nextRemote = curRemote === '/' ? `/${item.filename}` : `${curRemote}/${item.filename}`;
        const nextLocal = resolveSafeChildPath(destRoot, curLocal, item.filename);
        const isDir = Boolean(item.longname && item.longname.startsWith('d'));
        const isLink = Boolean(item.longname && item.longname.startsWith('l'));
        if (isDir) {
          dirsToMake.push(nextLocal);
          await walkRemote(nextRemote, nextLocal);
        } else if (!isLink) {
          filesToGet.push({ remote: nextRemote, local: nextLocal, name: item.filename });
        }
      }
    };

    emitSftpProgress(tabId, { direction: 'download', fileName: `Scanning ${safeName}/...`, pct: 0, done: false });
    await walkRemote(remotePath, destRoot);
    for (const d of dirsToMake) fs.mkdirSync(d, { recursive: true });

    const totalFiles = filesToGet.length;
    if (totalFiles === 0) {
      emitSftpProgress(tabId, { direction: 'download', fileName: `${safeName}/ (empty)`, pct: 100, done: true });
      return { ok: true, localDir: destRoot, fileCount: 0 };
    }

    for (let i = 0; i < totalFiles; i++) {
      const f = filesToGet[i];
      const label = `(${i + 1}/${totalFiles}) ${f.name}`;
      let lastEmit = 0;
      const basePct = (i / totalFiles) * 100;
      const slicePct = 100 / totalFiles;
      emitSftpProgress(tabId, { direction: 'download', fileName: label, pct: Math.round(basePct), done: false });
      await new Promise((resolve, reject) => {
        sftp.fastGet(f.remote, f.local, {
          step: (transferred, _chunk, total) => {
            const now = Date.now();
            if (now - lastEmit < 80 && transferred < total) return;
            lastEmit = now;
            const fileFrac = total > 0 ? transferred / total : 1;
            const pct = Math.min(100, Math.round(basePct + fileFrac * slicePct));
            emitSftpProgress(tabId, { direction: 'download', fileName: label, pct, done: false });
          }
        }, (err) => (err ? reject(err) : resolve()));
      });
      await applyDownloadPreserveDate(sftp, f.remote, f.local);
    }

    emitSftpProgress(tabId, { direction: 'download', fileName: `${safeName}/ (${totalFiles} files)`, pct: 100, done: true });
    return { ok: true, localDir: destRoot, fileCount: totalFiles };
  });

  ipcMain.handle('sftp:chmod', async (_event, { tabId, remotePath, mode }) => {
    const cleanMode = String(mode || '').trim();
    if (!/^[0-7]{3,4}$/.test(cleanMode)) {
      throw new Error('Invalid octal permission (use 3 or 4 digits, e.g. 755 or 644).');
    }
    const numericMode = parseInt(cleanMode, 8);
    if (isLocalTab(tabId)) {
      fs.chmodSync(remotePath, numericMode);
      return { ok: true, mode: cleanMode };
    }
    const sftp = await getSftp(tabId);
    await new Promise((resolve, reject) => {
      sftp.chmod(remotePath, numericMode, (err) => (err ? reject(err) : resolve()));
    });
    return { ok: true, mode: cleanMode };
  });

  ipcMain.handle('sftp:readFile', async (_event, { tabId, remotePath }) => {
    if (isLocalTab(tabId)) {
      const content = readLocalFileWithLimit(remotePath, MAX_EDITOR_FILE_BYTES);
      return { ok: true, content };
    }
    const sftp = await getSftp(tabId);
    const content = await readSftpFileWithLimit(sftp, remotePath, MAX_EDITOR_FILE_BYTES);
    return { ok: true, content };
  });

  ipcMain.handle('sftp:writeFile', async (_event, { tabId, remotePath, content }) => {
    if (isLocalTab(tabId)) {
      fs.writeFileSync(remotePath, content, 'utf8');
      return { ok: true };
    }
    const sftp = await getSftp(tabId);
    await new Promise((resolve, reject) => {
      const stream = sftp.createWriteStream(remotePath, { encoding: 'utf8' });
      stream.on('error', reject);
      stream.on('close', resolve);
      stream.end(content, 'utf8');
    });
    return { ok: true };
  });

  ipcMain.handle('sftp:editExternal', async (_event, { tabId, remotePath, isNewFile }) => {
    const configuredEditor = String(getSettings()?.defaultTextEditor || '').trim();
    if (!configuredEditor || configuredEditor === '<NovaX Text Editor>' || configuredEditor === '<MobaTextEditor>') {
      throw new Error('No external editor configured in Settings.');
    }
    const exe = configuredEditor.replace(/^"(.*)"$/, '$1');

    if (isLocalTab(tabId)) {
      if (isNewFile && !fs.existsSync(remotePath)) {
        fs.writeFileSync(remotePath, '', 'utf8');
      }
      const child = spawn(exe, [remotePath], { detached: true, stdio: 'ignore' });
      child.unref();
      return { ok: true, localPath: remotePath, mode: 'local' };
    }

    const entry = terminals.get(tabId);
    if (!entry) throw new Error('Session is no longer active.');

    const editRoot = path.join(os.tmpdir(), 'NovaX_Edit');
    const tempFile = buildExternalEditTempPath(editRoot, tabId, remotePath);
    const editDir = path.dirname(tempFile);
    fs.mkdirSync(editDir, { recursive: true });
    entry.editTempDir = editDir;

    if (isNewFile) {
      fs.writeFileSync(tempFile, '', 'utf8');
    } else {
      const sftp = await getSftp(tabId);
      await new Promise((resolve, reject) => {
        sftp.fastGet(remotePath, tempFile, (err) => (err ? reject(err) : resolve()));
      });
    }

    if (!Array.isArray(entry.watchedTempFiles)) entry.watchedTempFiles = [];
    if (!entry.watchedTempFiles.includes(tempFile)) {
      entry.watchedTempFiles.push(tempFile);
      fs.watchFile(tempFile, { interval: 800 }, async (curr, prev) => {
        if (!terminals.has(tabId) || curr.mtimeMs <= prev.mtimeMs) return;
        try {
          const sftp = await getSftp(tabId);
          await new Promise((resolve, reject) => {
            sftp.fastPut(tempFile, remotePath, (err) => (err ? reject(err) : resolve()));
          });
        } catch {}
      });
    }

    const child = spawn(exe, [tempFile], { detached: true, stdio: 'ignore' });
    child.unref();
    return { ok: true, localPath: tempFile, mode: 'remote-sync' };
  });
}

module.exports = {
  registerSftpHandlers
};
