const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const rootDir = 'F:\\Web Design\\DocStudio';

const mimeTypes = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.wasm': 'application/wasm',
  '.gz': 'application/gzip',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.css': 'text/css',
  '.json': 'application/json',
  '.ttf': 'font/ttf'
};

let edgeProcess = null;

const server = http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/done') {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
      res.end('ok');
      console.log('\n================ OCR RESULT ================');
      try {
        const data = JSON.parse(body);
        console.log(JSON.stringify(data, null, 1));
        if (data.error) console.log('ERROR:', data.error);
      } catch (e) {
        console.log(body.slice(0, 2000));
      }
      if (edgeProcess) edgeProcess.kill();
      server.close();
      process.exit(0);
    });
    return;
  }

  let reqPath = decodeURI(req.url.split('?')[0]);
  if (reqPath === '/') reqPath = '/scratch/ocr_test.html';
  const filePath = path.join(rootDir, reqPath);

  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    const ext = path.extname(filePath).toLowerCase();
    res.setHeader('Content-Type', mimeTypes[ext] || 'application/octet-stream');
    res.setHeader('Access-Control-Allow-Origin', '*');
    fs.createReadStream(filePath).pipe(res);
  } else {
    res.statusCode = 404;
    res.end('Not found: ' + reqPath);
  }
});

server.listen(8765, () => {
  console.log('OCR server running at http://localhost:8765');
  const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  const args = [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    'http://localhost:8765/'
  ];
  edgeProcess = spawn(edgePath, args);
  setTimeout(() => { console.log('TIMEOUT'); if (edgeProcess) edgeProcess.kill(); server.close(); process.exit(1); }, 120000);
});
