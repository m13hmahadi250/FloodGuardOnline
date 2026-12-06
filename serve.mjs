// Serve the bundled dist directory on loopback so the browser can load modules, assets and gamepad input.
import http from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
const root = fileURLToPath(new URL('./dist/', import.meta.url));
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gltf': 'model/gltf+json',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.woff2': 'font/woff2',
};
const server = http.createServer(async (req, res) => {
  try {
    const route = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const file = path.resolve(root, '.' + (route === '/' ? '/index.html' : route));
    if (!file.startsWith(root)) {
      res.writeHead(403).end();
      return;
    }
    const info = await stat(file);
    if (!info.isFile()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {
      'Content-Type': types[path.extname(file)] || 'application/octet-stream',
      'Content-Length': info.size,
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    createReadStream(file)
      .on('error', () => res.destroy())
      .pipe(res);
  } catch {
    res.writeHead(404).end();
  }
});
let port = 3000;
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE' && port < 3010) {
    server.listen(++port, '127.0.0.1');
    return;
  }
  console.error(e.message);
  process.exitCode = 1;
});
server.on('listening', () => {
  const url = 'http://127.0.0.1:' + port;
  console.log(
    'Bangladesh Flood Rescue is running at ' +
      url +
      '\nKeep this window open while playing. Press Ctrl+C to stop.',
  );
  if (process.argv.includes('--open') && process.platform === 'win32')
    spawn('explorer.exe', [url], { stdio: 'ignore' }).unref();
});
server.listen(port, '127.0.0.1');
