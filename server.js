const http = require('http');
const fs = require('fs');
const path = require('path');
const mime = {
  '.html':'text/html','.css':'text/css','.js':'application/javascript',
  '.json':'application/json','.svg':'image/svg+xml','.png':'image/png'
};
const root = 'C:\\Users\\31525\\Documents\\Codex\\2026-07-28\\ni-2\\outputs\\expense-tracker';
http.createServer((req, res) => {
  let f = req.url === '/' ? '/index.html' : req.url.split('?')[0];
  const fp = path.join(root, f);
  fs.readFile(fp, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not Found'); return; }
    const ext = path.extname(f);
    res.writeHead(200, {
      'Content-Type': mime[ext] || 'application/octet-stream',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-cache'
    });
    res.end(data);
  });
}).listen(8080, '0.0.0.0', () => console.log('Server running on http://0.0.0.0:8080'));
