// NimTube Bridge Minimal Popup Script

// Always the main site, never whichever NimTube host was visited last.
const NIMTUBE_APP_URL = 'https://nimtube.tr/';

document.addEventListener('DOMContentLoaded', async () => {
  const ytWrap = document.getElementById('yt-wrap');
  const defaultWrap = document.getElementById('default-wrap');
  const videoName = document.getElementById('video-name');
  const dlBtn = document.getElementById('dl-btn');
  const openBtn = document.getElementById('open-btn');

  const cleanBase = NIMTUBE_APP_URL;

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.url) {
      const match = tab.url.match(/(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=|shorts\/))([\w-]{11})/);
      if (match) {
        ytWrap.style.display = 'block';
        defaultWrap.style.display = 'none';
        videoName.textContent = tab.title ? tab.title.replace(' - YouTube', '') : 'YouTube Videosu';
        
        dlBtn.addEventListener('click', () => {
          chrome.tabs.create({ url: `${cleanBase}?v=${match[1]}` });
        });
        return;
      }

      const broadcast = tab.url.match(/(?:x|twitter)\.com\/i\/broadcasts\/([A-Za-z0-9]+)/i);
      if (broadcast) {
        ytWrap.style.display = 'block';
        defaultWrap.style.display = 'none';
        dlBtn.textContent = 'Yayını İndir';
        videoName.textContent = tab.title
          ? tab.title.replace(/\s*\/\s*X\s*$/, '').replace(/\s*-\s*[^-]+ tarafından Canlı Yayın$/, '')
          : 'X Canlı Yayını';

        dlBtn.addEventListener('click', () => {
          const payload = { targetUrl: `https://x.com/i/broadcasts/${broadcast[1]}` };
          chrome.runtime.sendMessage({ type: 'OPEN_NIMTUBE', payload }, () => window.close());
        });
        return;
      }

      if (tab.url.includes('linkedin.com')) {
        ytWrap.style.display = 'block';
        defaultWrap.style.display = 'none';
        dlBtn.textContent = 'LinkedIn Videosunu İndir';
        videoName.textContent = tab.title ? tab.title.replace(/\s*\|\s*LinkedIn.*$/i, '') : 'LinkedIn Sayfası';

        dlBtn.addEventListener('click', async () => {
          let ctx = null;
          const ask = () => chrome.tabs.sendMessage(tab.id, { type: 'NIMTUBE_LI_COLLECT', mode: 'visible' });
          try {
            ctx = await ask();
          } catch {
            try {
              await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
              ctx = await ask();
            } catch {}
          }
          const payload = ctx?.targetUrl || ctx?.streamUrl ? ctx : { targetUrl: tab.url };
          chrome.runtime.sendMessage({ type: 'OPEN_NIMTUBE', payload }, () => window.close());
        });
        return;
      }
    }
  } catch (e) {
    console.warn(e);
  }

  openBtn.addEventListener('click', () => {
    chrome.tabs.create({ url: cleanBase });
  });
});
