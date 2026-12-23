#!/usr/bin/env node
// Starts Zom's Feed by itself when you log in, and turns that off again.
//   npm run autostart -- on --lan       any options you'd give "npm start" go at the end
//   npm run autostart -- off
//   npm run autostart -- show --lan     only prints what "on" would write
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url))), APP = path.join(ROOT, 'server', 'index.mjs');
const xml = s => String(s).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
// systemd reads % and $ in a command as its own, and quotes keep paths with spaces in one piece.
const unit = s => `"${String(s).replace(/[\\"]/g, '\\$&').replace(/%/g, '%%').replace(/\$/g, '$$$$')}"`;

export function plan(platform, home, args, { node = process.execPath, app = APP, root = ROOT } = {}) {
  const cmd = [node, app, ...args];
  if (platform === 'linux') return {
    file: path.join(process.env.XDG_CONFIG_HOME || path.join(home, '.config'), 'systemd/user/zoms-feed.service'),
    text: `[Unit]\nDescription=Zom's Feed\n\n[Service]\nExecStart=${cmd.map(unit).join(' ')}\nWorkingDirectory=${root.replace(/%/g, '%%')}\nRestart=on-failure\nRestartSec=10\n\n[Install]\nWantedBy=default.target\n`,
    on: [['systemctl', '--user', 'daemon-reload'], ['systemctl', '--user', 'enable', '--now', 'zoms-feed.service'], ['systemctl', '--user', 'restart', 'zoms-feed.service']],
    off: [['systemctl', '--user', 'disable', '--now', 'zoms-feed.service']], see: 'journalctl --user -u zoms-feed -f',
  };
  if (platform === 'darwin') { const file = path.join(home, 'Library/LaunchAgents/com.zombeatzmedia.zoms-feed.plist'); return {
    file, text: `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>\n  <key>Label</key><string>com.zombeatzmedia.zoms-feed</string>\n  <key>ProgramArguments</key><array>${cmd.map(c => `<string>${xml(c)}</string>`).join('')}</array>\n  <key>WorkingDirectory</key><string>${xml(root)}</string>\n  <key>RunAtLoad</key><true/>\n  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>\n  <key>StandardOutPath</key><string>${xml(path.join(home, 'Library/Logs/zoms-feed.log'))}</string>\n  <key>StandardErrorPath</key><string>${xml(path.join(home, 'Library/Logs/zoms-feed.log'))}</string>\n</dict></plist>\n`,
    on: [['launchctl', 'unload', file], ['launchctl', 'load', '-w', file]], off: [['launchctl', 'unload', '-w', file]], see: 'tail -f ~/Library/Logs/zoms-feed.log',
  }; }
  if (platform === 'win32') { const q = s => `""${String(s).replace(/"/g, '')}""`; return {
    file: path.join(process.env.APPDATA || path.join(home, 'AppData/Roaming'), 'Microsoft/Windows/Start Menu/Programs/Startup/zoms-feed.vbs'),
    text: `' Starts Zom's Feed without a window.\r\nCreateObject("WScript.Shell").Run "${cmd.map(q).join(' ')}", 0, False\r\n`, on: [], off: [], see: '',
  }; }
  return null;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [what, ...args] = process.argv.slice(2), p = plan(process.platform, os.homedir(), args);
  if (!p) { console.error('Zom’s Feed doesn’t know how to start itself on this kind of computer.'); process.exit(1); }
  const run = (list, loud) => list.every(([c, ...a]) => { const r = spawnSync(c, a, { stdio: loud ? 'inherit' : 'ignore' }); return !r.error && (r.status === 0 || a.includes('unload')); });
  if (what === 'show') console.log(`${p.file}\n\n${p.text}`);
  else if (what === 'on') {
    fs.mkdirSync(path.dirname(p.file), { recursive: true }); fs.writeFileSync(p.file, p.text);
    if (!run(p.on, true)) { console.error(`Wrote ${p.file}, but couldn't turn it on.`); process.exit(1); }
    console.log(`Zom's Feed starts when you log in${process.platform === 'win32' ? ', from the next time on' : ', and is running now'}.\nTurn it off with: npm run autostart -- off${p.see ? `\nSee what it's doing: ${p.see}` : ''}`);
  } else if (what === 'off') {
    if (!fs.existsSync(p.file)) { console.log('It wasn’t on.'); process.exit(0); }
    run(p.off, false); fs.rmSync(p.file); console.log('Zom’s Feed no longer starts by itself.');
  } else console.log('Use: npm run autostart -- on [options], off, or show [options]');
}
