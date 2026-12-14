// Démarrage automatique de Job Radar à l'ouverture de session (Windows / macOS / Linux)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execSync } = require('child_process');
const config = require('./config');

const LOG = path.join(config.DATA_DIR, 'job-radar.log');
const SERVER = path.join(config.ROOT, 'src', 'server.js');

function files() {
  if (process.platform === 'win32') return path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'JobRadar.vbs');
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'LaunchAgents', 'com.jobradar.app.plist');
  return path.join(os.homedir(), '.config', 'autostart', 'job-radar.desktop');
}

// Commande qui lance Job Radar : l'appli elle-même si empaquetée, sinon node + server.js
function command() {
  if (config.SEA) return [process.execPath];
  if (process.env.JR_LAUNCHER) return [process.env.JR_LAUNCHER];
  return [process.execPath, SERVER];
}

const installed = () => fs.existsSync(files());
// Un Mac lance une appli téléchargée depuis un dossier temporaire tant qu'elle n'est pas dans Applications
const translocated = () => /\/AppTranslocation\//.test(process.env.JR_LAUNCHER || '');

function install({ start = false } = {}) {
  fs.mkdirSync(config.DATA_DIR, { recursive: true });
  const file = files();
  const cmd = command();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (process.platform === 'win32') {
    const vb = (s) => '"' + s.replace(/"/g, '""') + '"';
    const q = (s) => `"${s}"`;
    // .exe sans console : lancé directement. Sinon via cmd caché, avec le journal dans data/
    const run = (extra) => config.SEA ? `${cmd.map(q).join(' ')}${extra}` : `cmd /c "${cmd.map(q).join(' ')}${extra} >> "${LOG}" 2>&1"`;
    const content = [
      'Set sh = CreateObject("WScript.Shell")',
      `sh.CurrentDirectory = ${vb(config.HOME)}`,
      // relance en cas de plantage ; s'arrête si on quitte Job Radar (code 0)
      `rc = sh.Run(${vb(run(''))}, 0, True)`,
      'Do While rc <> 0',
      '  WScript.Sleep 15000',
      `  rc = sh.Run(${vb(run(' --no-open'))}, 0, True)`,
      'Loop'
    ].join('\r\n');
    // UTF-16 avec BOM : gère les chemins avec accents
    fs.writeFileSync(file, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(content, 'utf16le')]));
  } else if (process.platform === 'darwin') {
    const x = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    fs.writeFileSync(file, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.jobradar.app</string>
  <key>ProgramArguments</key><array>${cmd.map((c) => `<string>${x(c)}</string>`).join('')}</array>
  <key>WorkingDirectory</key><string>${x(config.HOME)}</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>StandardOutPath</key><string>${x(LOG)}</string>
  <key>StandardErrorPath</key><string>${x(LOG)}</string>
</dict></plist>`);
    // chargé à la prochaine ouverture de session ; tout de suite seulement si demandé
    try { execSync(`launchctl unload "${file}" 2>/dev/null`); } catch {}
    if (start) try { execSync(`launchctl load "${file}"`); } catch {}
  } else {
    const wrapper = path.join(config.HOME, 'run-loop.sh');
    const q = cmd.map((c) => `"${c}"`).join(' ');
    fs.writeFileSync(wrapper, `#!/usr/bin/env bash\ncd "${config.HOME}"\nARGS=""\nwhile true; do\n  ${q} $ARGS >> "${LOG}" 2>&1\n  [ $? -eq 0 ] && break\n  ARGS="--no-open"\n  sleep 5\ndone\n`);
    fs.chmodSync(wrapper, 0o755);
    fs.writeFileSync(file, `[Desktop Entry]\nType=Application\nName=Job Radar\nExec=${wrapper}\nX-GNOME-Autostart-enabled=true\nNoDisplay=false\nComment=Tracker de candidatures en temps réel\n`);
  }
  return file;
}

function remove() {
  const file = files();
  if (process.platform === 'darwin') { try { execSync(`launchctl unload "${file}" 2>/dev/null`); } catch {} }
  if (fs.existsSync(file)) fs.unlinkSync(file);
  return file;
}

module.exports = { install, remove, installed, translocated, files };
