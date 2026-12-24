const MXTCOLOR_KEYS = [
  'Black', 'BoldBlack', 'Red', 'BoldRed', 'Green', 'BoldGreen',
  'Yellow', 'BoldYellow', 'Blue', 'BoldBlue', 'Magenta', 'BoldMagenta',
  'Cyan', 'BoldCyan', 'White', 'BoldWhite',
  'ForegroundColour', 'BackgroundColour', 'CursorColour'
];

function getDefaultTerminalColors() {
  return {
    Black: '#1e1e1e',
    BoldBlack: '#808080',
    Red: '#ff6060',
    BoldRed: '#ff8080',
    Green: '#0eb16c',
    BoldGreen: '#18ed93',
    Yellow: '#bebe12',
    BoldYellow: '#dedc12',
    Blue: '#1296be',
    BoldBlue: '#1bbae9',
    Magenta: '#ff4dff',
    BoldMagenta: '#ff7dff',
    Cyan: '#54ccef',
    BoldCyan: '#8eddf4',
    White: '#cccccc',
    BoldWhite: '#cccccc',
    ForegroundColour: '#ececec',
    BackgroundColour: '#1e1e1e',
    CursorColour: '#b4b4c0'
  };
}

function parseColorTokenToHex(val) {
  if (!val) return null;
  const s = String(val).trim().replace(/^["']|["'],?$/g, '').trim();
  const rgbMatch = s.match(/^(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})$/);
  if (rgbMatch) {
    const [r, g, b] = [rgbMatch[1], rgbMatch[2], rgbMatch[3]].map((n) => Math.max(0, Math.min(255, Number(n))));
    return `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
  }
  const hex6 = s.match(/^#?([0-9a-fA-F]{6})$/);
  if (hex6) return `#${hex6[1].toLowerCase()}`;
  const hex3 = s.match(/^#([0-9a-fA-F]{3})$/);
  if (hex3) {
    return `#${hex3[1].split('').map((c) => c + c).join('').toLowerCase()}`;
  }
  const xrgb = s.match(/^rgb:([0-9a-fA-F]{2,4})\/([0-9a-fA-F]{2,4})\/([0-9a-fA-F]{2,4})$/i);
  if (xrgb) {
    return `#${[xrgb[1], xrgb[2], xrgb[3]].map((h) => h.slice(0, 2).toLowerCase()).join('')}`;
  }
  return null;
}

function hexToRgbTriplet(hex) {
  const clean = parseColorTokenToHex(hex) || '#000000';
  const r = parseInt(clean.slice(1, 3), 16);
  const g = parseInt(clean.slice(3, 5), 16);
  const b = parseInt(clean.slice(5, 7), 16);
  return `${r},${g},${b}`;
}

function parseColorThemeContent(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // 1. Try JSON (Windows Terminal / iTerm / NovaX JSON scheme)
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      let obj = JSON.parse(trimmed);
      if (Array.isArray(obj)) obj = obj[0];
      else if (obj && Array.isArray(obj.schemes) && obj.schemes.length) obj = obj.schemes[0];
      if (obj && typeof obj === 'object') {
        const jsonMap = {
          Black: obj.Black || obj.black,
          BoldBlack: obj.BoldBlack || obj.brightBlack,
          Red: obj.Red || obj.red,
          BoldRed: obj.BoldRed || obj.brightRed,
          Green: obj.Green || obj.green,
          BoldGreen: obj.BoldGreen || obj.brightGreen,
          Yellow: obj.Yellow || obj.yellow,
          BoldYellow: obj.BoldYellow || obj.brightYellow,
          Blue: obj.Blue || obj.blue,
          BoldBlue: obj.BoldBlue || obj.brightBlue,
          Magenta: obj.Magenta || obj.purple || obj.magenta,
          BoldMagenta: obj.BoldMagenta || obj.brightPurple || obj.brightMagenta,
          Cyan: obj.Cyan || obj.cyan,
          BoldCyan: obj.BoldCyan || obj.brightCyan,
          White: obj.White || obj.white,
          BoldWhite: obj.BoldWhite || obj.brightWhite,
          ForegroundColour: obj.ForegroundColour || obj.foreground,
          BackgroundColour: obj.BackgroundColour || obj.background,
          CursorColour: obj.CursorColour || obj.cursorColor || obj.cursor
        };
        const out = { ...getDefaultTerminalColors() };
        let hits = 0;
        for (const k of MXTCOLOR_KEYS) {
          const hex = parseColorTokenToHex(jsonMap[k]);
          if (hex) {
            out[k] = hex;
            hits++;
          }
        }
        if (hits >= 3) return { colors: out, embeddedName: typeof obj.name === 'string' ? obj.name.trim() : '' };
      }
    } catch {}
  }

  // 2. Try .ini or Xresources (.xres / .txt)
  const out = { ...getDefaultTerminalColors() };
  let hits = 0;
  const xresIndexMap = [
    'Black', 'Red', 'Green', 'Yellow', 'Blue', 'Magenta', 'Cyan', 'White',
    'BoldBlack', 'BoldRed', 'BoldGreen', 'BoldYellow', 'BoldBlue', 'BoldMagenta', 'BoldCyan', 'BoldWhite'
  ];
  const keyLookup = new Map(MXTCOLOR_KEYS.map((k) => [k.toLowerCase(), k]));
  keyLookup.set('foregroundcolor', 'ForegroundColour');
  keyLookup.set('backgroundcolor', 'BackgroundColour');
  keyLookup.set('cursorcolor', 'CursorColour');

  for (const rawLine of trimmed.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith(';') || line.startsWith('!') || line.startsWith('[')) continue;

    const eqIdx = line.indexOf('=');
    if (eqIdx > 0) {
      const rawKey = line.slice(0, eqIdx).trim().toLowerCase();
      const rawVal = line.slice(eqIdx + 1).trim();
      const canonical = keyLookup.get(rawKey);
      if (canonical) {
        const hex = parseColorTokenToHex(rawVal);
        if (hex) {
          out[canonical] = hex;
          hits++;
          continue;
        }
      }
    }

    const colIdx = line.indexOf(':');
    if (colIdx > 0) {
      const rawKey = line.slice(0, colIdx).trim().replace(/^[*.]+/, '').replace(/^.*\./, '').toLowerCase();
      const rawVal = line.slice(colIdx + 1).trim();
      let canonical = keyLookup.get(rawKey);
      if (!canonical) {
        if (rawKey === 'foreground') canonical = 'ForegroundColour';
        else if (rawKey === 'background') canonical = 'BackgroundColour';
        else if (rawKey === 'cursorcolor' || rawKey === 'cursor') canonical = 'CursorColour';
        else if (rawKey === 'purple') canonical = 'Magenta';
        else if (rawKey === 'brightpurple') canonical = 'BoldMagenta';
        else {
          const m = rawKey.match(/^color(\d{1,2})$/);
          if (m && Number(m[1]) < 16) canonical = xresIndexMap[Number(m[1])];
          else {
            const camelMatch = MXTCOLOR_KEYS.find((k) => k.toLowerCase() === rawKey.replace('bright', 'bold'));
            if (camelMatch) canonical = camelMatch;
          }
        }
      }
      if (canonical) {
        const hex = parseColorTokenToHex(rawVal);
        if (hex) {
          out[canonical] = hex;
          hits++;
        }
      }
    }
  }

  return hits >= 3 ? { colors: out, embeddedName: '' } : null;
}

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function parseSecureCrtXmlSessions(xmlText) {
  const text = String(xmlText || '');
  if (!text.trim()) return [];

  const tagRe = /<(\/?)(key|string|dword)\b([^>]*?)(\/?)>/gi;
  const stack = [];
  let inSessions = false;
  let sessionsDepth = -1;
  const imported = [];
  let match;

  while ((match = tagRe.exec(text)) !== null) {
    const isClose = match[1] === '/';
    const tag = match[2].toLowerCase();
    const attrs = match[3] || '';
    const isSelfClose = match[4] === '/';
    const nameMatch = attrs.match(/\bname="([^"]*)"/i);
    const attrName = nameMatch ? decodeXmlEntities(nameMatch[1]) : '';

    if (tag === 'key') {
      if (!isClose) {
        if (!inSessions && attrName === 'Sessions') {
          inSessions = true;
          sessionsDepth = stack.length;
        }
        const node = { name: attrName, props: {}, isSession: false };
        stack.push(node);
        if (isSelfClose) stack.pop();
      } else if (stack.length) {
        const popped = stack.pop();
        if (inSessions && stack.length === sessionsDepth) {
          inSessions = false;
          sessionsDepth = -1;
        } else if (inSessions && stack.length > sessionsDepth) {
          const p = popped.props;
          const host = String(p.Hostname || '').trim();
          const protoRaw = String(p['Protocol Name'] || '').trim().toUpperCase();
          if (host && (popped.isSession || protoRaw)) {
            let type = 'ssh';
            if (protoRaw.includes('TELNET')) type = 'telnet';
            else if (protoRaw === 'SFTP') type = 'sftp';
            const folderParts = stack.slice(sessionsDepth + 1).map((s) => s.name).filter(Boolean);
            const port = Number(p['[SSH2] Port'] || p.Port) || (type === 'telnet' ? 23 : 22);
            imported.push({
              id: `imp-scrt-${Date.now()}-${imported.length}`,
              name: popped.name || host,
              folder: folderParts.join('/'),
              type,
              host,
              port,
              username: String(p.Username || '').trim(),
              privateKeyPath: String(p['Identity Filename V2'] || p['Identity Filename'] || '').trim()
            });
          }
        }
      }
      continue;
    }

    if (!inSessions || !stack.length || isClose) continue;
    const current = stack[stack.length - 1];
    if (!isSelfClose) {
      const endTag = `</${tag}>`;
      const endIdx = text.indexOf(endTag, tagRe.lastIndex);
      if (endIdx >= 0) {
        const val = decodeXmlEntities(text.slice(tagRe.lastIndex, endIdx).trim());
        current.props[attrName] = val;
        if (attrName === 'Is Session' && val === '1') current.isSession = true;
        tagRe.lastIndex = endIdx + endTag.length;
      }
    }
  }
  return imported;
}

function parseImportedSessions(content) {
  const trimmed = String(content || '').trim();
  if (!trimmed) return [];
  const parsed = JSON.parse(trimmed);
  return Array.isArray(parsed) ? parsed : [];
}

module.exports = {
  MXTCOLOR_KEYS,
  getDefaultTerminalColors,
  parseColorTokenToHex,
  hexToRgbTriplet,
  parseColorThemeContent,
  decodeXmlEntities,
  parseSecureCrtXmlSessions,
  parseImportedSessions
};
