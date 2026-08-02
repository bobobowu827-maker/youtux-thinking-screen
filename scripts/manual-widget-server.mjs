import { createServer } from 'node:http';
const PORT = 8769;
const html = `<!DOCTYPE html>
<html><head><title>manual widget</title></head>
<body>
<iframe id="yt" width="640" height="360" src="https://www.youtube.com/embed/jNQXAC9IVRw?enablejsapi=1&widgetid=1&origin=http%3A%2F%2Flocalhost%3A8769&playsinline=1&rel=0" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" referrerpolicy="strict-origin-when-cross-origin"></iframe>
<pre id="log"></pre>
<script>
const iframe = document.getElementById('yt');
const log = (m) => document.getElementById('log').textContent += m + '\n';
window.addEventListener('message', (e) => {
  if (e.source === iframe.contentWindow) log(JSON.stringify(e.data));
});
iframe.addEventListener('load', () => {
  log('load');
  setInterval(() => {
    iframe.contentWindow.postMessage(JSON.stringify({event:'listening', id:1, channel:'widget'}), 'https://www.youtube.com');
  }, 250);
});
</script>
</body></html>`;
createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html' });
  res.end(html);
}).listen(PORT, () => console.log(`http://localhost:${PORT}/`));
