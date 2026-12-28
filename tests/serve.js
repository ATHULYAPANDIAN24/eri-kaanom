/* A small web server for the tests and the tools: node tests/serve.js <port> <folder> [more folders] */
const http = require('http'), fs = require('fs'), path = require('path');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
module.exports = (port, ...dirs) => new Promise(done => { const s = http.createServer((q, r) => {
  const name = decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html');
  for (const d of dirs) { const f = path.join(d, name); if (f.startsWith(d) && fs.existsSync(f) && fs.statSync(f).isFile()) return r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(fs.readFileSync(f)); }
  r.writeHead(404).end();
}).listen(port, () => done(s)); });
if (require.main === module) module.exports(+process.argv[2], ...process.argv.slice(3).map(d => path.resolve(d)));
