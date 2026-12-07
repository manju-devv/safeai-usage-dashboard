const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateMetrics, prepareRecords, validateRecord } = require('./usage');

function row(overrides = {}) {
  return {
    date: '2026-10-12', service: 'payments-api', region: 'ap-south-1',
    requests: 100, errors: 2, p95_ms: 120, cost_usd: 5,
    ...overrides,
  };
}

test('exact duplicate records are counted once and reported for the selected service', () => {
  const record = row();
  const result = calculateMetrics([record, { ...record }], 'payments-api');
  assert.equal(result.metrics.recordCount, 1);
  assert.equal(result.metrics.requests, 100);
  assert.deepEqual(result.quality, { duplicateCount: 1, invalidCount: 0, conflictingDuplicateCount: 0 });
});

test('missing latency is excluded and negative cost remains in net cost', () => {
  const result = calculateMetrics([
    row({ p95_ms: null, cost_usd: -10 }),
    row({ date: '2026-10-13', requests: 50, errors: 1, p95_ms: 200, cost_usd: 4 }),
  ]);
  assert.equal(result.metrics.averageP95Ms, 200);
  assert.equal(result.metrics.latencySamples, 1);
  assert.equal(result.metrics.missingLatencyCount, 1);
  assert.equal(result.metrics.costUsd, -6);
  assert.equal(result.metrics.negativeCostCount, 1);
});

test('service filtering normalizes casing and returns only matching metrics and quality counts', () => {
  const rows = [
    row({ service: 'Payments-API' }),
    row({ service: 'payments-api' }), // exact duplicate after service normalization
    row({ service: 'web-gateway', requests: 200, errors: 20, cost_usd: 2 }),
    row({ service: 'web-gateway', date: 'not-a-date' }), // attributable rejected row
  ];
  const payments = calculateMetrics(rows, 'PAYMENTS-API');
  assert.equal(payments.metrics.recordCount, 1);
  assert.equal(payments.metrics.requests, 100);
  assert.deepEqual(payments.quality, { duplicateCount: 1, invalidCount: 0, conflictingDuplicateCount: 0 });
  const gateway = calculateMetrics(rows, 'web-gateway');
  assert.equal(gateway.metrics.requests, 200);
  assert.deepEqual(gateway.quality, { duplicateCount: 0, invalidCount: 1, conflictingDuplicateCount: 0 });
});

test('error rate is computed from summed errors and requests', () => {
  const result = calculateMetrics([
    row({ requests: 100, errors: 10 }),
    row({ date: '2026-10-13', requests: 300, errors: 6 }),
  ]);
  assert.equal(result.metrics.errorRate, 16 / 400);
});

test('empty input yields zero totals and no latency value', () => {
  const result = calculateMetrics([]);
  assert.deepEqual(result.rows, []);
  assert.equal(result.metrics.errorRate, 0);
  assert.equal(result.metrics.costUsd, 0);
  assert.equal(result.metrics.averageP95Ms, null);
  assert.deepEqual(result.quality, { duplicateCount: 0, invalidCount: 0, conflictingDuplicateCount: 0 });
});

test('malformed records are rejected and counted, including invalid dates and numeric fields', () => {
  const malformed = [
    row({ date: '2026-02-30' }),
    row({ requests: '100' }),
    row({ errors: 101 }),
    row({ p95_ms: '120' }),
    row({ cost_usd: '5.00' }),
    row({ service: '  ' }),
    { date: '2026-10-12', service: 'reports' },
  ];
  const prepared = prepareRecords(malformed);
  assert.equal(prepared.rows.length, 0);
  assert.equal(prepared.invalidCount, malformed.length);
  assert.equal(prepared.qualityByService.get('payments-api').invalidCount, 5);
  assert.equal(prepared.qualityByService.get('reports').invalidCount, 1);
  assert.equal(validateRecord(row({ p95_ms: null })), true);
});

test('conflicting same-day records are retained and quality counts remain service scoped', () => {
  const records = [
    row(),
    row({ requests: 101 }),
    row({ service: 'search', requests: 50 }),
  ];
  const payments = calculateMetrics(records, 'payments-api');
  assert.equal(payments.metrics.recordCount, 2);
  assert.equal(payments.quality.conflictingDuplicateCount, 1);
  assert.equal(payments.quality.duplicateCount, 0);
  assert.equal(calculateMetrics(records, 'search').quality.conflictingDuplicateCount, 0);
});

test('costs are summed in integer cents to avoid floating point artifacts', () => {
  const result = calculateMetrics([
    row({ cost_usd: 0.1 }),
    row({ date: '2026-10-13', cost_usd: 0.2 }),
  ]);
  assert.equal(result.metrics.costUsd, 0.3);
});
