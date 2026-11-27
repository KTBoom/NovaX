const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

// If invoked via plain `node scripts/generate-icon.js`, re-launch inside Electron headless
// so Chromium's native SVG + Canvas engine renders the exact Orbit Prism Cube vector logo.
if (!process.versions.electron) {
  const electronExe = path.join(__dirname, '..', 'node_modules', 'electron', 'dist', 'electron.exe');
  const res = spawnSync(electronExe, [__filename], { stdio: 'inherit' });
  process.exit(res.status ?? 0);
}

const { app, BrowserWindow } = require('electron');

function encodeDib(width, height, rgba) {
  const maskRowBytes = Math.ceil(width / 32) * 4;
  const xorBytes = width * height * 4;
  const andBytes = maskRowBytes * height;
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(width, 4);
  header.writeInt32LE(height * 2, 8);
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(32, 14);
  header.writeUInt32LE(0, 16);
  header.writeUInt32LE(xorBytes + andBytes, 20);

  const xorBuf = Buffer.alloc(xorBytes);
  const andBuf = Buffer.alloc(andBytes);

  for (let y = 0; y < height; y++) {
    const srcY = height - 1 - y;
    for (let x = 0; x < width; x++) {
      const si = (srcY * width + x) * 4;
      const di = (y * width + x) * 4;
      xorBuf[di] = rgba[si + 2];     // B
      xorBuf[di + 1] = rgba[si + 1]; // G
      xorBuf[di + 2] = rgba[si];     // R
      xorBuf[di + 3] = rgba[si + 3]; // A
      if (rgba[si + 3] === 0) {
        const byteIndex = y * maskRowBytes + (x >> 3);
        andBuf[byteIndex] |= (0x80 >> (x & 7));
      }
    }
  }
  return Buffer.concat([header, xorBuf, andBuf]);
}

// Exact A1 Orbit Prism Cube SVG designed for NovaX (framed tightly for crisp Windows taskbar display)
const NOVAX_ORBIT_PRISM_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="3.5 5.5 57.5 53">
  <defs>
    <radialGradient id="novax-logo-glow" cx="50%" cy="50%" r="48%">
      <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.38"/>
      <stop offset="100%" stop-color="#38bdf8" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="novax-logo-top" x1="15%" y1="10%" x2="85%" y2="90%">
      <stop offset="0%" stop-color="#7dd3fc"/>
      <stop offset="100%" stop-color="#0284c7"/>
    </linearGradient>
    <linearGradient id="novax-logo-left" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#2563eb"/>
      <stop offset="100%" stop-color="#172554"/>
    </linearGradient>
    <linearGradient id="novax-logo-right" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#6366f1"/>
      <stop offset="100%" stop-color="#312e81"/>
    </linearGradient>
    <linearGradient id="novax-logo-ring" x1="0%" y1="80%" x2="100%" y2="20%">
      <stop offset="0%" stop-color="#67e8f9"/>
      <stop offset="52%" stop-color="#38bdf8"/>
      <stop offset="100%" stop-color="#a855f7"/>
    </linearGradient>
  </defs>
  <circle cx="32" cy="32" r="26" fill="url(#novax-logo-glow)"/>
  <path d="M8.5 41.5 C4.2 31.2, 16.5 14.2, 35.8 11.4 C50.2 9.3, 59.5 15.6, 56.2 24.4"
        fill="none" stroke="url(#novax-logo-ring)" stroke-width="2.3" stroke-linecap="round" opacity="0.58"/>
  <g stroke-linejoin="round">
    <polygon points="32,11.5 50,21.9 32,32.3 14,21.9" fill="url(#novax-logo-top)" stroke="#60a5fa" stroke-width="1.0"/>
    <polygon points="14,21.9 32,32.3 32,53.1 14,42.7" fill="url(#novax-logo-left)" stroke="#60a5fa" stroke-width="1.0"/>
    <polygon points="50,21.9 32,32.3 32,53.1 50,42.7" fill="url(#novax-logo-right)" stroke="#60a5fa" stroke-width="1.0"/>
    <polyline points="14.6,22.2 32,32.3 49.4,22.2" fill="none" stroke="#e0f2fe" stroke-width="1.4" stroke-linecap="round" opacity="0.8"/>
    <line x1="32" y1="32.3" x2="32" y2="52.4" stroke="#e0f2fe" stroke-width="1.15" opacity="0.45"/>
  </g>
  <polygon points="32,15.6 43.2,22 32,28.4 20.8,22" fill="#e0f2fe" fill-opacity="0.16"/>
  <path d="M18.0 30.6 L24.6 35.4 L18.0 39.3" fill="none" stroke="#ffffff" stroke-width="2.9" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M25.2 41.2 L29.8 43.8" fill="none" stroke="#67e8f9" stroke-width="2.9" stroke-linecap="round"/>
  <path d="M36.8 34.8 L45.2 40.6 M45.2 31.8 L36.8 43.4" fill="none" stroke="#e0e7ff" stroke-width="2.5" stroke-linecap="round" opacity="0.95"/>
  <path d="M56.2 24.4 C59.4 33.8, 46.2 49.6, 27.6 52.6 C15.2 54.6, 10.2 48.2, 8.5 41.5"
        fill="none" stroke="url(#novax-logo-ring)" stroke-width="2.8" stroke-linecap="round"/>
  <circle cx="51.5" cy="14.5" r="5.5" fill="#7dd3fc" opacity="0.28"/>
  <path d="M51.5 8.0 L53.0 13.0 L58.0 14.5 L53.0 16.0 L51.5 21.0 L50.0 16.0 L45.0 14.5 L50.0 13.0 Z" fill="#ffffff"/>
  <circle cx="11.2" cy="44.2" r="4.4" fill="#67e8f9" opacity="0.32"/>
  <circle cx="11.2" cy="44.2" r="2.5" fill="#67e8f9"/>
</svg>`;

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 512,
    height: 512,
    show: false,
    webPreferences: { offscreen: true }
  });

  const html = `<!doctype html><html><body style="margin:0;background:transparent">
  <script>
    window.renderAllSizes = async (svgText, sizes) => {
      const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const img = new Image();
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = reject;
        img.src = url;
      });

      // Master 1024x1024 supersampled render
      let prevCanvas = document.createElement('canvas');
      prevCanvas.width = 1024;
      prevCanvas.height = 1024;
      const mctx = prevCanvas.getContext('2d');
      mctx.imageSmoothingEnabled = true;
      mctx.imageSmoothingQuality = 'high';
      mctx.drawImage(img, 0, 0, 1024, 1024);

      const stepDownTo = (srcCanvas, targetSize) => {
        let cur = srcCanvas;
        while (cur.width / 2 >= targetSize) {
          const half = Math.floor(cur.width / 2);
          const next = document.createElement('canvas');
          next.width = half;
          next.height = half;
          const nctx = next.getContext('2d');
          nctx.imageSmoothingEnabled = true;
          nctx.imageSmoothingQuality = 'high';
          nctx.drawImage(cur, 0, 0, half, half);
          cur = next;
        }
        if (cur.width !== targetSize) {
          const out = document.createElement('canvas');
          out.width = targetSize;
          out.height = targetSize;
          const octx = out.getContext('2d');
          octx.imageSmoothingEnabled = true;
          octx.imageSmoothingQuality = 'high';
          octx.drawImage(cur, 0, 0, targetSize, targetSize);
          cur = out;
        }
        return cur;
      };

      const results = [];
      for (const sz of sizes) {
        const c = stepDownTo(prevCanvas, sz);
        const pngDataUrl = c.toDataURL('image/png');
        const imgData = c.getContext('2d').getImageData(0, 0, sz, sz);
        results.push({
          size: sz,
          pngB64: pngDataUrl.split(',')[1],
          rgbaB64: Buffer ? '' : btoa(String.fromCharCode(...imgData.data))
        });
      }
      return results;
    };
  </script></body></html>`;

  await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);

  // Use safe chunked base64 conversion inside renderer for large RGBA buffers
  const rendered = await win.webContents.executeJavaScript(`(async () => {
    const svgText = ${JSON.stringify(NOVAX_ORBIT_PRISM_SVG)};
    const sizes = [256, 128, 64, 48, 32, 24, 16];
    const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });

    const master = document.createElement('canvas');
    master.width = 1024;
    master.height = 1024;
    const mctx = master.getContext('2d');
    mctx.imageSmoothingEnabled = true;
    mctx.imageSmoothingQuality = 'high';
    mctx.drawImage(img, 0, 0, 1024, 1024);

    const stepDownTo = (srcCanvas, targetSize) => {
      let cur = srcCanvas;
      while (cur.width / 2 >= targetSize) {
        const half = Math.floor(cur.width / 2);
        const next = document.createElement('canvas');
        next.width = half;
        next.height = half;
        const nctx = next.getContext('2d');
        nctx.imageSmoothingEnabled = true;
        nctx.imageSmoothingQuality = 'high';
        nctx.drawImage(cur, 0, 0, half, half);
        cur = next;
      }
      if (cur.width !== targetSize) {
        const out = document.createElement('canvas');
        out.width = targetSize;
        out.height = targetSize;
        const octx = out.getContext('2d');
        octx.imageSmoothingEnabled = true;
        octx.imageSmoothingQuality = 'high';
        octx.drawImage(cur, 0, 0, targetSize, targetSize);
        cur = out;
      }
      return cur;
    };

    const toB64 = (u8) => {
      let bin = '';
      const chunk = 0x8000;
      for (let i = 0; i < u8.length; i += chunk) {
        bin += String.fromCharCode.apply(null, u8.subarray(i, i + chunk));
      }
      return btoa(bin);
    };

    return sizes.map((sz) => {
      const c = stepDownTo(master, sz);
      const pngB64 = c.toDataURL('image/png').split(',')[1];
      const raw = c.getContext('2d').getImageData(0, 0, sz, sz).data;
      return { size: sz, pngB64, rgbaB64: toB64(raw) };
    });
  })()`);

  const images = rendered.map((item) => {
    const pngBuf = Buffer.from(item.pngB64, 'base64');
    const rgbaBuf = Buffer.from(item.rgbaB64, 'base64');
    // Standard Windows ICO: PNG-compressed for 256x256, 32-bit ARGB DIB for <=128x128 for universal Win32 WM_SETICON support
    const data = item.size >= 256 ? pngBuf : encodeDib(item.size, item.size, rgbaBuf);
    return { size: item.size, data, pngBuf };
  });

  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);

  const dirEntries = Buffer.alloc(16 * images.length);
  let offset = 6 + 16 * images.length;
  images.forEach((img, idx) => {
    const pos = idx * 16;
    dirEntries[pos] = img.size >= 256 ? 0 : img.size;
    dirEntries[pos + 1] = img.size >= 256 ? 0 : img.size;
    dirEntries[pos + 2] = 0;
    dirEntries[pos + 3] = 0;
    dirEntries.writeUInt16LE(1, pos + 4);
    dirEntries.writeUInt16LE(32, pos + 6);
    dirEntries.writeUInt32LE(img.data.length, pos + 8);
    dirEntries.writeUInt32LE(offset, pos + 12);
    offset += img.data.length;
  });

  const icoBuf = Buffer.concat([header, dirEntries, ...images.map((i) => i.data)]);
  const buildDir = path.join(__dirname, '..', 'build');
  const srcDir = path.join(__dirname, '..', 'src');
  fs.mkdirSync(buildDir, { recursive: true });
  fs.writeFileSync(path.join(buildDir, 'icon.ico'), icoBuf);
  fs.writeFileSync(path.join(buildDir, 'icon.png'), images[0].pngBuf);
  fs.writeFileSync(path.join(srcDir, 'icon.ico'), icoBuf);
  fs.writeFileSync(path.join(srcDir, 'icon.png'), images[0].pngBuf);
  console.log('Generated Orbit Prism Cube build/icon.ico, build/icon.png, src/icon.ico, and src/icon.png.');
  app.exit(0);
});
