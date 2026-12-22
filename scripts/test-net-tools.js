'use strict';

const assert = require('assert');
const subnetCalc = require('../src/subnet-calc.js');

function testSubnetCalc() {
  // 1. Standard /24
  const r24 = subnetCalc.calculateSubnet('192.168.10.25/24');
  assert.strictEqual(r24.ok, true);
  assert.strictEqual(r24.ip, '192.168.10.25');
  assert.strictEqual(r24.prefix, 24);
  assert.strictEqual(r24.network, '192.168.10.0');
  assert.strictEqual(r24.broadcast, '192.168.10.255');
  assert.strictEqual(r24.mask, '255.255.255.0');
  assert.strictEqual(r24.wildcard, '0.0.0.255');
  assert.strictEqual(r24.totalAddresses, 256);
  assert.strictEqual(r24.usableHosts, 254);
  assert.strictEqual(r24.firstUsable, '192.168.10.1');
  assert.strictEqual(r24.lastUsable, '192.168.10.254');
  assert.strictEqual(r24.usableRange, '192.168.10.1 - 192.168.10.254');
  assert.strictEqual(r24.scope, 'Private (RFC 1918)');
  assert.strictEqual(r24.snippets.ospf, 'network 192.168.10.0 0.0.0.255 area 0');
  assert.strictEqual(r24.snippets.aclStd, 'access-list 10 permit 192.168.10.0 0.0.0.255');
  assert.strictEqual(r24.snippets.aclExt, 'permit ip 192.168.10.0 0.0.0.255 any');
  assert.strictEqual(r24.snippets.staticRoute, 'ip route 192.168.10.0 255.255.255.0 <next-hop>');
  assert.strictEqual(r24.snippets.iface, 'ip address 192.168.10.25 255.255.255.0');

  // 2. Dotted mask input (/30)
  const r30 = subnetCalc.calculateSubnet('10.0.0.5', '255.255.255.252');
  assert.strictEqual(r30.ok, true);
  assert.strictEqual(r30.prefix, 30);
  assert.strictEqual(r30.network, '10.0.0.4');
  assert.strictEqual(r30.broadcast, '10.0.0.7');
  assert.strictEqual(r30.usableHosts, 2);
  assert.strictEqual(r30.wildcard, '0.0.0.3');

  // 3. /31 RFC 3021 point-to-point
  const r31 = subnetCalc.calculateSubnet('10.0.0.0/31');
  assert.strictEqual(r31.ok, true);
  assert.strictEqual(r31.usableHosts, 2);
  assert.strictEqual(r31.firstUsable, '10.0.0.0');
  assert.strictEqual(r31.lastUsable, '10.0.0.1');

  // 4. /32 single host
  const r32 = subnetCalc.calculateSubnet('10.0.0.7/32');
  assert.strictEqual(r32.ok, true);
  assert.strictEqual(r32.usableHosts, 1);
  assert.strictEqual(r32.network, '10.0.0.7');
  assert.strictEqual(r32.broadcast, '10.0.0.7');
  assert.strictEqual(r32.wildcard, '0.0.0.0');

  // 5. /0 full IPv4 space (no signed 32-bit overflow)
  const r0 = subnetCalc.calculateSubnet('0.0.0.0/0');
  assert.strictEqual(r0.ok, true);
  assert.strictEqual(r0.mask, '0.0.0.0');
  assert.strictEqual(r0.wildcard, '255.255.255.255');
  assert.strictEqual(r0.totalAddresses, 4294967296);
  assert.strictEqual(r0.usableHosts, 4294967294);

  // 6. Non-contiguous mask rejection
  assert.strictEqual(subnetCalc.maskToCidr('255.0.255.0'), null);
  assert.strictEqual(subnetCalc.calculateSubnet('10.0.0.1', '255.0.255.0').ok, false);

  // 7. Invalid IP rejection
  assert.strictEqual(subnetCalc.calculateSubnet('999.1.2.3/24').ok, false);
  assert.strictEqual(subnetCalc.calculateSubnet('192.168.1.1/33').ok, false);

  // 8. Subnet splitting: /24 -> /26 (4 subnets)
  const sp4 = subnetCalc.splitSubnets(r24.networkInt, 24, 26);
  assert.strictEqual(sp4.ok, true);
  assert.strictEqual(sp4.totalSubnets, 4);
  assert.strictEqual(sp4.truncated, false);
  assert.strictEqual(sp4.rows.length, 4);
  assert.strictEqual(sp4.rows[0].cidr, '192.168.10.0/26');
  assert.strictEqual(sp4.rows[1].cidr, '192.168.10.64/26');
  assert.strictEqual(sp4.rows[3].broadcast, '192.168.10.255');

  // 9. Subnet splitting cap: /8 -> /24 (65536 subnets capped at 256)
  const r8 = subnetCalc.calculateSubnet('10.0.0.0/8');
  const spCap = subnetCalc.splitSubnets(r8.networkInt, 8, 24, 256);
  assert.strictEqual(spCap.ok, true);
  assert.strictEqual(spCap.totalSubnets, 65536);
  assert.strictEqual(spCap.truncated, true);
  assert.strictEqual(spCap.rows.length, 256);
  assert.strictEqual(spCap.rows[255].cidr, '10.0.255.0/24');

  console.log('PASS: subnet-calc tests');
}

function testTracerouteParser() {
  const { parseTracerouteLine, createLineSplitter } = require('../src/traceroute-parser.js');

  // 1. Windows normal (<1 ms)
  const h1 = parseTracerouteLine('  1    <1 ms    <1 ms     1 ms  192.168.1.1');
  assert.ok(h1);
  assert.strictEqual(h1.hop, 1);
  assert.strictEqual(h1.rtt1, '<1 ms');
  assert.strictEqual(h1.rtt2, '<1 ms');
  assert.strictEqual(h1.rtt3, '1 ms');
  assert.strictEqual(h1.ip, '192.168.1.1');
  assert.strictEqual(h1.hostname, '');
  assert.strictEqual(h1.timedOut, false);
  assert.strictEqual(h1.partial, false);

  // 2. Windows hostname [ip]
  const h3 = parseTracerouteLine('  3    12 ms    14 ms    13 ms  dns.google [8.8.8.8]');
  assert.ok(h3);
  assert.strictEqual(h3.hop, 3);
  assert.strictEqual(h3.ip, '8.8.8.8');
  assert.strictEqual(h3.hostname, 'dns.google');
  assert.strictEqual(h3.avgMs, 13);
  assert.strictEqual(h3.timedOut, false);
  assert.strictEqual(h3.partial, false);

  // 3. Windows full timeout
  const h2 = parseTracerouteLine('  2     *        *        *     Request timed out.');
  assert.ok(h2);
  assert.strictEqual(h2.hop, 2);
  assert.strictEqual(h2.rtt1, '*');
  assert.strictEqual(h2.rtt2, '*');
  assert.strictEqual(h2.rtt3, '*');
  assert.strictEqual(h2.timedOut, true);
  assert.strictEqual(h2.ip, '*');

  // 4. Windows partial timeout
  const h4 = parseTracerouteLine('  4    15 ms     *      17 ms  10.0.0.1');
  assert.ok(h4);
  assert.strictEqual(h4.hop, 4);
  assert.strictEqual(h4.ip, '10.0.0.1');
  assert.strictEqual(h4.timedOut, false);
  assert.strictEqual(h4.partial, true);
  assert.strictEqual(h4.avgMs, 16);

  // 5. Header / non-hop line
  assert.strictEqual(parseTracerouteLine('Tracing route to 8.8.8.8 over a maximum of 30 hops'), null);
  assert.strictEqual(parseTracerouteLine('Trace complete.'), null);

  // 6. Chunked line splitter
  const lines = [];
  const splitter = createLineSplitter((line) => lines.push(line));
  splitter.push('  1   1 ms   1 ms');
  splitter.push('   1 ms  1.1.1.1\r\n  2   *   *   *\r\n  3  10 ms  11 ms  12 ms  8.8.8.8');
  assert.strictEqual(lines.length, 2);
  splitter.flush();
  assert.strictEqual(lines.length, 3);
  assert.ok(lines[0].includes('1.1.1.1'));
  assert.ok(lines[2].includes('8.8.8.8'));

  console.log('PASS: traceroute-parser tests');
}

function testMultiPingUtils() {
  const mp = require('../src/multi-ping-utils.js');

  // 1. Parse multi-line / comma / space list + dedupe + cap
  const parsed = mp.parseHostList('8.8.8.8, 1.1.1.1\n8.8.8.8\nCore-SW 10.0.0.1\n  192.168.1.1  ');
  assert.strictEqual(parsed.length, 4);
  assert.strictEqual(parsed[0].host, '8.8.8.8');
  assert.strictEqual(parsed[2].label, 'Core-SW');
  assert.strictEqual(parsed[2].host, '10.0.0.1');

  // 2. Cap at maxHosts
  const many = Array.from({ length: 80 }, (_, i) => `10.0.0.${i + 1}`).join('\n');
  const capped = mp.parseHostList(many, 64);
  assert.strictEqual(capped.length, 64);

  // 3. Stats & state transition tracking
  const row = mp.createHostState({ host: '10.0.0.1', label: 'Core-SW' });
  assert.strictEqual(row.status, 'pending');
  let ev = mp.applyPingSample(row, { alive: true, rtt: 12 });
  assert.strictEqual(row.status, 'up');
  assert.strictEqual(row.sent, 1);
  assert.strictEqual(row.lost, 0);
  assert.strictEqual(row.avgMs, 12);
  assert.strictEqual(ev.transition, null); // first sample is initial, not a flip

  ev = mp.applyPingSample(row, { alive: false });
  assert.strictEqual(row.status, 'down');
  assert.strictEqual(row.sent, 2);
  assert.strictEqual(row.lost, 1);
  assert.strictEqual(row.lossPct, 50);
  assert.strictEqual(ev.transition, 'up->down');

  ev = mp.applyPingSample(row, { alive: true, rtt: 18 });
  assert.strictEqual(row.status, 'up');
  assert.strictEqual(row.minMs, 12);
  assert.strictEqual(row.maxMs, 18);
  assert.strictEqual(row.avgMs, 15);
  assert.strictEqual(ev.transition, 'down->up');

  // 4. CSV formatting
  const csv = mp.formatMultiPingCsv([row]);
  assert.ok(csv.startsWith('Label,Host,Status,Sent,Lost,Loss %,Last (ms),Min (ms),Avg (ms),Max (ms)'));
  assert.ok(csv.includes('Core-SW,10.0.0.1,UP,3,1,33%,18,12,15,18'));

  console.log('PASS: multi-ping-utils tests');
}

testSubnetCalc();
testTracerouteParser();
testMultiPingUtils();
