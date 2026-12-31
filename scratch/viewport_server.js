const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const appDir = 'F:\\Web Design\\DocStudio\\app';
const W = parseInt(process.argv[2] || '1280', 10);
const H = parseInt(process.argv[3] || '800', 10);

const mimeTypes = {
  '.html': 'text/html', '.js': 'application/javascript', '.wasm': 'application/wasm',
  '.jpg': 'image/jpeg', '.png': 'image/png', '.css': 'text/css',
  '.json': 'application/json', '.ttf': 'font/ttf', '.woff2': 'font/woff2',
  '.ico': 'image/x-icon', '.pdf': 'application/pdf'
};

let edgeProcess = null;

const server = http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/done') {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => {
      res.end('ok');
      console.log('=== viewport', W + 'x' + H, '===');
      console.log(body);
      if (edgeProcess) edgeProcess.kill();
      server.close();
      process.exit(0);
    });
    return;
  }
  let reqPath = decodeURI(req.url.split('?')[0]);
  if (reqPath === '/') reqPath = '/_vtest.html';
  const filePath = path.join(appDir, reqPath);
  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    res.setHeader('Content-Type', mimeTypes[path.extname(filePath).toLowerCase()] || 'application/octet-stream');
    res.setHeader('Access-Control-Allow-Origin', '*');
    fs.createReadStream(filePath).pipe(res);
  } else { res.statusCode = 404; res.end('nf'); }
});

server.listen(8767, () => {
  const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  edgeProcess = spawn(edgePath, [
    '--headless=new', '--disable-gpu', '--no-sandbox',
    '--window-size=' + W + ',' + H,
    'http://localhost:8767/'
  ]);
  setTimeout(() => { console.log('TIMEOUT'); if (edgeProcess) edgeProcess.kill(); server.close(); process.exit(1); }, 30000);
});
