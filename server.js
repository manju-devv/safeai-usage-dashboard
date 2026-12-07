const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { calculateMetrics, prepareRecords } = require('./usage');

const PORT = Number(process.env.PORT) || 3000;
const DATA_PATH = path.join(__dirname, 'service-usage.json');
const PAGE_PATH = path.join(__dirname, 'index.html');

function loadData() {
  return JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
}

function send(response, status, type, body) {
  response.writeHead(status, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store' });
  response.end(body);
}

const server = http.createServer((request, response) => {
  const url = new URL(request.url, `http://${request.headers.host || 'localhost'}`);

  try {
    if (url.pathname === '/api/usage') {
      const service = (url.searchParams.get('service') || 'all').trim().toLowerCase();
      const rawRows = loadData();
      const prepared = prepareRecords(rawRows);
      const availableServices = [...new Set(prepared.rows.map((row) => row.service))].sort();
      if (service !== 'all' && !availableServices.includes(service)) {
        return send(response, 400, 'application/json', JSON.stringify({ error: 'Unknown service', availableServices }));
      }
      const result = calculateMetrics(rawRows, service);
      const allRows = prepared.rows;
      const startDate = allRows.reduce((min, row) => row.date < min ? row.date : min, allRows[0]?.date || null);
      const endDate = allRows.reduce((max, row) => row.date > max ? row.date : max, allRows[0]?.date || null);
      const dates = [];
      if (startDate && endDate) {
        for (let date = new Date(`${startDate}T00:00:00.000Z`); date <= new Date(`${endDate}T00:00:00.000Z`); date.setUTCDate(date.getUTCDate() + 1)) {
          dates.push(date.toISOString().slice(0, 10));
        }
      }
      return send(response, 200, 'application/json', JSON.stringify({
        ...result,
        services: availableServices,
        dates,
        dateRange: startDate ? { start: startDate, end: endDate } : null,
      }));
    }

    if (url.pathname === '/' || url.pathname === '/index.html') {
      return send(response, 200, 'text/html', fs.readFileSync(PAGE_PATH, 'utf8'));
    }

    return send(response, 404, 'text/plain', 'Not found');
  } catch (error) {
    console.error(error);
    return send(response, 500, 'application/json', JSON.stringify({ error: 'Unable to load usage data' }));
  }
});

server.listen(PORT, '127.0.0.1', () => console.log(`Usage dashboard running at http://localhost:${PORT}`));
