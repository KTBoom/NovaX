'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const HL = require('../src/highlight-engine.js');

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  PASS: ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL: ${name}\n    ${err && err.stack ? err.stack : err}`);
  }
}

console.log('Running NovaX Highlight Engine tests...');

test('BGR <-> RGB hex color conversion', () => {
  assert.strictEqual(HL.bgrHexToRgbHex('000000FF'), '#ff0000');
  assert.strictEqual(HL.bgrHexToRgbHex('00FFFF00'), '#00ffff');
  assert.strictEqual(HL.bgrHexToRgbHex('0000A5FF'), '#ffa500');
  assert.strictEqual(HL.bgrHexToRgbHex('0032CD32'), '#32cd32');
  assert.strictEqual(HL.rgbHexToBgrHex('#ff0000'), '000000FF');
  assert.strictEqual(HL.rgbHexToBgrHex('#00ffff'), '00FFFF00');
  assert.strictEqual(HL.rgbHexToBgrHex('#ffa500'), '0000A5FF');
});

test('Built-in presets include Network / Cisco and Linux / Logs', () => {
  const builtins = HL.getBuiltinRuleSets();
  assert.ok(Array.isArray(builtins) && builtins.length >= 2);
  const cisco = builtins.find((s) => s.id === 'builtin-network-cisco');
  const linux = builtins.find((s) => s.id === 'builtin-linux-logs');
  assert.ok(cisco && cisco.rules.length > 0);
  assert.ok(linux && linux.rules.length > 0);
});

test('Parse and serialize SecureCRT Keyword List V2 INI', () => {
  const sampleIni = [
    'S:"Keyword List"=',
    'D:"Match Case"=00000000',
    'Z:"Keyword List V2"=00000004',
    ' "[*]Bad_Words_To_See",000000FF,00000001',
    ' "on-fail.*",000000FF,00000001',
    ' "up->down",000000FF,00000000',
    ' ".*|setasregextosetdefaultcolor",00FFFFFF,00000000'
  ].join('\r\n');

  const parsed = HL.parseSecureCrtKeywordIni(sampleIni, 'Cisco Test');
  assert.strictEqual(parsed.name, 'Cisco Test');
  assert.strictEqual(parsed.rules.length, 4);

  // Section header [*] imported as disabled section
  assert.strictEqual(parsed.rules[0].isSection, true);
  assert.strictEqual(parsed.rules[0].enabled, false);
  assert.strictEqual(parsed.rules[0].fg, '#ff0000');

  // Regex rule
  assert.strictEqual(parsed.rules[1].isSection, false);
  assert.strictEqual(parsed.rules[1].enabled, true);
  assert.strictEqual(parsed.rules[1].isRegex, true);
  assert.strictEqual(parsed.rules[1].caseInsensitive, true);
  assert.strictEqual(parsed.rules[1].fg, '#ff0000');

  // Literal rule (flags 0)
  assert.strictEqual(parsed.rules[2].isRegex, false);
  assert.strictEqual(parsed.rules[2].enabled, true);

  // SecureCRT default-color trick disabled
  assert.strictEqual(parsed.rules[3].enabled, false);

  // Round-trip serialize
  const exported = HL.serializeSecureCrtKeywordIni(parsed);
  assert.ok(exported.includes('Z:"Keyword List V2"=00000004'));
  assert.ok(exported.includes('"on-fail.*",000000FF,00000001'));
  assert.ok(exported.includes('"up->down",000000FF,00000000'));
});

test('Parse real user SecureCRT INI files if available (read-only)', () => {
  const iniPath = process.env.SECURECRT_INI_PATH;
  if (!iniPath || !fs.existsSync(iniPath)) return;
  const content = fs.readFileSync(iniPath, 'utf8');
  const parsed = HL.parseSecureCrtKeywordIni(content, path.basename(iniPath, '.ini'));
  assert.ok(parsed.rules.length >= 60, `Expected >=60 rules, got ${parsed.rules.length}`);
  const compiled = HL.compileRuleSet(parsed);
  const st = HL.createStreamState();
  const out = HL.highlightChunk('GigabitEthernet0/1 10.1.1.1 YES manual up up\r\n', compiled, st);
  assert.ok(out.includes('\x1b[38;2;'), 'Expected TrueColor ANSI output');
});

test('ANSI preservation & active SGR color skipping', () => {
  const set = HL.normalizeRuleSet({
    id: 'test-1',
    name: 'Test',
    rules: [
      { id: 'r1', enabled: true, pattern: 'ERROR', isRegex: false, caseInsensitive: false, fg: '#ff0000', bg: '', bold: true }
    ]
  });
  const compiled = HL.compileRuleSet(set);
  const st = HL.createStreamState();
  // First ERROR is inside green ANSI color -> must NOT be overridden
  // Second ERROR is after \x1b[0m reset -> MUST be highlighted with surgical reset (not \x1b[0m)
  const input = '\x1b[32mERROR\x1b[0m plain ERROR end';
  const out = HL.highlightChunk(input, compiled, st);
  assert.ok(out.startsWith('\x1b[32mERROR\x1b[0m plain '), `Unexpected prefix: ${JSON.stringify(out)}`);
  assert.ok(out.includes('\x1b[1;38;2;255;0;0mERROR\x1b[39;22m end'), `Unexpected suffix: ${JSON.stringify(out)}`);
});

test('Alternate Screen Buffer pauses and resumes highlighting', () => {
  const set = HL.normalizeRuleSet({
    id: 'test-alt',
    name: 'Test',
    rules: [{ id: 'r1', enabled: true, pattern: 'ERROR', isRegex: false, caseInsensitive: false, fg: '#ff0000', bg: '', bold: false }]
  });
  const compiled = HL.compileRuleSet(set);
  const st = HL.createStreamState();

  const out1 = HL.highlightChunk('\x1b[?1049hERROR inside vim', compiled, st);
  assert.strictEqual(st.inAltScreen, true);
  assert.strictEqual(out1, '\x1b[?1049hERROR inside vim');

  const out2 = HL.highlightChunk('still ERROR', compiled, st);
  assert.strictEqual(out2, 'still ERROR');

  const out3 = HL.highlightChunk('\x1b[?1049lERROR back in shell', compiled, st);
  assert.strictEqual(st.inAltScreen, false);
  assert.ok(out3.includes('\x1b[38;2;255;0;0mERROR\x1b[39m back in shell'));
});

test('Split ANSI escape sequence across chunk boundaries', () => {
  const set = HL.normalizeRuleSet({
    id: 'test-split',
    name: 'Test',
    rules: [{ id: 'r1', enabled: true, pattern: '38', isRegex: false, caseInsensitive: false, fg: '#ff0000', bg: '', bold: false }]
  });
  const compiled = HL.compileRuleSet(set);
  const st = HL.createStreamState();

  const part1 = HL.highlightChunk('hello \x1b[38;2;', compiled, st);
  const part2 = HL.highlightChunk('100;200;50m38\x1b[0m 38', compiled, st);
  const combined = part1 + part2;
  // Must NOT corrupt \x1b[38;2;100;200;50m and must NOT highlight first "38" inside colored run, only second "38"
  assert.strictEqual(combined, 'hello \x1b[38;2;100;200;50m38\x1b[0m \x1b[38;2;255;0;0m38\x1b[39m');
});

test('First-match-wins priority prevents overlapping corruption', () => {
  const set = HL.normalizeRuleSet({
    id: 'test-prio',
    name: 'Test',
    rules: [
      { id: 'r1', enabled: true, pattern: 'up->down', isRegex: false, caseInsensitive: true, fg: '#ff0000', bg: '', bold: true },
      { id: 'r2', enabled: true, pattern: 'up', isRegex: false, caseInsensitive: true, fg: '#00ff00', bg: '', bold: false }
    ]
  });
  const compiled = HL.compileRuleSet(set);
  const st = HL.createStreamState();
  const out = HL.highlightChunk('state up->down then up', compiled, st);
  assert.strictEqual(
    out,
    'state \x1b[1;38;2;255;0;0mup->down\x1b[39;22m then \x1b[38;2;0;255;0mup\x1b[39m'
  );
});

test('Zero-length regex and invalid regex are handled safely', () => {
  const set = HL.normalizeRuleSet({
    id: 'test-safe',
    name: 'Test',
    rules: [
      { id: 'r1', enabled: true, pattern: '[unclosed', isRegex: true, caseInsensitive: true, fg: '#ff0000', bg: '', bold: false },
      { id: 'r2', enabled: true, pattern: 'a*', isRegex: true, caseInsensitive: true, fg: '#00ff00', bg: '', bold: false },
      { id: 'r3', enabled: true, pattern: 'OK', isRegex: false, caseInsensitive: false, fg: '#00ff00', bg: '', bold: false }
    ]
  });
  const compiled = HL.compileRuleSet(set);
  assert.ok(compiled.errorsByRuleId['r1'], 'Expected invalid regex error recorded');
  const st = HL.createStreamState();
  const out = HL.highlightChunk('bbb OK', compiled, st);
  assert.ok(out.includes('\x1b[38;2;0;255;0mOK\x1b[39m'));
});

test('Large >64KB chunk fast-path bypass', () => {
  const set = HL.getBuiltinRuleSets()[0];
  const compiled = HL.compileRuleSet(set);
  const st = HL.createStreamState();
  const huge = 'up '.repeat(30000);
  const out = HL.highlightChunk(huge, compiled, st);
  assert.strictEqual(out, huge);
});

test('renderPreviewHtml escapes HTML and renders styled spans', () => {
  const set = HL.normalizeRuleSet({
    id: 'test-html',
    name: 'Test',
    rules: [
      { id: 'r1', enabled: true, pattern: 'ERROR', isRegex: false, caseInsensitive: false, fg: '#ff0000', bg: '#330000', bold: true }
    ]
  });
  const compiled = HL.compileRuleSet(set);
  const html = HL.renderPreviewHtml('<script>alert(1)</script> ERROR', compiled);
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('color:#ff0000'));
  assert.ok(html.includes('background-color:#330000'));
  assert.ok(html.includes('font-weight:700'));
});

test('Performance: 500 lines of Cisco output in <200ms', () => {
  const cisco = HL.getBuiltinRuleSets().find((s) => s.id === 'builtin-network-cisco');
  const compiled = HL.compileRuleSet(cisco);
  const st = HL.createStreamState();
  const line = 'GigabitEthernet0/1     10.20.30.40     YES NVRAM  up                    up\r\n';
  const payload = line.repeat(500);
  const t0 = Date.now();
  const out = HL.highlightChunk(payload, compiled, st);
  const dt = Date.now() - t0;
  assert.ok(out.length > payload.length);
  assert.ok(dt < 200, `Too slow: ${dt}ms`);
});

console.log(`\nResults: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
