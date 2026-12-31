const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const appDir = 'F:\\Web Design\\DocStudio\\app';

const mimeTypes = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.wasm': 'application/wasm',
  '.jpg': 'image/jpeg',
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
      try {
        const data = JSON.parse(body);
        if (data.png) {
          fs.writeFileSync(path.join(appDir, '..', 'scratch', 'cert_test.png'),
            Buffer.from(data.png.replace(/^data:image\/png;base64,/, ''), 'base64'));
          console.log('saved scratch/cert_test.png', data.w + 'x' + data.h);
        }
        if (data.error) console.log('ERROR:', data.error);
      } catch (e) { console.log('bad body', e.message); }
      if (edgeProcess) edgeProcess.kill();
      server.close();
      process.exit(0);
    });
    return;
  }

  let reqPath = decodeURI(req.url.split('?')[0]);
  if (reqPath === '/') reqPath = '/_render_test.html';
  const filePath = path.join(appDir, reqPath);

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

server.listen(8766, () => {
  console.log('render server at http://localhost:8766');
  const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  edgeProcess = spawn(edgePath, [
    '--headless=new', '--disable-gpu', '--no-sandbox',
    '--allow-file-access-from-files',
    'http://localhost:8766/'
  ]);
  setTimeout(() => { console.log('TIMEOUT'); if (edgeProcess) edgeProcess.kill(); server.close(); process.exit(1); }, 90000);
});
