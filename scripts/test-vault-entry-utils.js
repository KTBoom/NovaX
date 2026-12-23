const assert = require('assert');
const V = require('../src/vault-entry-utils');

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`  PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL: ${name}`);
    console.error('   ', err && err.stack ? err.stack : err);
    failed++;
  }
}

console.log('Running NovaX Vault Entry Utils tests...');

test('normalizeGroupPath cleans slashes, backslashes, and empty segments', () => {
  assert.strictEqual(V.normalizeGroupPath('  Network\\Core /  Switches/ '), 'Network/Core/Switches');
  assert.strictEqual(V.normalizeGroupPath(''), 'General');
  assert.strictEqual(V.normalizeGroupPath('', ''), '');
});

test('normalizeVaultEntry preserves backward-compatible credential and password fields', () => {
  const cred = V.normalizeVaultEntry({ id: 'c1', name: 'Zabbix', username: 'admin', password: 'pw', group: 'Web\\Monitoring', url: 'https://zbx.local', notes: 'prod', favorite: true });
  assert.strictEqual(cred.kind, 'credential');
  assert.strictEqual(cred.group, 'Web/Monitoring');
  assert.strictEqual(cred.url, 'https://zbx.local');
  assert.strictEqual(cred.favorite, true);

  const legacyCred = V.normalizeVaultEntry({ id: 'c2', kind: 'credential', name: 'LegacyRoot', username: 'root', password: '123' });
  assert.strictEqual(legacyCred.group, 'General');
  assert.strictEqual(legacyCred.favorite, false);

  const sessPw = V.normalizeVaultEntry({ id: 'p1', kind: 'password', protocol: 'SSH', username: 'ops', servername: '10.0.0.5', password: 'abc' });
  assert.strictEqual(sessPw.kind, 'password');
  assert.strictEqual(sessPw.protocol, 'ssh');
  assert.strictEqual(sessPw.servername, '10.0.0.5');
});

test('collectVaultGroups builds nested ancestor groups with recursive counts', () => {
  const entries = [
    { id: '1', kind: 'credential', name: 'SW1', group: 'Network/Core' },
    { id: '2', kind: 'credential', name: 'FW1', group: 'Network/Edge' },
    { id: '3', kind: 'credential', name: 'DB1', group: 'Servers' },
    { id: '4', kind: 'password', protocol: 'ssh', username: 'root', servername: '10.0.0.1' }
  ];
  const groups = V.collectVaultGroups(entries, ['EmptyGroup']);
  const byPath = new Map(groups.map((g) => [g.path, g]));

  assert.strictEqual(byPath.get('Network').count, 2);
  assert.strictEqual(byPath.get('Network').depth, 0);
  assert.strictEqual(byPath.get('Network/Core').count, 1);
  assert.strictEqual(byPath.get('Network/Core').depth, 1);
  assert.strictEqual(byPath.get('EmptyGroup').count, 0);
});

test('filterVaultEntries filters by scope, nested group, and search query, sorting favorites first', () => {
  const entries = [
    { id: '1', kind: 'credential', name: 'Beta Server', group: 'Servers', username: 'root', url: '', notes: '', favorite: false },
    { id: '2', kind: 'credential', name: 'Alpha Switch', group: 'Network/Core', username: 'admin', url: 'https://10.0.0.1', notes: 'rack A', favorite: true },
    { id: '3', kind: 'credential', name: 'Edge FW', group: 'Network/Edge', username: 'netops', url: '', notes: 'fortigate', favorite: false },
    { id: '4', kind: 'password', protocol: 'ssh', username: 'ubuntu', servername: '10.1.2.3', password: 'x' }
  ];

  const all = V.filterVaultEntries(entries, { scope: 'all' });
  assert.strictEqual(all.length, 3);
  assert.strictEqual(all[0].id, '2', 'Favorite entry should sort first');

  const favs = V.filterVaultEntries(entries, { scope: 'favorites' });
  assert.strictEqual(favs.length, 1);
  assert.strictEqual(favs[0].id, '2');

  const netGroup = V.filterVaultEntries(entries, { scope: 'group', group: 'Network' });
  assert.strictEqual(netGroup.length, 2);

  const search = V.filterVaultEntries(entries, { scope: 'all', query: 'fortigate' });
  assert.strictEqual(search.length, 1);
  assert.strictEqual(search[0].id, '3');

  const sessPws = V.filterVaultEntries(entries, { scope: 'session_passwords', query: '10.1.2.3' });
  assert.strictEqual(sessPws.length, 1);
  assert.strictEqual(sessPws[0].id, '4');
});

test('generateSecurePassword honors length, character classes, and excludeAmbiguous', () => {
  const pw = V.generateSecurePassword({ length: 24, upper: true, lower: true, digits: true, symbols: true, excludeAmbiguous: true });
  assert.strictEqual(pw.length, 24);
  assert.ok(/[A-Z]/.test(pw));
  assert.ok(/[a-z]/.test(pw));
  assert.ok(/[0-9]/.test(pw));
  assert.ok(/[!@#$%^&*()\-_=+\[\]{}]/.test(pw));
  assert.strictEqual(/[Il1O0]/.test(pw), false);

  const digitsOnly = V.generateSecurePassword({ length: 12, upper: false, lower: false, digits: true, symbols: false });
  assert.strictEqual(digitsOnly.length, 12);
  assert.ok(/^\d{12}$/.test(digitsOnly));
});

test('parseVaultImportJson, renameGroupInEntries, and deleteGroupInEntries work cleanly', () => {
  const imported = V.parseVaultImportJson(JSON.stringify([
    { id: 'i1', name: 'Router1', username: 'cisco', password: 'secret', group: 'Net' },
    { bad: true }
  ]));
  assert.strictEqual(imported.length, 1);
  assert.strictEqual(imported[0].group, 'Net');

  const renamed = V.renameGroupInEntries(
    [{ id: '1', kind: 'credential', name: 'A', group: 'Net/Core' }],
    'Net',
    'Infra'
  );
  assert.strictEqual(renamed[0].group, 'Infra/Core');

  const movedToGeneral = V.deleteGroupInEntries(renamed, 'Infra', false);
  assert.strictEqual(movedToGeneral[0].group, 'General');

  const deleted = V.deleteGroupInEntries(renamed, 'Infra', true);
  assert.strictEqual(deleted.length, 0);
});

console.log(`\nResults: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
