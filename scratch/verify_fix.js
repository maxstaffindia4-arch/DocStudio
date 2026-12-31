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
  '.pdf': 'application/pdf',
  '.css': 'text/css',
  '.json': 'application/json'
};

let edgeProcess = null;

const server = http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/done') {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
      res.end('ok');
      console.log('\n================ RESULT FROM WORD FIX VERIFICATION ================');
      const data = JSON.parse(body);
      console.log(JSON.stringify(data, null, 2));
      if (data.screenshot) {
        const base64Data = data.screenshot.replace(/^data:image\/png;base64,/, '');
        const outImg = path.join(rootDir, 'test_files', 'fixed_screenshot.png');
        fs.writeFileSync(outImg, base64Data, 'base64');
        console.log('Saved screenshot to:', outImg);
      }
      if (edgeProcess) edgeProcess.kill();
      server.close();
      process.exit(0);
    });
    return;
  }

  let reqPath = decodeURI(req.url.split('?')[0]);
  if (reqPath === '/') reqPath = '/test_fix.html';
  const filePath = path.join(rootDir, reqPath);

  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    const ext = path.extname(filePath);
    res.setHeader('Content-Type', mimeTypes[ext] || 'application/octet-stream');
    res.setHeader('Access-Control-Allow-Origin', '*');
    fs.createReadStream(filePath).pipe(res);
  } else {
    res.statusCode = 404;
    res.end('Not found: ' + reqPath);
  }
});

server.listen(8765, () => {
  console.log('Test server running at http://localhost:8765');
  const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  const args = [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    'http://localhost:8765/test_fix.html'
  ];

  edgeProcess = spawn(edgePath, args);
});

