import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

const journal = 'http://web/api/passages';
const ids = process.argv.slice(3);
const mode = process.argv[2];
const http = (url, init) => fetch(url, { signal: AbortSignal.timeout(2500), ...init });
const rows = async (query = '') => {
  const response = await http(journal + query);
  assert.equal(response.status, 200);
  return response.json();
};

async function eventually(check) {
  const deadline = Date.now() + 45000;
  let error;
  while (Date.now() < deadline) {
    try {
      return await check();
    } catch (failure) {
      error = failure;
      await sleep(500);
    }
  }
  throw error || new Error('check timed out');
}

if (mode === 'ready') {
  await eventually(async () => { await rows(); });
} else if (mode === 'present' || mode === 'absent') {
  await eventually(async () => {
    const data = await rows('?device=gate-demo-01');
    for (const id of ids) {
      const match = data.filter(row => row.event.event_id === id);
      assert.equal(match.length, mode === 'present' ? 1 : 0, id);
      if (mode === 'present') {
        assert.equal(match[0].event.device_id, 'gate-demo-01');
        assert.ok(match[0].receivedAt);
      }
    }
  });
} else if (mode === 'parallel') {
  const event = {
    event_id: randomUUID(), device_id: 'gate-demo-01', occurred_at: new Date().toISOString(),
    direction: 'EXIT', card_id: 'DEMO-CARD-012',
  };
  const publish = body => http('http://api:8080/api/passages', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  const acks = await Promise.all(Array.from({ length: 10 }, async () => {
    const response = await publish(event);
    const ack = await response.json();
    assert.equal(ack.eventId, event.event_id);
    assert.equal(ack.result, response.status === 201 ? 'created' : 'duplicate');
    return response.status;
  }));
  assert.deepEqual(acks.sort(), [...Array(9).fill(200), 201]);
  const conflict = await publish({ ...event, direction: 'ENTRY' });
  assert.equal(conflict.status, 409);
  const invalid = await publish({ ...event, card_id: 'real-card' });
  assert.equal(invalid.status, 400);
  assert.equal((await publish({ ...event, direction: 0 })).status, 400);

  const filters = new URLSearchParams({ device: event.device_id, from: event.occurred_at });
  const matching = (await rows('?' + filters)).filter(row => row.event.event_id === event.event_id);
  assert.equal(matching.length, 1);
  assert.equal(Date.parse(matching[0].event.occurred_at), Date.parse(event.occurred_at));
  assert.deepEqual({ ...matching[0].event, occurred_at: event.occurred_at }, event);
  assert.ok(!(await rows('?device=gate-demo-99')).some(row => row.event.event_id === event.event_id));
  assert.ok(!(await rows('?to=' + event.occurred_at)).some(row => row.event.event_id === event.event_id));
  assert.equal((await http(journal, { method: 'POST' })).status, 403);
  console.log('1 created, 9 duplicates, 1 DB record', event.event_id);
} else if (mode === 'trace') {
  const traceId = ids[0].replaceAll('-', '');
  const observations = await eventually(async () => {
    const response = await http('http://traces:16686/api/traces/' + traceId);
    assert.equal(response.status, 200);
    const { data } = await response.json();
    const spans = data.flatMap(trace => trace.spans);
    const result = (span) => span.tags.find(tag => tag.key === 'gate.result')?.value;
    const sends = spans.filter(span => span.operationName === 'passage.send');
    const first = sends.find(span => result(span) === 'transport_error');
    const retry = sends.find(span => result(span) === 'duplicate');
    assert.ok(first && retry && retry.startTime > first.startTime);
    return [
      [first, 'created', 'passage.committed'], [retry, 'duplicate', 'passage.already_committed'],
    ].map(([send, expected, marker]) => {
      const server = spans.find(span => result(span) === expected && span.references.some(ref => ref.spanID === send.spanID));
      assert.ok(server, 'missing correlated server span: ' + expected);
      const logged = server.logs.find(log => log.fields.some(field => field.value === marker));
      assert.ok(logged, marker);
      return [new Date(send.startTime / 1000).toISOString(),
        result(send), new Date(logged.timestamp / 1000).toISOString(), marker];
    });
  });
  for (const observation of observations) console.log(...observation);
  console.log('Trace:', traceId);
} else {
  throw new Error('unknown check');
}
console.log('PASS', mode, ...ids);
