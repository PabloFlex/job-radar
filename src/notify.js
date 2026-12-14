// Notifications système, sans dépendance obligatoire
// macOS : AppleScript · Windows : toast PowerShell (ou node-notifier) · Linux : node-notifier / notify-send
const { execFile } = require('child_process');
const config = require('./config');

let notifier = null;
if (!config.SEA && !(process.platform === 'darwin' && config.PACKAGED)) {
  try { notifier = require('node-notifier'); } catch { /* optionnel */ }
}

const WIN_TOAST = `
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null
$x = New-Object Windows.Data.Xml.Dom.XmlDocument
$e = [System.Security.SecurityElement]
$x.LoadXml('<toast><visual><binding template="ToastGeneric"><text>' + $e::Escape($env:JR_T) + '</text><text>' + $e::Escape($env:JR_M) + '</text></binding></visual></toast>')
$app = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe'
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($app).Show([Windows.UI.Notifications.ToastNotification]::new($x))
`;

function notify(title, message, onClick) {
  message = String(message || '').slice(0, 220);
  try {
    if (notifier) {
      return notifier.notify({ title, message, sound: true, wait: true, appID: 'Job Radar' }, (err, response) => {
        if (!err && response && /activate|click/i.test(String(response)) && onClick) onClick();
      });
    }
    if (process.platform === 'darwin') {
      const q = (s) => '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, ' ') + '"';
      return execFile('osascript', ['-e', `display notification ${q(message)} with title ${q(title)} sound name "Glass"`], () => {});
    }
    if (process.platform === 'win32') {
      // texte passé par variables d'environnement : pas d'injection possible dans le script
      return execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', WIN_TOAST],
        { windowsHide: true, env: { ...process.env, JR_T: title, JR_M: message } }, () => {});
    }
    execFile('notify-send', ['-a', 'Job Radar', title, message], () => {});
  } catch (e) { console.error('[notif]', e.message); }
}

module.exports = { notify };
