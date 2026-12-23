'use strict';

// Finds the deployment folder in the command line of a running Mendix runtime
// (Studio Pro starts `javaw.exe … -jar "…\runtimelauncher.jar" "C:\…\deployment"`).
// An apostrophe is an ordinary character in a Windows path (C:\Users\O'Brien),
// so only the quote that opened the path can close it.
function deploymentPathOf(cmdLine) {
  const line = String(cmdLine || '');
  const m = line.match(/runtimelauncher\.jar["']?\s+(?:"([^"]+)"|'([^']+)'|([^"'\s].*))/i) ||
            line.match(/"([^"]+\\deployment)\\?"/i) ||
            line.match(/([a-z]:\\[^"]*\\deployment)\b/i);
  if (!m) return null;
  // Without quotes nothing marks the end of the path, except its last folder.
  const bare = m[3] && (m[3].match(/^.*?[\\/]deployment(?=[\\/]?(?:\s|$))/i) || [m[3]])[0];
  return (m[1] || m[2] || bare).trim().replace(/(?<=[^:\\/])[\\/]+$/, '');
}

module.exports = { deploymentPathOf };
