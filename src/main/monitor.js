const fs = require('fs');
const os = require('os');
const { exec } = require('child_process');

let lastNetSample = { rx: 0, tx: 0, ts: Date.now() };
let lastCpuInfo = os.cpus();

function sampleLocalCpuPercent() {
  const current = os.cpus();
  let idleDiff = 0;
  let totalDiff = 0;
  for (let i = 0; i < current.length; i++) {
    const prev = lastCpuInfo[i] || current[i];
    const cur = current[i];
    const prevTotal = Object.values(prev.times).reduce((a, b) => a + b, 0);
    const curTotal = Object.values(cur.times).reduce((a, b) => a + b, 0);
    idleDiff += cur.times.idle - prev.times.idle;
    totalDiff += curTotal - prevTotal;
  }
  lastCpuInfo = current;
  if (totalDiff <= 0) return 8;
  return Math.max(1, Math.min(100, Math.round(((totalDiff - idleDiff) / totalDiff) * 100)));
}

function escMonHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatMobaUptimeShort(totalSeconds) {
  const s = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const days = Math.floor(s / 86400);
  if (days >= 1) return `${days} ${days === 1 ? 'day' : 'days'}`;
  const hours = Math.floor(s / 3600);
  if (hours >= 1) return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  const mins = Math.floor(s / 60);
  if (mins >= 1) return `${mins} min`;
  return `${s} sec`;
}

function formatMobaUptimeTooltip(totalSeconds) {
  const s = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const parts = [];
  if (days > 0) parts.push(`${days} ${days === 1 ? 'day' : 'days'}`);
  if (hours > 0 || days > 0) parts.push(`${hours} ${hours === 1 ? 'hour' : 'hours'}`);
  parts.push(`${mins} min`);
  return `<b>Uptime</b>:  ${parts.join(', ')} (${s} seconds)`;
}

function formatMobaNetSpeed(bytesPerSec) {
  const mbps = (Math.max(0, Number(bytesPerSec) || 0) * 8) / 1000000;
  return `${mbps.toFixed(2)} Mb/s`;
}

function buildMobaRamTooltip({ totalMb, usedMb, availMb, cachedMb, buffersMb }) {
  const rows = [
    ['Total RAM:', totalMb],
    ['Used RAM:', usedMb],
    ['Available RAM:', availMb]
  ];
  if (cachedMb !== undefined && cachedMb !== null) rows.push(['Cached RAM:', cachedMb]);
  if (buffersMb !== undefined && buffersMb !== null) rows.push(['Buffers:', buffersMb]);
  const numWidth = Math.max(...rows.map(([, v]) => String(v).length), 4);
  const lines = rows.map(([label, val]) => {
    const padLabel = label.padEnd(15, ' ');
    const padNum = String(val).padStart(numWidth, ' ');
    return `<b>${padLabel.trimEnd()}</b>${padLabel.slice(padLabel.trimEnd().length)}${padNum} MB`;
  });
  return `<div class="moba-mono-tip">${lines.join('\n')}</div>`;
}

function detectDistroId(osText) {
  const lower = String(osText || '').toLowerCase();
  if (lower.includes('ubun')) return 'ubuntu';
  if (lower.includes('debian')) return 'debian';
  if (lower.includes('red-hat') || lower.includes('redhat') || lower.includes('red hat') || lower.includes('centos') || lower.includes('rocky') || lower.includes('alma') || lower.includes('fedora')) return 'redhat';
  if (lower.includes('suse')) return 'suse';
  if (lower.includes('rasp')) return 'raspberry';
  if (lower.includes('alpine')) return 'alpine';
  if (lower.includes('microsoft') || lower.includes('windows')) return 'windows';
  return 'linux';
}

function pollSshMonitor(entry) {
  return new Promise((resolve) => {
    const script = [
      'echo "===HOST==="; cat /proc/sys/kernel/hostname 2>/dev/null || uname -n',
      'echo "===OS==="; (grep -E "^(ID|PRETTY_NAME)=" /etc/os-release 2>/dev/null; uname -sr) | head -n 6',
      'echo "===CPU==="; head -n 1 /proc/stat 2>/dev/null; grep -m1 "model name" /proc/cpuinfo 2>/dev/null; grep -c "^processor" /proc/cpuinfo 2>/dev/null',
      'echo "===MEM==="; grep -E "^(MemTotal|MemFree|MemAvailable|Buffers|Cached):" /proc/meminfo 2>/dev/null',
      'echo "===NET==="; cat /proc/net/dev 2>/dev/null',
      'echo "===UP==="; cat /proc/uptime 2>/dev/null',
      'echo "===WHO==="; who 2>/dev/null',
      'echo "===DF==="; df -PTk 2>/dev/null || df -Pk 2>/dev/null',
      'echo "===SYS==="; cat /proc/loadavg 2>/dev/null; cat /proc/sys/fs/file-nr 2>/dev/null'
    ].join('; ');

    entry.client.exec(`sh -c '${script}'`, (err, stream) => {
      if (err) return resolve(null);
      let out = '';
      stream.on('data', (d) => { out += d.toString('utf8'); });
      stream.on('close', () => {
        try {
          const sections = {};
          let curSec = '';
          for (const rawLine of out.split(/\r?\n/)) {
            const m = rawLine.match(/^===([A-Z]+)===$/);
            if (m) {
              curSec = m[1];
              sections[curSec] = [];
            } else if (curSec) {
              sections[curSec].push(rawLine);
            }
          }

          // 1. Hostname & OS Distro
          const hostname = (sections.HOST?.[0] || '').trim() || entry.config.host || 'remote';
          const osLines = (sections.OS || []).map((l) => l.trim()).filter(Boolean);
          let prettyOs = '';
          let kernelVer = '';
          for (const l of osLines) {
            if (l.startsWith('PRETTY_NAME=')) {
              prettyOs = l.slice(12).replace(/^["']|["']$/g, '').trim();
            } else if (!l.startsWith('ID=')) {
              kernelVer = l;
            }
          }
          const distro = detectDistroId(osLines.join(' '));
          const verLabel = prettyOs && kernelVer ? `${prettyOs} (${kernelVer})` : (prettyOs || kernelVer || 'Linux');
          const hostTooltip = `<b>Hostname</b>: ${escMonHtml(hostname)}<br><b>Version</b>:  ${escMonHtml(verLabel)}`;

          // 2. CPU (/proc/stat real delta)
          const cpuLines = (sections.CPU || []).map((l) => l.trim()).filter(Boolean);
          let cpuPct = 0;
          let cpuModel = '';
          let cpuCores = '';
          for (const l of cpuLines) {
            if (l.startsWith('cpu ')) {
              const nums = l.replace(/^cpu\s+/, '').split(/\s+/).map((n) => Number(n) || 0);
              const idleAll = (nums[3] || 0) + (nums[4] || 0);
              const total = nums.slice(0, 8).reduce((a, b) => a + b, 0);
              if (entry.lastCpuStat && total > entry.lastCpuStat.total) {
                const dTotal = total - entry.lastCpuStat.total;
                const dIdle = idleAll - entry.lastCpuStat.idleAll;
                cpuPct = Math.min(100, Math.max(0, Math.round(((dTotal - dIdle) / dTotal) * 100)));
              } else if (total > 0) {
                cpuPct = Math.min(100, Math.max(0, Math.round(((total - idleAll) / total) * 100)));
              }
              entry.lastCpuStat = { idleAll, total };
            } else if (l.toLowerCase().startsWith('model name')) {
              cpuModel = l.split(':').slice(1).join(':').trim();
            } else if (/^\d+$/.test(l)) {
              cpuCores = l;
            }
          }
          const sysLines = (sections.SYS || []).map((l) => l.trim()).filter(Boolean);
          const loadParts = (sysLines[0] || '').split(/\s+/);
          const loadStr = loadParts.length >= 3 ? `${loadParts[0]} ${loadParts[1]} ${loadParts[2]}` : '';
          const procRatio = loadParts[3] || '';
          const fdParts = (sysLines[1] || '').split(/\s+/);
          const fdOpen = fdParts[0] || '';
          const fdMax = fdParts[2] || '';

          let cpuTooltip = `<b>Current CPU load</b>:  ${cpuPct}%`;
          if (cpuModel) cpuTooltip += `<br><b>Processor</b>:         ${escMonHtml(cpuModel)}${cpuCores ? ` (${cpuCores} cores)` : ''}`;
          if (loadStr) cpuTooltip += `<br><b>Load average</b>:      ${escMonHtml(loadStr)}`;

          // 3. RAM (/proc/meminfo exact MB & GB)
          const memMap = {};
          for (const l of sections.MEM || []) {
            const mm = l.match(/^([A-Za-z_]+):\s+(\d+)/);
            if (mm) memMap[mm[1]] = Number(mm[2]) || 0;
          }
          const totalKb = memMap.MemTotal || 1048576;
          const freeKb = memMap.MemFree || 0;
          const buffersKb = memMap.Buffers || 0;
          const cachedKb = memMap.Cached || 0;
          const availKb = memMap.MemAvailable !== undefined ? memMap.MemAvailable : (freeKb + buffersKb + cachedKb);
          const usedKb = Math.max(0, totalKb - availKb);
          const totalMb = Math.round(totalKb / 1024);
          const usedMb = Math.round(usedKb / 1024);
          const availMb = Math.max(0, totalMb - usedMb);
          const cachedMb = Math.round(cachedKb / 1024);
          const buffersMb = Math.round(buffersKb / 1024);
          const ramPct = Math.min(100, Math.round((usedKb / Math.max(1, totalKb)) * 100));
          const ramLabel = `${(usedKb / 1048576).toFixed(2)} GB / ${(totalKb / 1048576).toFixed(2)} GB`;
          const ramTooltip = buildMobaRamTooltip({ totalMb, usedMb, availMb, cachedMb, buffersMb });

          // 4. Network (/proc/net/dev per-tab delta + per-interface tooltip)
          let rxBytes = 0;
          let txBytes = 0;
          const netTipLines = [];
          for (const l of sections.NET || []) {
            const idx = l.indexOf(':');
            if (idx <= 0) continue;
            const iface = l.slice(0, idx).trim();
            if (!iface || iface === 'lo') continue;
            const cols = l.slice(idx + 1).trim().split(/\s+/).map((n) => Number(n) || 0);
            if (cols.length < 12) continue;
            rxBytes += cols[0];
            txBytes += cols[8];
            const inKb = Math.round(cols[0] / 1024);
            const outKb = Math.round(cols[8] / 1024);
            const errs = cols[2] + cols[10];
            const drop = cols[3] + cols[11];
            const padIf = iface.padEnd(8, ' ');
            netTipLines.push(
              `<b>${escMonHtml(padIf)} total in</b> : ${String(inKb).padStart(10, ' ')} kB`,
              `<b>${escMonHtml(padIf)} total out</b>: ${String(outKb).padStart(10, ' ')} kB`,
              `<b>${escMonHtml(padIf)} errors</b>   : ${String(errs).padStart(10, ' ')}`,
              `<b>${escMonHtml(padIf)} dropped</b>  : ${String(drop).padStart(10, ' ')}`
            );
          }
          const now = Date.now();
          let rxRate = 0;
          let txRate = 0;
          if (entry.lastNetStat && now > entry.lastNetStat.ts) {
            const dt = (now - entry.lastNetStat.ts) / 1000;
            rxRate = Math.max(0, (rxBytes - entry.lastNetStat.rxBytes) / dt);
            txRate = Math.max(0, (txBytes - entry.lastNetStat.txBytes) / dt);
          }
          entry.lastNetStat = { rxBytes, txBytes, ts: now };
          const netTooltip = netTipLines.length
            ? `<div class="moba-mono-tip">${netTipLines.join('\n')}</div>`
            : '<b>Network</b>: 0 kB';

          // 5. Uptime (/proc/uptime)
          const upRaw = (sections.UP?.[0] || '').trim().split(/\s+/)[0];
          const uptimeSec = Math.floor(parseFloat(upRaw) || 0);
          const uptimeLabel = formatMobaUptimeShort(uptimeSec);
          const uptimeTooltip = formatMobaUptimeTooltip(uptimeSec);

          // 6. Users (who)
          const whoLines = (sections.WHO || []).filter((l) => l.trim());
          const userCounts = new Map();
          for (const l of whoLines) {
            const u = l.trim().split(/\s+/)[0];
            if (u) userCounts.set(u, (userCounts.get(u) || 0) + 1);
          }
          let usersLabel = entry.config.username || 'root';
          if (userCounts.size > 0) {
            usersLabel = [...userCounts.entries()]
              .map(([u, cnt]) => (cnt > 1 ? `${u} (x${cnt})` : u))
              .join(', ');
          }
          const usersTooltip = `<b>Output of the "who" command</b>:<div class="moba-mono-tip" style="margin-top:4px">${escMonHtml(whoLines.join('\n') || usersLabel)}</div>`;

          // 7. Disks / Partitions (df -PTk)
          const dfRawLines = (sections.DF || []).filter((l) => l.trim());
          const disks = [];
          const keptDfLines = [];
          if (dfRawLines.length > 0) keptDfLines.push(dfRawLines[0]);
          const seenMounts = new Set();
          const skipFs = /^(tmpfs|devtmpfs|squashfs|efivarfs|proc|sysfs|cgroup|overlay|devpts|mqueue|hugetlbfs|fuse\.portal)/i;
          const skipMount = /^(\/run|\/sys|\/proc|\/dev\/|\/snap\/|\/etc\/(resolv\.conf|hostname|hosts|cups|printcap)|\/\.state_mount)/;

          for (let i = 1; i < dfRawLines.length; i++) {
            const line = dfRawLines[i].trim();
            const cols = line.split(/\s+/);
            if (cols.length < 6) continue;
            const hasType = cols.length >= 7 && !cols[1].match(/^\d+$/);
            const fsName = cols[0];
            const fsType = hasType ? cols[1] : '';
            const pctStr = hasType ? cols[5] : cols[4];
            const mount = hasType ? cols.slice(6).join(' ') : cols.slice(5).join(' ');
            if (!mount || seenMounts.has(mount)) continue;
            if (skipFs.test(fsName) || (fsType && skipFs.test(fsType))) continue;
            if (fsName.startsWith('/dev/loop') || fsName.startsWith('/dev/sr') || fsName.startsWith('/dev/scd')) continue;
            if (mount !== '/' && skipMount.test(mount)) continue;
            const pct = parseInt(String(pctStr).replace('%', ''), 10);
            if (Number.isNaN(pct)) continue;
            seenMounts.add(mount);
            keptDfLines.push(dfRawLines[i]);
            disks.push({ mount, pct: Math.min(100, Math.max(0, pct)) });
          }
          disks.sort((a, b) => (a.mount === '/' ? -1 : b.mount === '/' ? 1 : a.mount.localeCompare(b.mount)));
          const disksTooltip = `<b>Output of the "df" command</b>:<div class="moba-mono-tip" style="margin-top:4px">${escMonHtml(keptDfLines.join('\n') || 'N/A')}</div>`;

          resolve({
            isRemote: true,
            distro,
            hostname,
            hostTooltip,
            cpuPct,
            cpuTooltip,
            ramPct,
            ramLabel,
            ramTooltip,
            netUpLabel: formatMobaNetSpeed(txRate),
            netDownLabel: formatMobaNetSpeed(rxRate),
            netTooltip,
            uptimeLabel,
            uptimeTooltip,
            usersLabel,
            usersTooltip,
            disks,
            disksTooltip,
            procLabel: procRatio || '',
            procTooltip: procRatio ? `<b>Number of processes (active/total)</b>:  ${escMonHtml(procRatio)}` : '',
            fdLabel: fdOpen || '',
            fdTooltip: fdOpen ? `<b>Number of opened file descriptors</b>:  ${escMonHtml(fdOpen)}<br><b>Maximum number of file descriptors</b>:  ${escMonHtml(fdMax)}` : ''
          });
        } catch {
          resolve(null);
        }
      });
    });
  });
}

function pollLocalMonitor() {
  const cpuPct = sampleLocalCpuPercent();
  const cpus = os.cpus();
  const cpuModel = cpus[0]?.model ? cpus[0].model.trim() : 'Processor';
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = Math.max(0, totalMem - freeMem);
  const ramPct = Math.round((usedMem / Math.max(1, totalMem)) * 100);
  const totalMb = Math.round(totalMem / 1048576);
  const usedMb = Math.round(usedMem / 1048576);
  const availMb = Math.max(0, totalMb - usedMb);
  const ramLabel = `${(usedMem / (1024 ** 3)).toFixed(2)} GB / ${(totalMem / (1024 ** 3)).toFixed(2)} GB`;
  const ramTooltip = buildMobaRamTooltip({ totalMb, usedMb, availMb });

  const uptimeSec = Math.floor(os.uptime());
  const hostname = os.hostname();
  const username = os.userInfo().username || 'user';

  const disks = [];
  const dfLines = ['Drive      Total       Used      Avail  Use%'];
  for (const letter of ['C', 'D', 'E', 'F', 'G']) {
    const root = `${letter}:\\`;
    try {
      if (fs.existsSync(root) && fs.statfsSync) {
        const st = fs.statfsSync(root);
        const totalBytes = (st.blocks || 0) * (st.bsize || 4096);
        const availBytes = (st.bavail ?? st.bfree ?? 0) * (st.bsize || 4096);
        if (totalBytes > 0) {
          const usedBytes = Math.max(0, totalBytes - availBytes);
          const pct = Math.min(100, Math.max(0, Math.round((usedBytes / totalBytes) * 100)));
          disks.push({ mount: `${letter}:`, pct });
          const totG = `${(totalBytes / (1024 ** 3)).toFixed(1)}G`.padStart(9, ' ');
          const useG = `${(usedBytes / (1024 ** 3)).toFixed(1)}G`.padStart(9, ' ');
          const avlG = `${(availBytes / (1024 ** 3)).toFixed(1)}G`.padStart(9, ' ');
          const pStr = `${pct}%`.padStart(5, ' ');
          dfLines.push(`${(letter + ':\\').padEnd(8, ' ')} ${totG}  ${useG}  ${avlG} ${pStr}`);
        }
      }
    } catch {}
  }

  return new Promise((resolve) => {
    exec('netstat -e', { timeout: 1500 }, (_err, stdout) => {
      let rxRate = 0;
      let txRate = 0;
      let rxBytes = 0;
      let txBytes = 0;
      if (stdout) {
        const bLine = stdout.split(/\r?\n/).find((l) => /^\s*Bytes\s+\d+/i.test(l));
        if (bLine) {
          const nums = bLine.trim().split(/\s+/);
          rxBytes = Number(nums[1]) || 0;
          txBytes = Number(nums[2]) || 0;
          const now = Date.now();
          if (lastNetSample.ts && lastNetSample.rx && now > lastNetSample.ts) {
            const dt = (now - lastNetSample.ts) / 1000;
            rxRate = Math.max(0, (rxBytes - lastNetSample.rx) / dt);
            txRate = Math.max(0, (txBytes - lastNetSample.tx) / dt);
          }
          lastNetSample = { rx: rxBytes, tx: txBytes, ts: now };
        }
      }
      const netTooltip = `<div class="moba-mono-tip"><b>Local     total in</b> : ${String(Math.round(rxBytes / 1024)).padStart(10, ' ')} kB\n<b>Local     total out</b>: ${String(Math.round(txBytes / 1024)).padStart(10, ' ')} kB</div>`;

      resolve({
        isRemote: false,
        distro: 'windows',
        hostname,
        hostTooltip: `<b>Hostname</b>: ${escMonHtml(hostname)}<br><b>Version</b>:  Windows (${escMonHtml(os.release())})`,
        cpuPct,
        cpuTooltip: `<b>Current CPU load</b>:  ${cpuPct}%<br><b>Processor</b>:         ${escMonHtml(cpuModel)} (${cpus.length} cores)`,
        ramPct,
        ramLabel,
        ramTooltip,
        netUpLabel: formatMobaNetSpeed(txRate),
        netDownLabel: formatMobaNetSpeed(rxRate),
        netTooltip,
        uptimeLabel: formatMobaUptimeShort(uptimeSec),
        uptimeTooltip: formatMobaUptimeTooltip(uptimeSec),
        usersLabel: username,
        usersTooltip: `<b>Connected user</b>:<div class="moba-mono-tip" style="margin-top:4px">${escMonHtml(username)} (${escMonHtml(hostname)})</div>`,
        disks,
        disksTooltip: `<b>Local drives usage</b>:<div class="moba-mono-tip" style="margin-top:4px">${escMonHtml(dfLines.join('\n'))}</div>`,
        procLabel: '',
        procTooltip: '',
        fdLabel: '',
        fdTooltip: ''
      });
    });
  });
}

function registerMonitorHandlers(ipcMain, { terminals }) {
  ipcMain.handle('monitor:poll', async (_event, { tabId }) => {
    const entry = terminals.get(tabId);
    if (entry && entry.kind === 'ssh' && entry.client && entry.stream) {
      const sshStats = await pollSshMonitor(entry);
      if (sshStats) return sshStats;
    }
    return pollLocalMonitor();
  });
}

module.exports = {
  registerMonitorHandlers
};
