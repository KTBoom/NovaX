const { spawn } = require('child_process');

const WIN_SECRET_CLIPBOARD_FORMATS = Object.freeze([
  'CanIncludeInClipboardHistory',
  'CanUploadToCloudClipboard',
  'ExcludeClipboardContentFromMonitorProcessing'
]);

function buildWindowsSecretClipboardScript() {
  const formatsArray = WIN_SECRET_CLIPBOARD_FORMATS.map((f) => `'${f}'`).join(', ');
  return [
    'Add-Type -AssemblyName System.Windows.Forms',
    '$b64 = [Console]::In.ReadToEnd().Trim()',
    "$text = if ($b64.Length -gt 0) { [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($b64)) } else { '' }",
    '$data = New-Object System.Windows.Forms.DataObject',
    '$data.SetData([System.Windows.Forms.DataFormats]::UnicodeText, $true, $text)',
    `foreach ($fmt in @(${formatsArray})) {`,
    '  $ms = New-Object System.IO.MemoryStream (,[byte[]](0,0,0,0))',
    '  $data.SetData($fmt, $false, $ms)',
    '}',
    '[System.Windows.Forms.Clipboard]::SetDataObject($data, $true)'
  ].join('\n');
}

function writeClipboardSafe({
  text,
  isSecret = false,
  platform = process.platform,
  clipboardApi,
  spawnFn = spawn,
  timeoutMs = 4000
}) {
  const val = String(text ?? '');

  if (!isSecret || platform !== 'win32') {
    clipboardApi.writeText(val);
    return Promise.resolve({ ok: true, protected: false });
  }

  return new Promise((resolve) => {
    let settled = false;
    const fallback = () => {
      if (settled) return;
      settled = true;
      try { clipboardApi.writeText(val); } catch {}
      resolve({ ok: true, protected: false, fallback: true });
    };

    let child;
    try {
      child = spawnFn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-STA', '-Command', buildWindowsSecretClipboardScript()],
        { windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] }
      );
    } catch {
      return fallback();
    }

    const timer = setTimeout(() => {
      try { child.kill(); } catch {}
      fallback();
    }, Math.max(500, Number(timeoutMs) || 4000));

    child.on('error', () => {
      clearTimeout(timer);
      fallback();
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      if (settled) return;
      if (code === 0) {
        settled = true;
        resolve({ ok: true, protected: true });
      } else {
        fallback();
      }
    });

    try {
      const b64 = Buffer.from(val, 'utf8').toString('base64');
      child.stdin.write(b64);
      child.stdin.end();
    } catch {
      clearTimeout(timer);
      try { child.kill(); } catch {}
      fallback();
    }
  });
}

module.exports = {
  WIN_SECRET_CLIPBOARD_FORMATS,
  buildWindowsSecretClipboardScript,
  writeClipboardSafe
};
