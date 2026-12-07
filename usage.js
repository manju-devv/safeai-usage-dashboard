const REQUIRED_FIELDS = ['date', 'service', 'region', 'requests', 'errors', 'p95_ms', 'cost_usd'];

function normalizeService(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function validateRecord(source) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) return false;
  if (REQUIRED_FIELDS.some((field) => !Object.hasOwn(source, field))) return false;
  if (!validDate(source.date) || !normalizeService(source.service) || typeof source.region !== 'string' || !source.region.trim()) return false;
  if (!Number.isSafeInteger(source.requests) || source.requests < 0) return false;
  if (!Number.isSafeInteger(source.errors) || source.errors < 0 || source.errors > source.requests) return false;
  if (source.p95_ms !== null && (!Number.isFinite(source.p95_ms) || source.p95_ms < 0)) return false;
  return Number.isFinite(source.cost_usd) && Number.isSafeInteger(Math.round(source.cost_usd * 100));
}

function normalizeRecord(record) {
  return {
    ...record,
    service: normalizeService(record.service),
    region: record.region.trim(),
  };
}

function recordKey(record) {
  return JSON.stringify(REQUIRED_FIELDS.map((field) => record[field]));
}

function prepareRecords(input) {
  if (!Array.isArray(input)) throw new TypeError('Usage data must be an array');

  const seen = new Set();
  const rows = [];
  const qualityByService = new Map();
  let duplicateCount = 0;
  let invalidCount = 0;

  const qualityFor = (service) => {
    if (!qualityByService.has(service)) qualityByService.set(service, { duplicateCount: 0, invalidCount: 0, conflictingDuplicateCount: 0 });
    return qualityByService.get(service);
  };

  for (const source of input) {
    const service = source && typeof source === 'object' ? normalizeService(source.service) : '';
    if (!validateRecord(source)) {
      invalidCount += 1;
      if (service) qualityFor(service).invalidCount += 1;
      continue;
    }
    const row = normalizeRecord(source);
    const key = recordKey(row);
    if (seen.has(key)) {
      duplicateCount += 1;
      qualityFor(row.service).duplicateCount += 1;
      continue;
    }
    seen.add(key);
    rows.push(row);
  }

  const byDayAndService = new Map();
  for (const row of rows) {
    const key = `${row.date}\u0000${row.service}`;
    byDayAndService.set(key, (byDayAndService.get(key) || 0) + 1);
  }
  for (const [key, count] of byDayAndService) {
    if (count > 1) {
      const service = key.slice(key.indexOf('\u0000') + 1);
      qualityFor(service).conflictingDuplicateCount += count - 1;
    }
  }

  return { rows, duplicateCount, invalidCount, qualityByService };
}

function calculateMetrics(input, service = 'all') {
  const prepared = prepareRecords(input);
  const selectedService = service === 'all' ? 'all' : normalizeService(service);
  const rows = selectedService === 'all' ? prepared.rows : prepared.rows.filter((row) => row.service === selectedService);
  const sum = (field) => rows.reduce((total, row) => total + (Number.isFinite(row[field]) ? row[field] : 0), 0);
  const costCents = rows.reduce((total, row) => total + Math.round(row.cost_usd * 100), 0);
  const latencyRows = rows.filter((row) => Number.isFinite(row.p95_ms));
  const negativeCostCount = rows.filter((row) => row.cost_usd < 0).length;
  const quality = selectedService === 'all'
    ? { duplicateCount: prepared.duplicateCount, invalidCount: prepared.invalidCount,
        conflictingDuplicateCount: [...prepared.qualityByService.values()].reduce((total, item) => total + item.conflictingDuplicateCount, 0) }
    : prepared.qualityByService.get(selectedService) || { duplicateCount: 0, invalidCount: 0, conflictingDuplicateCount: 0 };

  return {
    rows,
    metrics: {
      requests: sum('requests'),
      errors: sum('errors'),
      errorRate: sum('requests') ? sum('errors') / sum('requests') : 0,
      costUsd: costCents / 100,
      averageP95Ms: latencyRows.length
        ? latencyRows.reduce((total, row) => total + row.p95_ms, 0) / latencyRows.length
        : null,
      latencySamples: latencyRows.length,
      missingLatencyCount: rows.length - latencyRows.length,
      negativeCostCount,
      recordCount: rows.length,
    },
    quality,
  };
}

module.exports = { calculateMetrics, prepareRecords, validDate, validateRecord };
