'use strict';

// The self-update cannot replace the files of a running bridge from inside it,
// so the bridge writes a batch file, starts it and exits. The batch file waits
// for the port, copies the new files over the old ones and starts the bridge
// again. Kept apart from the bridge so scripts/parser-test.js can check it.

const fs = require('fs');
const path = require('path');

// cmd.exe reads a batch file in the console code page, so a path written into it
// breaks on the first "ł" (C:\Users\Mikołaj). The script therefore names no path:
// they arrive as environment variables, which Windows keeps in Unicode.
//   MXDEV_PKG     the unpacked new version
//   MXDEV_BACKUP  the files it replaces, as they were
//   MXDEV_APP     the installed tool
//   MXDEV_NODE    the node.exe the bridge runs on
//
// Delays use `ping` instead of `timeout`: timeout exits immediately when the
// console has no usable stdin (which is how this script gets launched), and
// that would let the new bridge start while the old one still holds the port.
function buildUpdateScript(o) {
  const plain = (v) => String(v).replace(/[^\w.-]/g, '');
  const from = plain(o.currentVersion);
  const to = plain(o.latestVersion);
  // Without /R and /W robocopy retries a locked file a million times, 30 s apart.
  const copy = (src) => `robocopy "%${src}%" "%MXDEV_APP%" /E /R:3 /W:2 /NFL /NDL /NJH /NJS >nul`;
  return [
    '@echo off',
    'title MxDev Swiss Tool Updater',
    'color 0B',
    'echo ==============================================================',
    `echo   MxDev Swiss Tool - updating v${from} to v${to}`,
    'echo ==============================================================',
    'echo Waiting for the old bridge to stop...',
    'set WAIT_COUNT=0',
    ':wait_port',
    'ping -n 2 127.0.0.1 >nul',
    `netstat -aon | find ":${o.port} " | find "LISTENING" >nul`,
    'if errorlevel 1 goto :port_free',
    'set /a WAIT_COUNT+=1',
    'if %WAIT_COUNT% lss 30 goto :wait_port',
    ':port_free',
    'echo Copying new files...',
    copy('MXDEV_PKG'),
    'if errorlevel 8 goto :copy_failed',
    'echo Starting the updated bridge...',
    'call :start_bridge',
    'echo.',
    `echo Update to v${to} complete. This window will close in a few seconds.`,
    'ping -n 6 127.0.0.1 >nul',
    'exit',
    ':copy_failed',
    'echo.',
    'echo [!] Copying files failed (robocopy error). The tool was NOT updated.',
    `echo     Putting v${from} back...`,
    copy('MXDEV_BACKUP'),
    `if errorlevel 8 echo [!] Some files of v${from} could not be put back.`,
    'call :start_bridge',
    'echo     You can update manually: download the ZIP from',
    `echo     https://github.com/${o.repo}/releases`,
    'echo     and unpack it over this folder.',
    'pause',
    'exit 1',
    ':start_bridge',
    // The IMAGENAME filter matters: by now that window may have closed by
    // itself, and Windows could have handed its PID to an unrelated process.
    o.oldWindowPid ? `taskkill /f /fi "PID eq ${Number(o.oldWindowPid)}" /fi "IMAGENAME eq cmd.exe" >nul 2>&1`
                   : 'rem This bridge was not started by the launcher - no window of ours to close.',
    'cd /d "%MXDEV_APP%"',
    // /c (not /k) so the window closes on its own when the bridge shuts down
    // for the next update; `|| pause` keeps it visible if the bridge crashes.
    'start "Mendix Observability Agent" cmd /c ""%MXDEV_NODE%" server\\mendix-observability-bridge.js || pause"',
    'exit /b',
    ''
  ].join('\r\n');
}

// Copies every installed file the package is about to replace into backupDir, so
// a copy that stops half way can be undone. A file that cannot be written is
// reported here, while the running bridge can still say so and nothing has
// changed yet. Not fs.cpSync: in Node 22 it mangles non-ASCII paths on Windows.
function backupReplacedFiles(pkgDir, appRoot, backupDir) {
  const walk = (rel) => {
    fs.readdirSync(path.join(pkgDir, rel), { withFileTypes: true }).forEach(e => {
      const name = path.join(rel, e.name);
      if (e.isDirectory()) return walk(name);
      const installed = path.join(appRoot, name);
      if (!fs.existsSync(installed)) return;
      // robocopy replaces a file with the read-only attribute, so that one is fine
      if (fs.statSync(installed).mode & 0o200) {
        try {
          fs.closeSync(fs.openSync(installed, 'r+'));
        } catch (err) {
          throw new Error(`${name} cannot be replaced (${err.code}). Close the program that uses it, then update again. Nothing was changed.`);
        }
      }
      const saved = path.join(backupDir, name);
      fs.mkdirSync(path.dirname(saved), { recursive: true });
      fs.copyFileSync(installed, saved);
    });
  };
  walk('');
}

module.exports = { buildUpdateScript, backupReplacedFiles };
