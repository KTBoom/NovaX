(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.NovaXHighlight = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MAX_CHUNK_HIGHLIGHT_BYTES = 65536;
  const MAX_MATCHES_PER_LINE = 500;
  const MAX_ESC_CARRY_LEN = 64;

  // Matches complete ANSI sequences:
  // 1) CSI: ESC [ params intermediates final
  // 2) OSC: ESC ] ... (BEL or ST)
  // 3) DCS / SOS / PM / APC: ESC [PX^_] ... ST
  // 4) 2-char ESC sequences (e.g. ESC c, ESC 7, ESC =, ESC ( B)
  const ANSI_TOKEN_RE = /(\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[PX^_][^\x1b]*\x1b\\|\x1b[()#%][0-9A-Za-z]|\x1b[@-Z\\-_])/g;

  // Detects trailing incomplete ANSI escape at end of chunk
  const TRAILING_INCOMPLETE_ESC_RE = /(\x1b(?:\[[0-?]*[ -/]*|\][^\x07\x1b]*|[PX^_][^\x1b]*|[()#%]?))$/;

  const PREVIEW_SAMPLES = {
    ciscoBrief: [
      'Core-SW01# show ip interface brief',
      'Interface              IP-Address      OK? Method Status                Protocol',
      'GigabitEthernet0/1     10.20.30.1      YES NVRAM  up                    up',
      'GigabitEthernet0/2     10.20.30.2      YES NVRAM  administratively down down',
      'GigabitEthernet0/3     unassigned      YES unset  down (err-disabled)   down',
      'Port-channel1          172.16.10.1     YES manual up                    up',
      'Vlan100                192.168.100.1   YES NVRAM  up                    up',
      'MAC: a4:5e:60:c1:8b:2f  Cisco-MAC: 001b.4411.3ab7  BGP: established',
      'access-list 101 permit ip 10.20.30.0 0.0.0.255 any (hitcnt=42)',
      'access-list 101 deny ip any any (hitcnt=7)'
    ].join('\n'),
    ciscoSyslog: [
      'Core-SW01# show logging | last 6',
      '%LINK-3-UPDOWN: Interface GigabitEthernet0/2, changed state to down',
      '%LINEPROTO-5-UPDOWN: Line protocol on Interface GigabitEthernet0/1, changed state to up',
      '%ERRDISABLE-4-ERR_DISABLE: bpduguard error detected on Gi0/3, putting Gi0/3 in err-disabled state',
      '%SYS-5-CONFIG_I: Configured from console by admin on vty0 (10.10.1.50)',
      'Building configuration... [OK]',
      'Proceed with reload? [confirm]'
    ].join('\n'),
    linuxLog: [
      '2026-12-12 15:10:01 [INFO] systemd: Started OpenSSH server daemon on 192.168.1.10:22',
      '2026-12-12 15:10:04 [OK] nginx: Health check SUCCESS (200 OK)',
      '2026-12-12 15:10:09 [WARN] kernel: eth0 link speed degraded, retrying...',
      '2026-12-12 15:10:12 [ERROR] sshd: Failed password for invalid user root from 203.0.113.45',
      '2026-12-12 15:10:15 [CRITICAL] postgres: FATAL connection refused on 127.0.0.1:5432',
      '2026-12-12 15:10:18 [INFO] backup: Snapshot completed, status=CONNECTED'
    ].join('\n')
  };

  function makeId(prefix) {
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  }

  function normalizeHexColor(val, fallback = '') {
    if (!val || typeof val !== 'string') return fallback;
    const s = val.trim();
    if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toLowerCase();
    if (/^#[0-9a-fA-F]{3}$/.test(s)) {
      const r = s[1], g = s[2], b = s[3];
      return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
    }
    return fallback;
  }

  function hexToRgbTuple(hex) {
    const clean = normalizeHexColor(hex, '');
    if (!clean) return null;
    return [
      parseInt(clean.slice(1, 3), 16),
      parseInt(clean.slice(3, 5), 16),
      parseInt(clean.slice(5, 7), 16)
    ];
  }

  function bgrHexToRgbHex(bgr8) {
    const raw = String(bgr8 || '').trim().replace(/^0x/i, '').padStart(8, '0').slice(-8);
    if (!/^[0-9a-fA-F]{8}$/.test(raw)) return '#ffffff';
    const b = raw.slice(2, 4);
    const g = raw.slice(4, 6);
    const r = raw.slice(6, 8);
    return `#${r}${g}${b}`.toLowerCase();
  }

  function rgbHexToBgrHex(rgbHex) {
    const clean = normalizeHexColor(rgbHex, '#ffffff');
    const r = clean.slice(1, 3).toUpperCase();
    const g = clean.slice(3, 5).toUpperCase();
    const b = clean.slice(5, 7).toUpperCase();
    return `00${b}${g}${r}`;
  }

  function escapeRegexLiteral(str) {
    return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function normalizeRule(raw, idx = 0) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const isSection = Boolean(src.isSection);
    return {
      id: typeof src.id === 'string' && src.id.trim() ? src.id.trim() : `r-${idx + 1}-${Math.random().toString(36).slice(2, 6)}`,
      enabled: isSection ? false : src.enabled !== false,
      isSection,
      label: typeof src.label === 'string' ? src.label : '',
      pattern: typeof src.pattern === 'string' ? src.pattern : '',
      isRegex: src.isRegex !== false,
      caseInsensitive: src.caseInsensitive !== false,
      fg: normalizeHexColor(src.fg, isSection ? '#94a3b8' : '#38bdf8'),
      bg: normalizeHexColor(src.bg, ''),
      bold: Boolean(src.bold)
    };
  }

  function normalizeRuleSet(raw, idx = 0) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const rules = Array.isArray(src.rules) ? src.rules.map((r, i) => normalizeRule(r, i)) : [];
    return {
      id: typeof src.id === 'string' && src.id.trim() ? src.id.trim() : makeId(`hlset-${idx + 1}`),
      name: typeof src.name === 'string' && src.name.trim() ? src.name.trim() : `Rule Set ${idx + 1}`,
      builtin: Boolean(src.builtin),
      rules
    };
  }

  function getBuiltinRuleSets() {
    return [
      {
        id: 'builtin-network-cisco',
        name: 'Network / Cisco',
        builtin: true,
        rules: [
          {
            id: 'nc-sec-status',
            enabled: false,
            isSection: true,
            label: 'Status & Errors',
            pattern: '[*]Status_&_Errors',
            isRegex: false,
            caseInsensitive: true,
            fg: '#94a3b8',
            bg: '',
            bold: false
          },
          {
            id: 'nc-bad-states',
            enabled: true,
            isSection: false,
            label: 'Down / Denied / Err-disabled',
            pattern: '\\b(administratively\\s+down|err-disabled|err_disable|up->down|denied|deny|shutdown|down|failed|fail|invalid|error)\\b|\\[confirm\\]',
            isRegex: true,
            caseInsensitive: true,
            fg: '#ff4d4f',
            bg: '',
            bold: true
          },
          {
            id: 'nc-good-states',
            enabled: true,
            isSection: false,
            label: 'Up / Established / Permit',
            pattern: '\\b(down->up|established|connected|permit|enabled|up|running|success)\\b|\\[OK\\]',
            isRegex: true,
            caseInsensitive: true,
            fg: '#32cd32',
            bg: '',
            bold: true
          },
          {
            id: 'nc-sec-net',
            enabled: false,
            isSection: true,
            label: 'Interfaces, IP & MAC',
            pattern: '[*]Interfaces,_IP_&_MAC',
            isRegex: false,
            caseInsensitive: true,
            fg: '#94a3b8',
            bg: '',
            bold: false
          },
          {
            id: 'nc-prompt-enable',
            enabled: true,
            isSection: false,
            label: 'Enable Prompt (#)',
            pattern: '^[\\w.-]+(?:\\([^)]+\\))?#',
            isRegex: true,
            caseInsensitive: false,
            fg: '#00ffff',
            bg: '',
            bold: true
          },
          {
            id: 'nc-interfaces',
            enabled: true,
            isSection: false,
            label: 'Interfaces & VLANs',
            pattern: '\\b(?:(?:Gigabit|Fast|TenGigabit|TwentyFiveGigE|FortyGigabit|HundredGigE|Ethernet)[0-9]+(?:[/.:][0-9]+)*|(?:Gi|Fa|Te|Et|Po|Vl|Lo|Tu|Se)[0-9]+(?:[/.:][0-9]+)*|(?:Port-channel|Loopback|Tunnel|Vlan|Serial|Mgmt)[0-9]+)\\b',
            isRegex: true,
            caseInsensitive: true,
            fg: '#38bdf8',
            bg: '',
            bold: false
          },
          {
            id: 'nc-ipv4',
            enabled: true,
            isSection: false,
            label: 'IPv4 / CIDR / Port',
            pattern: '\\b(?:\\d{1,3}\\.){3}\\d{1,3}(?:/\\d{1,2}|:\\d{1,5})?\\b',
            isRegex: true,
            caseInsensitive: false,
            fg: '#60a5fa',
            bg: '',
            bold: false
          },
          {
            id: 'nc-mac',
            enabled: true,
            isSection: false,
            label: 'MAC Address',
            pattern: '\\b(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}\\b|\\b[0-9a-f]{4}\\.[0-9a-f]{4}\\.[0-9a-f]{4}\\b',
            isRegex: true,
            caseInsensitive: true,
            fg: '#ffd700',
            bg: '',
            bold: false
          },
          {
            id: 'nc-syslog',
            enabled: true,
            isSection: false,
            label: 'Cisco Syslog Tag',
            pattern: '%[A-Z0-9_]+-[0-7]-[A-Z0-9_]+:',
            isRegex: true,
            caseInsensitive: false,
            fg: '#ffa500',
            bg: '',
            bold: true
          }
        ]
      },
      {
        id: 'builtin-linux-logs',
        name: 'Linux / Logs',
        builtin: true,
        rules: [
          {
            id: 'll-sec-sev',
            enabled: false,
            isSection: true,
            label: 'Log Severity',
            pattern: '[*]Log_Severity',
            isRegex: false,
            caseInsensitive: true,
            fg: '#94a3b8',
            bg: '',
            bold: false
          },
          {
            id: 'll-error',
            enabled: true,
            isSection: false,
            label: 'Errors / Critical / Fatal',
            pattern: '\\b(CRITICAL|FATAL|ERROR|ERR|FAILED|FAIL|PANIC|DENIED|REFUSED|EXCEPTION)\\b',
            isRegex: true,
            caseInsensitive: true,
            fg: '#ff4d4f',
            bg: '',
            bold: true
          },
          {
            id: 'll-warn',
            enabled: true,
            isSection: false,
            label: 'Warnings',
            pattern: '\\b(WARNING|WARN|DEGRADED|TIMEOUT|RETRYING)\\b',
            isRegex: true,
            caseInsensitive: true,
            fg: '#facc15',
            bg: '',
            bold: true
          },
          {
            id: 'll-ok',
            enabled: true,
            isSection: false,
            label: 'OK / Success / Connected',
            pattern: '\\b(SUCCESS|CONNECTED|STARTED|COMPLETED|ACTIVE|ONLINE|OK)\\b',
            isRegex: true,
            caseInsensitive: true,
            fg: '#4ade80',
            bg: '',
            bold: true
          },
          {
            id: 'll-info',
            enabled: true,
            isSection: false,
            label: 'Info / Notice',
            pattern: '\\b(INFO|NOTICE|DEBUG)\\b',
            isRegex: true,
            caseInsensitive: true,
            fg: '#38bdf8',
            bg: '',
            bold: false
          },
          {
            id: 'll-ip',
            enabled: true,
            isSection: false,
            label: 'IPv4 Address',
            pattern: '\\b(?:\\d{1,3}\\.){3}\\d{1,3}(?::\\d{1,5})?\\b',
            isRegex: true,
            caseInsensitive: false,
            fg: '#a78bfa',
            bg: '',
            bold: false
          },
          {
            id: 'll-timestamp',
            enabled: true,
            isSection: false,
            label: 'Timestamp',
            pattern: '\\b\\d{4}-\\d{2}-\\d{2}[ T]\\d{2}:\\d{2}:\\d{2}\\b',
            isRegex: true,
            caseInsensitive: false,
            fg: '#94a3b8',
            bg: '',
            bold: false
          }
        ]
      }
    ].map((s, i) => normalizeRuleSet(s, i));
  }

  function normalizeRuleSets(rawList) {
    if (!Array.isArray(rawList) || rawList.length === 0) {
      return getBuiltinRuleSets();
    }
    const seen = new Set();
    const out = [];
    rawList.forEach((item, idx) => {
      const norm = normalizeRuleSet(item, idx);
      if (seen.has(norm.id)) norm.id = makeId(`hlset-${idx + 1}`);
      seen.add(norm.id);
      out.push(norm);
    });
    return out;
  }

  function parseSecureCrtKeywordIni(content, fallbackName = 'Imported Set') {
    const text = String(content || '');
    const lines = text.split(/\r?\n/);
    let matchCase = false;
    let inListV2 = false;
    const rules = [];

    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (!trimmed) continue;

      const mcMatch = trimmed.match(/^D:"Match Case"=([0-9a-fA-F]+)$/);
      if (mcMatch) {
        matchCase = parseInt(mcMatch[1], 16) !== 0;
        continue;
      }

      if (/^Z:"Keyword List V2"=/i.test(trimmed)) {
        inListV2 = true;
        continue;
      }

      if (/^[A-Z]:"/.test(trimmed)) {
        inListV2 = false;
        continue;
      }

      if (!inListV2) continue;

      // Format:  "pattern",00BBGGRR,00000001
      const entryMatch = trimmed.match(/^"(.*)",([0-9a-fA-F]{6,8}),([0-9a-fA-F]{1,8})$/);
      if (!entryMatch) continue;

      const pattern = entryMatch[1].replace(/""/g, '"');
      const fg = bgrHexToRgbHex(entryMatch[2]);
      const flags = parseInt(entryMatch[3], 16);
      const isRegex = (flags & 1) !== 0;
      const isSection = /^\[\*\]/.test(pattern);
      const isDefaultColorTrick = !isRegex && /setasregextosetdefaultcolor/i.test(pattern);

      if (isSection) {
        const cleanTitle = pattern.replace(/^\[\*\]/, '').replace(/_/g, ' ').trim() || 'Section';
        rules.push(normalizeRule({
          id: makeId('sec'),
          isSection: true,
          enabled: false,
          label: cleanTitle,
          pattern,
          isRegex: false,
          caseInsensitive: !matchCase,
          fg,
          bg: '',
          bold: false
        }, rules.length));
      } else {
        rules.push(normalizeRule({
          id: makeId('r'),
          isSection: false,
          enabled: !isDefaultColorTrick,
          label: '',
          pattern,
          isRegex,
          caseInsensitive: !matchCase,
          fg,
          bg: '',
          bold: false
        }, rules.length));
      }
    }

    const cleanName = String(fallbackName || 'Imported Set').replace(/\.(ini|json)$/i, '').trim() || 'Imported Set';
    return normalizeRuleSet({
      id: makeId('hlset'),
      name: cleanName,
      builtin: false,
      rules
    });
  }

  function serializeSecureCrtKeywordIni(ruleSet) {
    const set = normalizeRuleSet(ruleSet);
    const activeRules = set.rules.filter((r) => !r.isSection);
    const anyCaseSensitive = activeRules.length > 0 && activeRules.every((r) => !r.caseInsensitive);
    const matchCaseHex = anyCaseSensitive ? '00000001' : '00000000';
    const entries = set.rules.map((r) => {
      const bgr = rgbHexToBgrHex(r.fg || '#ffffff');
      if (r.isSection) {
        const secPat = (r.pattern && /^\[\*\]/.test(r.pattern))
          ? r.pattern
          : `[*]${(r.label || 'Section').trim().replace(/\s+/g, '_')}`;
        return ` "${secPat.replace(/"/g, '""')}",${bgr},00000001`;
      }
      const flags = r.isRegex ? '00000001' : '00000000';
      return ` "${String(r.pattern || '').replace(/"/g, '""')}",${bgr},${flags}`;
    });
    const countHex = entries.length.toString(16).padStart(8, '0');
    return [
      'S:"Keyword List"=',
      `D:"Match Case"=${matchCaseHex}`,
      `Z:"Keyword List V2"=${countHex}`,
      ...entries,
      ''
    ].join('\r\n');
  }

  function parseHighlightImport(content, fileName = '') {
    const raw = String(content || '');
    const ext = String(fileName || '').toLowerCase().endsWith('.json') ? '.json' : '.ini';

    if (ext === '.json' || raw.trim().startsWith('{') || raw.trim().startsWith('[')) {
      try {
        const parsed = JSON.parse(raw);
        let list = [];
        if (Array.isArray(parsed)) list = parsed;
        else if (parsed && Array.isArray(parsed.ruleSets)) list = parsed.ruleSets;
        else if (parsed && Array.isArray(parsed.rules)) list = [parsed];
        else return { ok: false, error: 'Unsupported JSON format for NovaX Highlight Rules.' };

        const normalized = list.map((s, i) => {
          const n = normalizeRuleSet(s, i);
          n.id = makeId('hlset');
          n.builtin = false;
          return n;
        });
        if (!normalized.length) return { ok: false, error: 'No rule sets found in JSON file.' };
        return { ok: true, ruleSets: normalized };
      } catch (err) {
        return { ok: false, error: `Invalid JSON: ${err.message}` };
      }
    }

    if (/Z:"Keyword List V2"=/i.test(raw)) {
      const set = parseSecureCrtKeywordIni(raw, fileName || 'SecureCRT Import');
      if (!set.rules.length) {
        return { ok: false, error: 'No keyword entries found under Z:"Keyword List V2".' };
      }
      return { ok: true, ruleSets: [set] };
    }

    return { ok: false, error: 'Unrecognized file format. Expected SecureCRT Keyword List V2 (.ini) or NovaX (.json).' };
  }

  function buildAnsiCodes(rule) {
    const startParts = [];
    const endParts = [];
    if (rule.bold) {
      startParts.push('1');
      endParts.push('22');
    }
    const fgRgb = hexToRgbTuple(rule.fg);
    if (fgRgb) {
      startParts.push(`38;2;${fgRgb[0]};${fgRgb[1]};${fgRgb[2]}`);
      endParts.push('39');
    }
    const bgRgb = hexToRgbTuple(rule.bg);
    if (bgRgb) {
      startParts.push(`48;2;${bgRgb[0]};${bgRgb[1]};${bgRgb[2]}`);
      endParts.push('49');
    }
    if (!startParts.length) return { ansiStart: '', ansiEnd: '' };
    // Put fg/bg reset before 22 for clean canonical order
    const orderedEnd = [];
    if (fgRgb) orderedEnd.push('39');
    if (bgRgb) orderedEnd.push('49');
    if (rule.bold) orderedEnd.push('22');
    return {
      ansiStart: `\x1b[${startParts.join(';')}m`,
      ansiEnd: `\x1b[${orderedEnd.join(';')}m`
    };
  }

  function compileRuleSet(ruleSet) {
    const set = normalizeRuleSet(ruleSet);
    const compiledRules = [];
    const errorsByRuleId = {};

    for (const rule of set.rules) {
      if (rule.isSection || !rule.enabled || !rule.pattern) continue;
      const source = rule.isRegex ? rule.pattern : escapeRegexLiteral(rule.pattern);
      const flags = rule.caseInsensitive ? 'gi' : 'g';
      try {
        const regex = new RegExp(source, flags);
        const { ansiStart, ansiEnd } = buildAnsiCodes(rule);
        if (!ansiStart) continue;
        compiledRules.push({ rule, regex, ansiStart, ansiEnd });
      } catch (err) {
        errorsByRuleId[rule.id] = err && err.message ? err.message : 'Invalid regular expression';
      }
    }

    return {
      id: set.id,
      name: set.name,
      rules: compiledRules,
      errorsByRuleId
    };
  }

  function createStreamState() {
    return {
      inAltScreen: false,
      activeFg: false,
      activeBg: false,
      escCarry: ''
    };
  }

  function updateStateForAnsiToken(token, state) {
    if (!state || !token || token.charCodeAt(0) !== 0x1b) return;
    if (token.charCodeAt(1) !== 0x5b) return; // Only CSI sequences alter AltScreen / SGR

    const finalChar = token.charAt(token.length - 1);
    const paramsStr = token.slice(2, -1);

    // DEC Private Mode Set / Reset (Alternate Screen Buffer)
    if (paramsStr.startsWith('?') && (finalChar === 'h' || finalChar === 'l')) {
      const codes = paramsStr.slice(1).split(';');
      for (const c of codes) {
        if (c === '1049' || c === '1047' || c === '47') {
          state.inAltScreen = finalChar === 'h';
          if (state.inAltScreen) {
            state.activeFg = false;
            state.activeBg = false;
          }
        }
      }
      return;
    }

    // SGR color tracking
    if (finalChar === 'm') {
      if (!paramsStr) {
        state.activeFg = false;
        state.activeBg = false;
        return;
      }
      const parts = paramsStr.split(';');
      for (let i = 0; i < parts.length; i++) {
        const n = parts[i] === '' ? 0 : parseInt(parts[i], 10);
        if (Number.isNaN(n)) continue;
        if (n === 0) {
          state.activeFg = false;
          state.activeBg = false;
        } else if (n === 39) {
          state.activeFg = false;
        } else if (n === 49) {
          state.activeBg = false;
        } else if ((n >= 30 && n <= 37) || (n >= 90 && n <= 97)) {
          state.activeFg = true;
        } else if ((n >= 40 && n <= 47) || (n >= 100 && n <= 107)) {
          state.activeBg = true;
        } else if (n === 38) {
          state.activeFg = true;
          const mode = parseInt(parts[i + 1], 10);
          if (mode === 5) i += 2;
          else if (mode === 2) i += 4;
        } else if (n === 48) {
          state.activeBg = true;
          const mode = parseInt(parts[i + 1], 10);
          if (mode === 5) i += 2;
          else if (mode === 2) i += 4;
        }
      }
    }
  }

  function collectLineSpans(line, compiledRules) {
    if (!line || !compiledRules.length) return [];
    const spans = [];

    for (let rIdx = 0; rIdx < compiledRules.length; rIdx++) {
      if (spans.length >= MAX_MATCHES_PER_LINE) break;
      const entry = compiledRules[rIdx];
      const re = entry.regex;
      re.lastIndex = 0;
      let match;
      let iter = 0;

      while ((match = re.exec(line)) !== null) {
        if (++iter > MAX_MATCHES_PER_LINE) break;
        const mText = match[0];
        if (!mText || mText.length === 0) {
          re.lastIndex++;
          if (re.lastIndex > line.length) break;
          continue;
        }
        const start = match.index;
        const end = start + mText.length;

        // First-match-wins: skip if overlapping any higher-priority or earlier claimed span
        let overlaps = false;
        for (let i = 0; i < spans.length; i++) {
          if (start < spans[i].end && end > spans[i].start) {
            overlaps = true;
            break;
          }
        }
        if (!overlaps) {
          spans.push({ start, end, entry });
          if (spans.length >= MAX_MATCHES_PER_LINE) break;
        }
      }
    }

    if (spans.length > 1) {
      spans.sort((a, b) => a.start - b.start);
    }
    return spans;
  }

  function highlightPlainSegment(segment, compiledRules) {
    if (!segment || segment.length > MAX_CHUNK_HIGHLIGHT_BYTES || !compiledRules.length) {
      return segment;
    }
    const parts = segment.split(/(\r?\n)/);
    let changed = false;

    for (let i = 0; i < parts.length; i += 2) {
      const line = parts[i];
      if (!line) continue;
      const spans = collectLineSpans(line, compiledRules);
      if (!spans.length) continue;

      changed = true;
      let out = '';
      let cursor = 0;
      for (let s = 0; s < spans.length; s++) {
        const sp = spans[s];
        if (sp.start > cursor) out += line.slice(cursor, sp.start);
        out += sp.entry.ansiStart + line.slice(sp.start, sp.end) + sp.entry.ansiEnd;
        cursor = sp.end;
      }
      if (cursor < line.length) out += line.slice(cursor);
      parts[i] = out;
    }

    return changed ? parts.join('') : segment;
  }

  function highlightChunk(chunk, compiledSet, streamState) {
    if (typeof chunk !== 'string' || !chunk.length) return chunk;
    const st = streamState || createStreamState();

    // Prepend any incomplete ANSI escape carried from previous chunk
    let data = st.escCarry ? st.escCarry + chunk : chunk;
    st.escCarry = '';

    // Hold trailing incomplete ESC sequence for next chunk (up to MAX_ESC_CARRY_LEN)
    const lastEsc = data.lastIndexOf('\x1b');
    if (lastEsc !== -1 && data.length - lastEsc <= MAX_ESC_CARRY_LEN) {
      const tail = data.slice(lastEsc);
      if (TRAILING_INCOMPLETE_ESC_RE.test(tail)) {
        st.escCarry = tail;
        data = data.slice(0, lastEsc);
        if (!data.length) return '';
      }
    }

    const rules = compiledSet && Array.isArray(compiledSet.rules) ? compiledSet.rules : [];

    // Fast path: no ANSI in chunk
    if (!data.includes('\x1b')) {
      if (!rules.length || st.inAltScreen || st.activeFg || st.activeBg || data.length > MAX_CHUNK_HIGHLIGHT_BYTES) {
        return data;
      }
      return highlightPlainSegment(data, rules);
    }

    // ANSI-aware segment scan
    ANSI_TOKEN_RE.lastIndex = 0;
    let out = '';
    let lastIndex = 0;
    let match;

    while ((match = ANSI_TOKEN_RE.exec(data)) !== null) {
      if (match.index > lastIndex) {
        const plain = data.slice(lastIndex, match.index);
        if (rules.length && !st.inAltScreen && !st.activeFg && !st.activeBg) {
          out += highlightPlainSegment(plain, rules);
        } else {
          out += plain;
        }
      }
      const token = match[0];
      updateStateForAnsiToken(token, st);
      out += token;
      lastIndex = ANSI_TOKEN_RE.lastIndex;
    }

    if (lastIndex < data.length) {
      const tailPlain = data.slice(lastIndex);
      if (rules.length && !st.inAltScreen && !st.activeFg && !st.activeBg) {
        out += highlightPlainSegment(tailPlain, rules);
      } else {
        out += tailPlain;
      }
    }

    return out;
  }

  function renderPreviewHtml(text, compiledSet) {
    const raw = String(text ?? '');
    const rules = compiledSet && Array.isArray(compiledSet.rules) ? compiledSet.rules : [];
    const lines = raw.split(/\r?\n/);

    return lines.map((line) => {
      if (!line) return '';
      const spans = collectLineSpans(line, rules);
      if (!spans.length) return escapeHtml(line);
      let html = '';
      let cursor = 0;
      for (const sp of spans) {
        if (sp.start > cursor) html += escapeHtml(line.slice(cursor, sp.start));
        const r = sp.entry.rule;
        const styles = [];
        if (r.fg) styles.push(`color:${r.fg}`);
        if (r.bg) styles.push(`background-color:${r.bg}`);
        if (r.bold) styles.push('font-weight:700');
        html += `<span style="${styles.join(';')}">${escapeHtml(line.slice(sp.start, sp.end))}</span>`;
        cursor = sp.end;
      }
      if (cursor < line.length) html += escapeHtml(line.slice(cursor));
      return html;
    }).join('\n');
  }

  return {
    PREVIEW_SAMPLES,
    getBuiltinRuleSets,
    normalizeRule,
    normalizeRuleSet,
    normalizeRuleSets,
    normalizeHexColor,
    bgrHexToRgbHex,
    rgbHexToBgrHex,
    parseSecureCrtKeywordIni,
    serializeSecureCrtKeywordIni,
    parseHighlightImport,
    compileRuleSet,
    createStreamState,
    highlightChunk,
    renderPreviewHtml
  };
});
