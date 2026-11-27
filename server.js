// tv-admin: status + restart console for the home TV stack
// (dt295-serve, Mirakurun, tv-web) on koichi-home.
// Runs as a SYSTEM scheduled task so its schtasks calls can
// stop/start the other SYSTEM tasks. Node, no dependencies.
const http = require('http');
const net = require('net');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const PORT = 40774;
const LOG_FILE = path.join(__dirname, 'tv-admin.log');
const logLines = [];
let restarting = false;
let lastResult = '(まだ実行していません)';

function log(msg) {
  const line = new Date().toISOString() + ' ' + msg;
  logLines.push(line);
  if (logLines.length > 80) logLines.shift();
  try { fs.appendFileSync(LOG_FILE, line + '\n'); } catch (e) {}
  console.log(line);
}

function tcpCheck(port) {
  return new Promise((resolve) => {
    const s = net.connect({ host: '127.0.0.1', port, timeout: 2500 });
    s.on('connect', () => { s.end(); resolve(true); });
    s.on('error', () => resolve(false));
    s.on('timeout', () => { s.destroy(); resolve(false); });
  });
}

function httpCheck(url) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: 3000 }, (r) => {
      r.resume();
      resolve(r.statusCode >= 200 && r.statusCode < 500);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}

async function getStatus() {
  const [serve, mira, web] = await Promise.all([
    tcpCheck(41200),
    httpCheck('http://127.0.0.1:40772/api/status'),
    httpCheck('http://127.0.0.1:40773/'),
  ]);
  return { serve, mira, web };
}

function schtasks(args) {
  return new Promise((resolve) => {
    execFile('schtasks', args, { windowsHide: true, timeout: 30000, encoding: 'buffer' }, (err, stdoutBuf) => {
      // schtasks on Japanese Windows outputs Shift_JIS; decode it properly.
      let out = '';
      try { out = new TextDecoder('shift_jis').decode(stdoutBuf || Buffer.alloc(0)).trim().split('\n')[0] || ''; }
      catch (e) { out = ''; }
      log('schtasks ' + args.join(' ') + ' -> ' + (err ? 'ERR ' : 'OK ') + out);
      resolve(!err);
    });
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function restartStack() {
  if (restarting) return;
  restarting = true;
  log('=== TV stack restart started ===');
  try {
    await schtasks(['/End', '/TN', 'mirakurun']);
    await schtasks(['/End', '/TN', 'dt295-serve']);
    await sleep(2000);
    await schtasks(['/Run', '/TN', 'dt295-serve']);
    await sleep(3000);
    await schtasks(['/Run', '/TN', 'mirakurun']);
    let ok = false;
    for (let i = 0; i < 30; i++) {
      await sleep(3000);
      if (await httpCheck('http://127.0.0.1:40772/api/status')) { ok = true; break; }
    }
    lastResult = ok ? '再起動完了: Mirakurun応答OK (' + new Date().toLocaleString('ja-JP') + ')'
                    : '要注意: Mirakurunが90秒以内に応答しませんでした (' + new Date().toLocaleString('ja-JP') + ')';
    log('=== restart finished: ' + (ok ? 'mirakurun up' : 'mirakurun NOT up') + ' ===');
  } finally {
    restarting = false;
  }
}

async function restartWeb() {
  if (restarting) return;
  restarting = true;
  log('=== tv-web restart started ===');
  try {
    await schtasks(['/End', '/TN', 'tv-web']);
    await sleep(1500);
    await schtasks(['/Run', '/TN', 'tv-web']);
    await sleep(2000);
    const ok = await httpCheck('http://127.0.0.1:40773/');
    lastResult = ok ? 'tv-web再起動完了 (' + new Date().toLocaleString('ja-JP') + ')'
                    : '要注意: tv-webが応答しません (' + new Date().toLocaleString('ja-JP') + ')';
    log('=== tv-web restart finished: ' + (ok ? 'up' : 'NOT up') + ' ===');
  } finally {
    restarting = false;
  }
}

function page(status) {
  const dot = (b) => b ? '<span style="color:#1a7f37">● 正常</span>' : '<span style="color:#cf222e">● 停止</span>';
  const logs = logLines.slice(-20).join('\n') || '(ログなし)';
  return '<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>TV管理</title><style>body{font-family:sans-serif;margin:24px;max-width:560px}' +
    'table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:8px 14px}' +
    'button{font-size:17px;padding:12px 20px;margin:8px 4px;border-radius:8px;border:1px solid #888;background:#f3f3f3}' +
    'pre{background:#111;color:#ddd;padding:12px;overflow:auto;font-size:12px;max-height:300px}</style></head><body>' +
    '<h1>TVスタック管理</h1>' +
    '<table><tr><th>サービス</th><th>状態</th></tr>' +
    '<tr><td>dt295-serve（チューナー）</td><td>' + dot(status.serve) + '</td></tr>' +
    '<tr><td>Mirakurun</td><td>' + dot(status.mira) + '</td></tr>' +
    '<tr><td>tv-web（Webプレーヤー）</td><td>' + dot(status.web) + '</td></tr></table>' +
    '<p>最終結果: ' + lastResult + (restarting ? '（再起動を実行中…）' : '') + '</p>' +
    '<form method="post" action="/restart-stack" onsubmit="return confirm(\'TVスタック全体を再起動します。視聴中の番組は止まります。よろしいですか?\')">' +
    '<button type="submit">TVスタックを再起動</button></form>' +
    '<form method="post" action="/restart-web" onsubmit="return confirm(\'Webプレーヤーだけを再起動します。よろしいですか?\')">' +
    '<button type="submit">Webプレーヤーだけ再起動</button></form>' +
    '<p><a href="/">状態を更新</a> ／ <a href="https://tv.example.com">TVを見る</a> ／ <a href="https://portal.example.com">ポータルへ</a></p>' +
    '<h3>ログ</h3><pre>' + logs.replace(/</g, '&lt;') + '</pre>' +
    '</body></html>';
}

const server = http.createServer(async (req, res) => {
  let pathname;
  try { pathname = new URL(req.url, 'http://localhost').pathname; }
  catch (e) { res.writeHead(400); res.end(); return; }

  if (req.method === 'GET' && pathname === '/') {
    const status = await getStatus();
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(page(status));
  } else if (req.method === 'GET' && pathname === '/api/status') {
    const status = await getStatus();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ...status, restarting, lastResult }));
  } else if (req.method === 'POST' && pathname === '/restart-stack') {
    restartStack();
    res.writeHead(303, { Location: '/' });
    res.end();
  } else if (req.method === 'POST' && pathname === '/restart-web') {
    restartWeb();
    res.writeHead(303, { Location: '/' });
    res.end();
  } else { res.writeHead(404); res.end('not found'); }
});

server.listen(PORT, '0.0.0.0', () => {
  log('tv-admin listening on port ' + PORT);
});
