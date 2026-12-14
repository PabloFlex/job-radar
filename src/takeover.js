// Remplace une ancienne version de Job Radar qui tourne encore (démarrage auto, autre dossier…)
// Appelé quand le port est déjà pris. Ne touche qu'à un serveur qui répond comme Job Radar.
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { execSync, spawn } = require('child_process');

const sh = (cmd) => { try { return execSync(cmd, { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }).toString(); } catch { return ''; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function get(port, p, opts = {}) {
  return new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port, path: p, method: opts.method || 'GET', headers: opts.headers || {}, timeout: 2500 }, (res) => {
      let b = '';
      res.on('data', (c) => (b += c));
      res.on('end', () => { try { resolve({ code: res.statusCode, data: JSON.parse(b) }); } catch { resolve({ code: res.statusCode, data: null }); } });
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
    req.end();
  });
}

// Qui occupe le port ?
async function identify(port) {
  const v = await get(port, '/api/version');
  if (v && v.code === 200 && v.data && v.data.app === 'job-radar') return v.data;
  const s = await get(port, '/api/state');
  if (s && s.data && Array.isArray(s.data.apps) && s.data.config) return { app: 'job-radar', version: 'ancienne', root: null };
  return null;
}

// Fichier de démarrage auto et dossier vers lequel il pointe
function autostartInfo() {
  let file, root = null;
  if (process.platform === 'win32') {
    file = path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'JobRadar.vbs');
    if (fs.existsSync(file)) { const m = fs.readFileSync(file).toString('utf16le').match(/CurrentDirectory = "(.*)"/); if (m) root = m[1].replace(/""/g, '"'); }
  } else if (process.platform === 'darwin') {
    file = path.join(os.homedir(), 'Library', 'LaunchAgents', 'com.jobradar.app.plist');
    if (fs.existsSync(file)) { const m = fs.readFileSync(file, 'utf8').match(/<key>WorkingDirectory<\/key><string>(.*?)<\/string>/); if (m) root = m[1]; }
  } else {
    file = path.join(os.homedir(), '.config', 'autostart', 'job-radar.desktop');
    if (fs.existsSync(file)) { const m = fs.readFileSync(file, 'utf8').match(/Exec=(.*?)(\/scripts)?\/run-loop\.sh/); if (m) root = m[1]; }
  }
  return { file, root, installed: !!file && fs.existsSync(file) };
}

function stopAutostartLoop() {
  if (process.platform === 'win32') {
    sh(`powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \\"Name='wscript.exe'\\" | Where-Object { $_.CommandLine -like '*JobRadar.vbs*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"`);
  } else if (process.platform === 'darwin') {
    const a = autostartInfo();
    if (a.installed) sh(`launchctl unload "${a.file}"`);
  } else {
    sh('pkill -f "run-loop.sh"');
  }
}

function pidsOnPort(port) {
  if (process.platform === 'win32') {
    return [...new Set(sh('netstat -ano -p tcp').split(/\r?\n/).filter((l) => /LISTENING/i.test(l) && new RegExp(`[:.]${port}\\s`).test(l)).map((l) => l.trim().split(/\s+/).pop()).filter((p) => /^\d+$/.test(p) && p !== '0'))];
  }
  return sh(`lsof -nP -iTCP:${port} -sTCP:LISTEN -t`).split(/\s+/).filter(Boolean);
}

// Dossier d'où tourne un process (pour retrouver config + données de l'ancienne version)
function rootOfPid(pid) {
  let dir = '';
  if (process.platform === 'linux') { try { dir = fs.readlinkSync(`/proc/${pid}/cwd`); } catch {} }
  else if (process.platform === 'darwin') { const m = sh(`lsof -a -p ${pid} -d cwd -Fn`).match(/^n(.*)$/m); if (m) dir = m[1]; }
  else {
    const cl = sh(`powershell -NoProfile -Command "(Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}').CommandLine"`);
    const m = cl.match(/"?([A-Za-z]:\\[^"]*?)[\\/]src[\\/]server\.js/);
    if (m) return m[1];
  }
  if (!dir) return null;
  return fs.existsSync(path.join(dir, 'src', 'server.js')) ? dir : fs.existsSync(path.join(dir, '..', 'src', 'server.js')) ? path.resolve(dir, '..') : null;
}

function killPids(pids) {
  for (const pid of pids) {
    if (Number(pid) === process.pid) continue;
    if (process.platform === 'win32') sh(`taskkill /PID ${pid} /F`);
    else try { process.kill(Number(pid), 'SIGTERM'); } catch {}
  }
}

async function waitPort(port, free, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const up = !!(await get(port, '/api/version')) || !!(await get(port, '/api/state'));
    if (up !== free) return true;
    await sleep(500);
  }
  return false;
}

function copyRec(src, dst) {
  if (!fs.existsSync(src)) return;
  if (fs.statSync(src).isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const f of fs.readdirSync(src)) copyRec(path.join(src, f), path.join(dst, f));
  } else if (!fs.existsSync(dst) || fs.statSync(src).mtimeMs > fs.statSync(dst).mtimeMs) fs.copyFileSync(src, dst);
}

// Récupère config, données et CV de l'ancien dossier
function migrate(oldRoot, newRoot) {
  if (!oldRoot || path.resolve(oldRoot) === path.resolve(newRoot) || !fs.existsSync(oldRoot)) return false;
  let done = false;
  fs.mkdirSync(newRoot, { recursive: true });
  if (fs.existsSync(path.join(oldRoot, 'config.json')) && !fs.existsSync(path.join(newRoot, 'config.json'))) {
    fs.copyFileSync(path.join(oldRoot, 'config.json'), path.join(newRoot, 'config.json'));
    done = true;
  }
  const db = path.join(newRoot, 'data', 'db.json');
  if (fs.existsSync(path.join(oldRoot, 'data')) && !fs.existsSync(db)) { copyRec(path.join(oldRoot, 'data'), path.join(newRoot, 'data')); done = true; }
  if (fs.existsSync(path.join(oldRoot, 'cv'))) copyRec(path.join(oldRoot, 'cv'), path.join(newRoot, 'cv'));
  if (done) console.log(`  ↪ Config et données reprises depuis ${oldRoot}`);
  return done;
}

/**
 * @returns 'same'       : la même version tourne déjà (rien à faire)
 *          'foreign'    : le port est pris par autre chose
 *          'autostart'  : l'ancienne version est remplacée, la nouvelle tourne via le démarrage auto
 *          'restart'    : l'ancienne version est arrêtée, il faut relancer ce process
 */
async function takeover(port, myRoot, myVersion) {
  const info = await identify(port);
  if (!info) return 'foreign';
  if (info.version === myVersion && info.root && path.resolve(info.root) === path.resolve(myRoot)) return 'same';

  console.log(`  ↻ Une ancienne version de Job Radar tourne encore (${info.version}${info.root ? ', ' + info.root : ''}) : je la remplace…`);
  const auto = autostartInfo();
  const pids = pidsOnPort(port);
  const oldRoot = info.root || pids.map(rootOfPid).find(Boolean) || auto.root;

  stopAutostartLoop();
  if (info.version !== 'ancienne') await get(port, '/api/shutdown', { method: 'POST', headers: { 'x-job-radar': 'takeover' } });
  if (!(await waitPort(port, true, 4000))) { killPids(pidsOnPort(port).concat(pids)); await waitPort(port, true, 5000); }

  migrate(oldRoot, myRoot);

  if (auto.installed) {
    // Repointe le démarrage auto vers ce dossier et le lance tout de suite
    try { require('./autostart').install({ start: true }); } catch (e) { console.error(e.message); }
    if (process.platform === 'win32') spawn('wscript.exe', [auto.file], { detached: true, stdio: 'ignore' }).unref();
    else if (process.platform !== 'darwin') spawn(path.join(myRoot, 'run-loop.sh'), ['--no-open'], { detached: true, stdio: 'ignore', cwd: myRoot }).unref();
    if (await waitPort(port, false, 20000)) return 'autostart';
  }
  return 'restart';
}

module.exports = { takeover };
