const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MAX_EDITOR_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

function createTabLogWriter(filePath, { fsMod = fs } = {}) {
  let stream = null;
  let dirPrepared = false;
  let closed = false;

  const ensureStream = () => {
    if (closed) return null;
    if (!stream) {
      if (!dirPrepared) {
        fsMod.mkdirSync(path.dirname(filePath), { recursive: true });
        dirPrepared = true;
      }
      stream = fsMod.createWriteStream(filePath, { flags: 'a', encoding: 'utf8' });
      stream.on('error', () => {});
    }
    return stream;
  };

  return {
    getPath: () => filePath,
    write(chunk) {
      if (closed || !chunk) return false;
      try {
        const s = ensureStream();
        if (!s) return false;
        return s.write(String(chunk));
      } catch {
        return false;
      }
    },
    close() {
      if (closed) return Promise.resolve();
      closed = true;
      const s = stream;
      stream = null;
      if (!s) return Promise.resolve();
      return new Promise((resolve) => {
        let done = false;
        const finish = () => {
          if (!done) {
            done = true;
            resolve();
          }
        };
        s.once('finish', finish);
        s.once('close', finish);
        s.once('error', finish);
        try {
          s.end();
        } catch {
          finish();
        }
      });
    }
  };
}

function buildExternalEditTempPath(rootDir, tabId, remotePath) {
  const safeTab = String(tabId || 'tab').replace(/[^a-zA-Z0-9_-]/g, '_') || 'tab';
  const rawBase = path.posix.basename(String(remotePath || 'remote_file.txt')) || 'remote_file.txt';
  const safeBase = rawBase.replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_') || 'remote_file.txt';
  const hash = crypto.createHash('sha256').update(String(remotePath || '')).digest('hex').slice(0, 8);
  return path.join(rootDir, safeTab, `${hash}_${safeBase}`);
}

function cleanupExternalEditFiles(watchedTempFiles, editDir = '', { fsMod = fs } = {}) {
  if (Array.isArray(watchedTempFiles)) {
    for (const tempFile of watchedTempFiles) {
      try { fsMod.unwatchFile(tempFile); } catch {}
      try {
        if (fsMod.existsSync(tempFile)) fsMod.unlinkSync(tempFile);
      } catch {}
    }
    watchedTempFiles.length = 0;
  }
  if (editDir) {
    try {
      fsMod.rmSync(editDir, { recursive: true, force: true });
    } catch {}
  }
}

function formatSizeLimitError(sizeBytes, maxBytes) {
  const mb = (n) => (Math.max(0, Number(n) || 0) / 1048576).toFixed(1);
  if (Number.isFinite(sizeBytes) && sizeBytes > 0) {
    return `File is too large to open in built-in editor (${mb(sizeBytes)} MB exceeds ${mb(maxBytes)} MB limit). Use Download or an external editor instead.`;
  }
  return `File exceeds the ${mb(maxBytes)} MB built-in editor limit. Use Download or an external editor instead.`;
}

function readLocalFileWithLimit(filePath, maxBytes = MAX_EDITOR_FILE_BYTES, { fsMod = fs } = {}) {
  const limit = Math.max(1, Number(maxBytes) || MAX_EDITOR_FILE_BYTES);
  const st = fsMod.statSync(filePath);
  if (st && st.size > limit) {
    throw new Error(formatSizeLimitError(st.size, limit));
  }
  return fsMod.readFileSync(filePath, 'utf8');
}

async function readSftpFileWithLimit(sftp, remotePath, maxBytes = MAX_EDITOR_FILE_BYTES) {
  const limit = Math.max(1, Number(maxBytes) || MAX_EDITOR_FILE_BYTES);
  const stats = await new Promise((resolve) => {
    if (typeof sftp.stat !== 'function') return resolve(null);
    sftp.stat(remotePath, (err, st) => resolve(err ? null : st));
  });
  if (stats && Number(stats.size) > limit) {
    throw new Error(formatSizeLimitError(stats.size, limit));
  }

  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    let settled = false;
    const stream = sftp.createReadStream(remotePath);

    const fail = (err) => {
      if (settled) return;
      settled = true;
      try { stream.destroy(); } catch {}
      reject(err);
    };

    stream.on('data', (chunk) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8');
      totalBytes += buf.length;
      if (totalBytes > limit) {
        fail(new Error(formatSizeLimitError(totalBytes, limit)));
        return;
      }
      chunks.push(buf);
    });
    stream.on('error', fail);
    stream.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks).toString('utf8'));
    });
  });
}

async function deleteSftpPathRecursive(sftp, remotePath, isDir) {
  const clean = String(remotePath || '').trim();
  if (
    !clean
    || clean === '/'
    || clean === '.'
    || clean === '..'
    || /(?:^|\/)\.\.?$/.test(clean)
  ) {
    throw new Error('Refusing to delete invalid or root remote path.');
  }

  const unlinkAsync = (p) => new Promise((resolve, reject) => {
    sftp.unlink(p, (err) => (err ? reject(err) : resolve()));
  });
  const rmdirAsync = (p) => new Promise((resolve, reject) => {
    sftp.rmdir(p, (err) => (err ? reject(err) : resolve()));
  });
  const readdirAsync = (p) => new Promise((resolve, reject) => {
    sftp.readdir(p, (err, list) => (err ? reject(err) : resolve(list || [])));
  });

  if (!isDir) {
    await unlinkAsync(clean);
    return;
  }

  const walkAndDelete = async (dirPath) => {
    const entries = await readdirAsync(dirPath);
    for (const item of entries) {
      const name = item?.filename;
      if (!name || name === '.' || name === '..') continue;
      const childPath = dirPath === '/' ? `/${name}` : `${dirPath}/${name}`;
      const longname = String(item.longname || '');
      const isChildDir = longname.startsWith('d');
      if (isChildDir) {
        await walkAndDelete(childPath);
      } else {
        await unlinkAsync(childPath);
      }
    }
    await rmdirAsync(dirPath);
  };

  await walkAndDelete(clean);
}

function createTelnetParser({ onWrite, onNawsEnabled, getColsRows } = {}) {
  const STATE_DATA = 0;
  const STATE_IAC = 1;
  const STATE_CMD_OPT = 2;
  const STATE_SB = 3;
  const STATE_SB_IAC = 4;

  let state = STATE_DATA;
  let pendingCmd = 0;
  let sbBuf = [];

  const emitReply = (buf) => {
    if (typeof onWrite === 'function') onWrite(buf);
  };

  const handleNegotiation = (cmd, opt) => {
    if (cmd === 253) { // DO
      if (opt === 31) { // NAWS
        if (typeof onNawsEnabled === 'function') onNawsEnabled();
        emitReply(Buffer.from([255, 251, 31]));
        const { cols = 100, rows = 30 } = typeof getColsRows === 'function' ? (getColsRows() || {}) : {};
        emitReply(Buffer.from([
          255, 250, 31,
          (cols >> 8) & 0xff, cols & 0xff,
          (rows >> 8) & 0xff, rows & 0xff,
          255, 240
        ]));
      } else if (opt === 24 || opt === 1 || opt === 3) {
        emitReply(Buffer.from([255, 251, opt]));
      } else {
        emitReply(Buffer.from([255, 252, opt]));
      }
    } else if (cmd === 251) { // WILL
      if (opt === 1 || opt === 3) {
        emitReply(Buffer.from([255, 253, opt]));
      } else {
        emitReply(Buffer.from([255, 254, opt]));
      }
    }
  };

  const handleSubnegotiation = (bytes) => {
    if (bytes.length >= 2 && bytes[0] === 24 && bytes[1] === 1) {
      const ttype = Buffer.from('xterm-256color', 'ascii');
      emitReply(Buffer.concat([Buffer.from([255, 250, 24, 0]), ttype, Buffer.from([255, 240])]));
    }
  };

  return {
    push(chunk) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk || '');
      const out = [];

      for (let i = 0; i < buf.length; i++) {
        const b = buf[i];
        if (state === STATE_DATA) {
          if (b === 255) state = STATE_IAC;
          else out.push(b);
        } else if (state === STATE_IAC) {
          if (b === 255) {
            out.push(255);
            state = STATE_DATA;
          } else if (b >= 251 && b <= 254) {
            pendingCmd = b;
            state = STATE_CMD_OPT;
          } else if (b === 250) {
            sbBuf = [];
            state = STATE_SB;
          } else {
            state = STATE_DATA;
          }
        } else if (state === STATE_CMD_OPT) {
          handleNegotiation(pendingCmd, b);
          pendingCmd = 0;
          state = STATE_DATA;
        } else if (state === STATE_SB) {
          if (b === 255) {
            state = STATE_SB_IAC;
          } else if (sbBuf.length < 4096) {
            sbBuf.push(b);
          }
        } else if (state === STATE_SB_IAC) {
          if (b === 240) { // SE
            handleSubnegotiation(sbBuf);
            sbBuf = [];
            state = STATE_DATA;
          } else if (b === 255) {
            if (sbBuf.length < 4096) sbBuf.push(255);
            state = STATE_SB;
          } else {
            sbBuf = [];
            state = STATE_DATA;
          }
        }
      }

      return Buffer.from(out);
    }
  };
}

function createHostKeyPromptRegistry({ timeoutMs = 65000 } = {}) {
  const map = new Map();
  const ttl = Math.max(10, Number(timeoutMs) || 65000);

  return {
    add(requestId, onDecision, onTimeout) {
      if (!requestId) return;
      const timer = setTimeout(() => {
        const entry = map.get(requestId);
        if (!entry) return;
        map.delete(requestId);
        try {
          if (typeof entry.onTimeout === 'function') entry.onTimeout();
          else if (typeof entry.onDecision === 'function') entry.onDecision('reject');
        } catch {}
      }, ttl);
      if (typeof timer.unref === 'function') timer.unref();
      map.set(requestId, { onDecision, onTimeout, timer });
    },
    resolve(requestId, decision) {
      const entry = map.get(requestId);
      if (!entry) return false;
      map.delete(requestId);
      clearTimeout(entry.timer);
      try {
        if (typeof entry.onDecision === 'function') entry.onDecision(decision);
      } catch {}
      return true;
    },
    clearAll() {
      for (const entry of map.values()) {
        clearTimeout(entry.timer);
        try {
          if (typeof entry.onTimeout === 'function') entry.onTimeout();
          else if (typeof entry.onDecision === 'function') entry.onDecision('reject');
        } catch {}
      }
      map.clear();
    },
    size() {
      return map.size;
    }
  };
}

function sanitizeDownloadFolderName(name, fallback = 'folder') {
  const seg = String(name || '').split(/[\\/]/).filter(Boolean).pop() || '';
  const cleaned = seg.replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_').trim();
  if (!cleaned || cleaned === '.' || cleaned === '..') return fallback;
  return cleaned;
}

function resolveSafeChildPath(rootDir, parentDir, entryName) {
  const raw = String(entryName ?? '');
  if (!raw || raw === '.' || raw === '..' || /[\\/\0:]/.test(raw)) {
    throw new Error(`Unsafe remote path segment rejected: ${raw}`);
  }
  const resolvedRoot = path.resolve(rootDir);
  const resolvedChild = path.resolve(parentDir, raw);
  const rel = path.relative(resolvedRoot, resolvedChild);
  if (!rel || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    throw new Error(`Unsafe remote path segment rejected: ${raw}`);
  }
  return resolvedChild;
}

module.exports = {
  MAX_EDITOR_FILE_BYTES,
  createTabLogWriter,
  buildExternalEditTempPath,
  cleanupExternalEditFiles,
  readLocalFileWithLimit,
  readSftpFileWithLimit,
  deleteSftpPathRecursive,
  createTelnetParser,
  createHostKeyPromptRegistry,
  sanitizeDownloadFolderName,
  resolveSafeChildPath
};
