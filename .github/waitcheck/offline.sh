#!/bin/bash
set -euo pipefail
case "$1" in
  audit)
    node --input-type=module <<'JS'
import { readFileSync as read, existsSync } from 'node:fs';
import assert from 'node:assert/strict';
import { networkInterfaces } from 'node:os';
import { createServer, connect } from 'node:net';
import { once } from 'node:events';
const proc = f => read('/proc/' + f, 'utf8');
const status = proc('self/status');
assert.match(status, /^NoNewPrivs:\s+1$/m);
for (const name of ['CapEff', 'CapPrm', 'CapBnd']) assert.match(status, new RegExp('^'+name+':\\s+0+$','m'));
assert.equal(process.getuid(), 1000);
assert(!existsSync('/var/run/docker.sock'));
const counters = proc('net/dev').trim().split('\n').slice(2);
const ifaces = counters.map(s => s.trim().split(':')[0]);
const externalPackets = counters.reduce((n, line) => {
  const [iface, values] = line.trim().split(':');
  const fields = values.trim().split(/\s+/).map(Number);
  assert.equal(fields.length, 16);
  return iface === 'lo' ? n : n + fields[1] + fields[9];
}, 0);
assert.equal(externalPackets, 0);
console.log('Non-loopback RX + TX packets:', externalPackets);
assert.deepEqual(ifaces, ['lo']);
const addrs = Object.values(networkInterfaces()).flat();
assert(addrs.some(x => x.address === '127.0.0.1'));
assert(addrs.every(x => x.internal && ['127.0.0.1','::1'].includes(x.address)));
assert.equal(proc('net/route').trim().split('\n').length, 1);
if (existsSync('/proc/net/ipv6_route')) {
  for (const line of proc('net/ipv6_route').trim().split('\n').filter(Boolean)) assert.equal(line.trim().split(/\s+/).at(-1), 'lo');
}
const server = createServer(socket => socket.end());
server.listen('/tmp/ipc-check-' + process.pid + '.sock');
await once(server, 'listening');
const client = connect(server.address());
await once(client, 'connect');
client.end();
server.close();
console.log('Isolation verified: only lo, no external route or interface, zero external connections possible, Unix socket OK');
JS
    exit 0 ;;
  baseline|candidate) ;;
  *) exit 2 ;;
esac
bash /opt/offline.sh audit
export CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 DISABLE_AUTOUPDATER=1 DISABLE_TELEMETRY=1 DISABLE_ERROR_REPORTING=1
export WINGMAN_WARM=0
# Keep raw logs (including any generated fixture tokens) inside the disposable container.
result=0
gate() {
  local label=$1
  shift
  local log=/tmp/"$label".log
  if "$@" >"$log" 2>&1; then
    echo "PASS $label"
  else
    echo "FAIL $label"
    result=1
  fi
  if [[ $label == suite ]]; then
    grep -E '^(#|ℹ) (tests|pass|fail|cancelled|skipped|todo) [0-9]+$' "$log" || true
  fi
}
gate types npx tsc --noEmit
gate go-vet env CGO_ENABLED=0 go -C helper vet ./...
gate go-test env CGO_ENABLED=0 go -C helper test ./...
gate go-build env CGO_ENABLED=0 go -C helper build -o /dev/null .
gate suite npm test
gate browser node --import tsx --input-type=module - "$1" < /opt/browser.mjs
gate eval env WINGMAN_DATA=.evaldata npx tsx src/evals/run.ts --gate
bash /opt/offline.sh audit
exit "$result"
