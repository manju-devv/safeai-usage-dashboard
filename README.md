# Service usage dashboard

A small, dependency-free dashboard for the included 30-day service usage dataset.

## Run

Requires Node.js 18 or newer. From this directory, run:

```sh
npm start
```

Then open <http://localhost:3000>. Set `PORT` to use another port.

## API

- `GET /api/usage` returns normalized rows, summary metrics, service names, date range, and data-quality counts.
- `GET /api/usage?service=payments-api` returns the same information for one service.

Exact duplicate records are omitted from calculations. Different records for the same date and service are kept and flagged. Data-quality counts in a filtered response apply to that service; counts for records without a usable service name are included only in the all-services response.

Records are rejected if required fields are missing, the date is not a real `YYYY-MM-DD` date, service or region is blank, or numeric fields have invalid types or values. Requests and errors must be non-negative safe integers, errors cannot exceed requests, p95 latency must be null or a non-negative number, and cost must be finite and representable in cents. Rejected record counts are reported in data-quality information.

Null latency values are omitted from the average and counted as missing. Negative costs remain in net cost totals and are identified as possible credits. Cost is accumulated in integer cents. The three KPI cards show requests, error rate, and net cost; average daily p95 is shown as supporting information. This latency figure is the arithmetic mean of available daily p95 measurements, not a recomputed request-level p95.

The chart uses the complete date range from the valid dataset. A date with no record for the selected service is marked with a red × and breaks the line rather than being plotted as zero.

## Tests

```sh
npm test
```
