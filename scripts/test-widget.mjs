import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import CDP from 'chrome-remote-interface';
const PORT = 9234;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=/tmp/yt-widget-${Date.now()}`,
  '--no-first-run',
  '--no-default-browser-check',
  'about:blank',
], { detached: false });
let client;
try {
  const start = Date.now();
  while (Date.now() - start < 30000) {
    try { if ((await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok) break; } catch {}
    await delay(300);
  }
  client = await CDP({ port: PORT });
  const { Runtime, Target } = client;
  await Runtime.enable();
  const { targetId } = await Target.createTarget({ url: 'http://localhost:8769/' });
  const tab = await CDP({ port: PORT, target: targetId });
  await tab.Runtime.enable();
  await delay(8000);
  const log = await tab.Runtime.evaluate({ expression: 'document.getElementById("log").textContent', returnByValue: true });
  console.log('log:', log.result.value || '(empty)');
  await tab.close();
} finally {
  if (client) await client.close().catch(()=>{});
  chrome.kill('SIGTERM'); await delay(1000); chrome.kill('SIGKILL');
}
