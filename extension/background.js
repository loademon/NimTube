// NimTube Bridge Background Service Worker (Manifest V3)

function arrayBufferToBase64(buffer) {
  let binary = '';
  const bytes = new Uint8Array(buffer);
  const len = bytes.byteLength;
  const CHUNK = 32768;
  for (let i = 0; i < len; i += CHUNK) {
    const slice = bytes.subarray(i, Math.min(i + CHUNK, len));
    binary += String.fromCharCode.apply(null, slice);
  }
  return btoa(binary);
}

// Setup Context Menus on Install or Startup
function setupContextMenu() {
  if (!chrome.contextMenus) return;
  try {
    chrome.contextMenus.removeAll(() => {
      chrome.contextMenus.create({
        id: 'nimtube-download',
        title: 'NimTube ile İndir',
        contexts: ['page', 'video', 'link', 'image', 'frame'],
        documentUrlPatterns: [
          '*://*.youtube.com/*',
          '*://*.linkedin.com/*',
          '*://x.com/i/broadcasts/*',
          '*://twitter.com/i/broadcasts/*',
        ],
      }, () => {
        if (chrome.runtime.lastError) {
          console.warn('[NimTube Bridge] contextMenu create:', chrome.runtime.lastError.message);
        }
      });
    });
  } catch (err) {
    console.warn('[NimTube Bridge] setupContextMenu error:', err);
  }
}

// Call on startup, onInstalled, AND top-level immediate execution
setupContextMenu();

function injectContentScriptIntoOpenTabs() {
  if (!chrome.tabs || !chrome.scripting) return;
  chrome.tabs.query({}, (tabs) => {
    for (const tab of tabs) {
      if (!tab.id || !tab.url) continue;
      if (
        tab.url.includes('localhost') ||
        tab.url.includes('127.0.0.1') ||
        tab.url.includes('nimtube.tr') ||
        tab.url.includes('linkedin.com') ||
        tab.url.includes('youtube.com')
      ) {
        chrome.scripting.executeScript({
          target: { tabId: tab.id },
          files: ['content.js'],
        }).catch(() => {});
      }
    }
  });
}

chrome.runtime.onInstalled.addListener(() => {
  setupContextMenu();
  injectContentScriptIntoOpenTabs();
});

chrome.runtime.onStartup.addListener(() => {
  setupContextMenu();
});

// "Send to NimTube" always opens the main site, never whichever NimTube host
// (a subdomain, localhost) was visited last.
const NIMTUBE_APP_URL = 'https://nimtube.tr/';

const YT_ID_RE = /(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|live\/|watch\?v=|watch\?.+&v=|shorts\/))([\w-]{11})/;
const LI_CONTENT_LINK_RE = /linkedin\.com\/(?:posts|feed\/update|events)\/|lnkd\.in\//i;

/** Opens NimTube for a target URL, forwarding hints captured from the page. */
async function openNimTube({ targetUrl, streamUrl, title, thumb, author } = {}) {
  const primary = targetUrl || streamUrl || '';
  const params = new URLSearchParams();
  const yt = primary.match(YT_ID_RE);
  if (yt) params.set('v', yt[1]);
  else params.set('url', primary);
  if (streamUrl && streamUrl !== primary) params.set('streamUrl', streamUrl);
  if (title) params.set('title', String(title).slice(0, 200));
  if (thumb) params.set('thumb', thumb);
  if (author) params.set('author', author);
  const openUrl = `${NIMTUBE_APP_URL}?${params.toString()}`;
  await chrome.tabs.create({ url: openUrl });
  return openUrl;
}

/**
 * Asks the LinkedIn content script for video context. The content script owns all DOM
 * logic (overlay button, context menu, popup and event resolution share one implementation).
 * mode: 'contextmenu' (last right-clicked element) | 'visible' (most visible video) | 'event'
 */
async function collectLinkedInContext(tabId, mode) {
  const ask = () => chrome.tabs.sendMessage(tabId, { type: 'NIMTUBE_LI_COLLECT', mode });
  try {
    return await ask();
  } catch {
    // Content script missing (tab opened before install/update) -> inject and retry once
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
      return await ask();
    } catch (err) {
      console.warn('[NimTube Bridge] LinkedIn context unavailable:', err);
      return null;
    }
  }
}

// Handle Context Menu Clicks
if (chrome.contextMenus) {
  chrome.contextMenus.onClicked.addListener(async (info, tab) => {
    if (info.menuItemId !== 'nimtube-download') return;

    const pageUrl = info.pageUrl || tab?.url || '';
    const linkUrl = info.linkUrl || '';

    // A link to a specific YouTube video / LinkedIn post wins over the page itself
    if (linkUrl && (YT_ID_RE.test(linkUrl) || LI_CONTENT_LINK_RE.test(linkUrl))) {
      await openNimTube({ targetUrl: linkUrl });
      return;
    }

    if (/linkedin\.com/i.test(pageUrl) && tab?.id !== undefined) {
      const ctx = await collectLinkedInContext(tab.id, 'contextmenu');
      if (ctx && (ctx.targetUrl || ctx.streamUrl)) {
        await openNimTube(ctx);
        return;
      }
    }

    await openNimTube({ targetUrl: pageUrl });
  });
}

// --- Media sniffer: remembers LinkedIn / Twitter playlists & MP4s requested per tab ---
const sniffedByTab = new Map(); // tabId -> [{ url, kind, ts }]

function classifyMediaUrl(u) {
  if (/\.(?:ts|m4s|aac|m4a|vtt|webvtt)(?:\?|$)/i.test(u)) return null; // HLS segments
  if (u.includes('video.twimg.com')) {
    return u.includes('.m3u8') ? 'hls' : 'mp4';
  }
  if (/\/playlist\/vid\/(?:dynamic|pl)\//i.test(u) || /\.m3u8(?:\?|$)/i.test(u)) return 'hls';
  if (/\/mp4-\d+p/i.test(u)) return 'mp4';
  return null;
}

if (chrome.webRequest?.onBeforeRequest) {
  try {
    chrome.webRequest.onBeforeRequest.addListener(
      (details) => {
        if (details.tabId < 0) return;
        const kind = classifyMediaUrl(details.url);
        if (!kind) return;
        const list = (sniffedByTab.get(details.tabId) || []).filter((s) => s.url !== details.url);
        list.unshift({ url: details.url, kind, ts: Date.now() });
        sniffedByTab.set(details.tabId, list.slice(0, 30));
      },
      { urls: ['*://*.licdn.com/*', '*://*.twimg.com/*'] }
    );
    chrome.tabs.onRemoved.addListener((tabId) => sniffedByTab.delete(tabId));
  } catch (wrErr) {
    console.warn('[NimTube Bridge] WebRequest listener init:', wrErr);
  }
}

// --- LinkedIn resolution helpers ---

/** Event id from any event URL; LinkedIn ids are 19-digit snowflakes, slugs may end in digits. */
function linkedInEventId(url) {
  const seg = String(url || '').match(/\/events\/([^/?#]+)/i)?.[1];
  const digits = seg?.match(/(\d+)$/)?.[1];
  if (!digits) return null;
  return digits.length > 19 ? digits.slice(-19) : digits;
}

function extractHlsUrls(text) {
  const clean = String(text || '')
    .replace(/\\u0026/g, '&')
    .replace(/\\\//g, '/')
    .replace(/&amp;/g, '&');
  const out = [];
  const re = /https:\/\/dms\.licdn\.com\/playlist\/vid\/[^\s"'<>\\]+/gi;
  let m;
  while ((m = re.exec(clean)) !== null) {
    const u = m[0].replace(/[;,)]+$/, '');
    if (classifyLicdnUrl(u) === 'hls') out.push(u);
  }
  return out;
}

/**
 * Validates candidate playlist URLs and returns the best one:
 * a master playlist if any, otherwise the first media playlist with segments.
 */
async function pickBestHlsPlaylist(candidates) {
  const seen = new Set();
  let mediaFallback = null;
  for (const u of candidates) {
    if (!u || seen.has(u)) continue;
    seen.add(u);
    if (seen.size > 10) break;
    try {
      const res = await fetch(u);
      const len = parseInt(res.headers.get('content-length') || '0', 10);
      if (!res.ok || len > 2 * 1024 * 1024) {
        res.body?.cancel?.();
        continue;
      }
      const text = await res.text();
      if (!text.trimStart().startsWith('#EXTM3U')) continue;
      if (text.includes('#EXT-X-STREAM-INF')) return u;
      if (!mediaFallback && text.includes('#EXTINF')) mediaFallback = u;
    } catch {
      /* expired / unreachable candidate */
    }
  }
  return mediaFallback;
}

function parseHtmlMeta(html) {
  const pick = (re) => html.match(re)?.[1]?.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim() || '';
  const title =
    pick(/<meta[^>]*property=["']og:title["'][^>]*content=["']([^"']+)["']/i) ||
    pick(/<title[^>]*>([^<]+)<\/title>/i).replace(/\s*\|\s*LinkedIn.*$/i, '');
  return {
    title: /log ?in|sign ?up|giriş yap|üye ol/i.test(title) ? '' : title,
    thumbnailUrl: pick(/<meta[^>]*property=["']og:image["'][^>]*content=["']([^"']+)["']/i),
    author: pick(/<meta[^>]*name=["']author["'][^>]*content=["']([^"']+)["']/i),
  };
}

async function resolveLinkedInEvent(url, eventId) {
  const meta = { title: '', thumbnailUrl: '', author: '' };
  const fromTab = [];
  const fromApi = [];

  // A. An open tab on this event: the player's own requests are the freshest source
  try {
    const tabs = await chrome.tabs.query({ url: '*://*.linkedin.com/events/*' });
    const tab = tabs.find((t) => linkedInEventId(t.url) === eventId);
    if (tab?.id !== undefined) {
      const ctx = await collectLinkedInContext(tab.id, 'event');
      if (ctx) {
        meta.title = ctx.title || '';
        meta.thumbnailUrl = ctx.thumb || '';
        meta.author = ctx.author || '';
        fromTab.push(...(ctx.playlists || []));
      }
      fromTab.push(...(sniffedByTab.get(tab.id) || []).filter((s) => s.kind === 'hls').map((s) => s.url));
    }
  } catch (err) {
    console.warn('[NimTube Bridge] Event tab inspection failed:', err);
  }

  // B. Voyager GraphQL with the user's session
  try {
    const cookie = await chrome.cookies.get({ url: 'https://www.linkedin.com', name: 'JSESSIONID' });
    const csrfToken = cookie?.value ? cookie.value.replace(/"/g, '') : '';
    const gqlUrls = [
      `https://www.linkedin.com/voyager/api/graphql?includeWebMetadata=true&variables=(professionalEventUrn:urn%3Ali%3Afsd_professionalEvent%3A${eventId})&queryId=voyagerEventsDashEventsCardGroupResource.e07fb9e9b77d1f5056d8ff779509019a`,
      `https://www.linkedin.com/voyager/api/graphql?variables=(eventIdentifier:${eventId},includeComments:true,includeCommentsFirstReply:true)&queryId=voyagerEventsDashProfessionalEvents.210672c5faddd345ead9663d93cd2241`,
    ];
    for (const gqlUrl of gqlUrls) {
      try {
        const res = await fetch(gqlUrl, {
          headers: { 'csrf-token': csrfToken, Accept: 'application/vnd.linkedin.normalized+json+2.1' },
          credentials: 'include',
        });
        if (res.ok) fromApi.push(...extractHlsUrls(await res.text()));
      } catch {
        /* query id rotated or offline */
      }
    }
  } catch (err) {
    console.warn('[NimTube Bridge] GraphQL lookup failed:', err);
  }

  // C. Event page HTML: metadata (+ any embedded playlist)
  if (!meta.title || !meta.thumbnailUrl || (fromTab.length === 0 && fromApi.length === 0)) {
    try {
      const res = await fetch(url, { credentials: 'include', headers: { Accept: 'text/html' } });
      if (res.ok) {
        const html = await res.text();
        const pageMeta = parseHtmlMeta(html);
        meta.title = meta.title || pageMeta.title;
        meta.thumbnailUrl = meta.thumbnailUrl || pageMeta.thumbnailUrl;
        meta.author = meta.author || pageMeta.author;
        fromApi.push(...extractHlsUrls(html));
      }
    } catch {
      /* metadata is optional */
    }
  }

  const streamUrl = await pickBestHlsPlaylist([...fromApi, ...fromTab]);
  return { streamUrl, ...meta };
}

async function resolveLinkedInPage(url) {
  const headers = {
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7',
  };
  const hasVideo = (html) =>
    html.includes('dms.licdn.com') || html.includes('VideoObject') || html.includes('data-sources');

  // Guest fetch first (public posts expose clean JSON-LD), then the logged-in session.
  let res = await fetch(url, { headers, credentials: 'omit' });
  let html = await res.text();
  if (!hasVideo(html)) {
    try {
      const authRes = await fetch(url, { headers, credentials: 'include' });
      if (authRes.ok) {
        const authHtml = await authRes.text();
        if (hasVideo(authHtml) || /login|authwall/i.test(res.url)) {
          res = authRes;
          html = authHtml;
        }
      }
    } catch {
      /* keep guest result */
    }
  }
  return { html, finalUrl: res.url, ...parseHtmlMeta(html) };
}

// --- X (Twitter) broadcast resolution ---

const X_BROADCAST_RE = /(?:x|twitter)\.com\/i\/broadcasts\/([A-Za-z0-9]+)/i;

function decodeHtmlEntities(text) {
  return String(text || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/** All <meta property|name="…" content="…"> pairs of a page, attribute order independent. */
function readMetaTags(html) {
  const meta = {};
  const tagRe = /<meta\s+([^>]+?)\/?>/gi;
  let tag;
  while ((tag = tagRe.exec(html)) !== null) {
    const attrs = {};
    const attrRe = /([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let a;
    while ((a = attrRe.exec(tag[1])) !== null) attrs[a[1].toLowerCase()] = a[2] ?? a[3] ?? '';
    const key = attrs.property || attrs.name;
    if (key && attrs.content !== undefined && !(key in meta)) meta[key] = decodeHtmlEntities(attrs.content);
  }
  return meta;
}

/**
 * Reads a broadcast (x.com/i/broadcasts/<id>) from its public page: X renders the
 * replay's HLS master playlist and the broadcast details into the page's meta tags,
 * no sign-in needed.
 */
async function resolveXBroadcast(url) {
  const broadcastId = String(url || '').match(X_BROADCAST_RE)?.[1];
  if (!broadcastId) throw new Error('Geçerli bir X yayın bağlantısı değil.');

  const pageUrl = `https://x.com/i/broadcasts/${broadcastId}`;
  const res = await fetch(pageUrl, {
    credentials: 'omit',
    headers: { Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'tr-TR,tr;q=0.9,en;q=0.8' },
  });
  if (res.status === 404) throw new Error('Bu yayın bulunamadı. Silinmiş ya da gizlenmiş olabilir.');
  if (!res.ok) throw new Error(`X yayın sayfası alınamadı (HTTP ${res.status}).`);
  const meta = readMetaTags(await res.text());

  const toNumber = (value) => {
    const n = parseInt(String(value || '').replace(/\D/g, ''), 10);
    return Number.isFinite(n) ? n : undefined;
  };
  const streamUrl = meta['og:video:secure_url'] || meta['og:video:url'] || '';

  return {
    broadcastId,
    pageUrl,
    streamUrl: /^https:\/\//i.test(streamUrl) ? streamUrl : '',
    title: meta['twitter:text:broadcast_title'] || meta['og:description'] || '',
    author: meta['twitter:text:broadcaster_display_name'] || meta['og:title'] || '',
    handle: meta['twitter:text:broadcaster_username'] || (meta['twitter:creator'] || '').replace(/^@/, ''),
    thumbnailUrl:
      meta['twitter:image:broadcast_thumbnail_original:src'] ||
      meta['twitter:image:broadcast_thumbnail:src'] ||
      meta['og:image'] ||
      '',
    state: (meta['twitter:string:broadcast_state'] || '').toUpperCase(),
    startTime: toNumber(meta['twitter:string:broadcast_start_time']),
    endTime: toNumber(meta['twitter:string:broadcast_end_time']),
    width: toNumber(meta['twitter:text:broadcast_width'] || meta['og:video:width']),
    height: toNumber(meta['twitter:text:broadcast_height'] || meta['og:video:height']),
    viewCount: toNumber(meta['twitter:data2']),
  };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    try {
      if (message.type === 'PING') {
        const ver = chrome.runtime.getManifest ? chrome.runtime.getManifest().version : '1.2.4';
        sendResponse({ success: true, version: ver });
        return;
      }

      if (message.type === 'OPEN_NIMTUBE') {
        const openedUrl = await openNimTube(message.payload || {});
        sendResponse({ success: true, openedUrl });
        return;
      }

      if (message.type === 'GET_SNIFFED_STREAM') {
        const list = sniffedByTab.get(sender?.tab?.id) || [];
        sendResponse({ success: true, streamUrl: list[0]?.url || null });
        return;
      }

      // 1. YouTube Video & Stream Resolution
      if (message.type === 'RESOLVE_YOUTUBE') {
        const { videoId } = message.payload;
        if (!videoId) {
          sendResponse({ success: false, error: 'Eksik video ID.' });
          return;
        }

        // Step 1: Request watch page HTML to establish session and visitor tokens
        let apiKey = atob('QUl6YVN5QU9fRkoyU2xxVThRNFNURUhMR0NpbHdfWTlfMTFxY1c4');
        let visitorData = '';

        try {
          const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
          const pageRes = await fetch(watchUrl, {
            headers: {
              'Accept-Language': 'en-US,en;q=0.9',
            },
          });

          const html = await pageRes.text();
          const apiKeyMatch = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/);
          if (apiKeyMatch) apiKey = apiKeyMatch[1];

          const visitorMatch = html.match(/"visitorData":"([^"]+)"/);
          if (visitorMatch) visitorData = visitorMatch[1];
        } catch (watchErr) {
          console.warn('Watch page handshake failed, using direct key:', watchErr);
        }

        // Step 2: Request Player API using VisionOS persona
        const playerUrl = `https://www.youtube.com/youtubei/v1/player?key=${apiKey}&prettyPrint=false`;
        
        const makePlayerReq = async (clientName, clientVersion, extraContext = {}) => {
          return await fetch(playerUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-YouTube-Client-Name': clientName === 'VISIONOS' ? '101' : '55',
              'X-YouTube-Client-Version': clientVersion,
              'X-Goog-Visitor-Id': visitorData,
            },
            body: JSON.stringify({
              context: {
                client: {
                  clientName,
                  clientVersion,
                  visitorData,
                  hl: 'en',
                  gl: 'US',
                  ...extraContext,
                },
              },
              videoId: videoId,
              contentCheckOk: true,
              racyCheckOk: true,
            }),
          });
        };

        // Primary: VisionOS (Client 101)
        let playerRes = await makePlayerReq('VISIONOS', '1.02', {
          deviceMake: 'Apple',
          deviceModel: 'RealityDevice17,1',
          osName: 'visionOS',
          osVersion: '26.5.23O471',
        });

        const contentType = playerRes.headers.get('content-type') || '';
        if (!contentType.includes('application/json')) {
          // Fallback to ANDROID_VR if VisionOS receives HTML
          playerRes = await makePlayerReq('ANDROID_VR', '1.56.21', {
            deviceMake: 'Oculus',
            deviceModel: 'Quest 3',
            osName: 'Android',
            osVersion: '12',
          });
        }

        const resText = await playerRes.text();
        let data;
        try {
          data = JSON.parse(resText);
        } catch (jsonErr) {
          throw new Error(`YouTube API beklenmeyen yanıt döndürdü (HTTP ${playerRes.status}): ${resText.slice(0, 150)}`);
        }

        if (data.playabilityStatus?.status && data.playabilityStatus.status !== 'OK') {
          throw new Error(data.playabilityStatus.reason || 'Video oynatılamıyor.');
        }

        sendResponse({ success: true, data });
        return;
      }

      // 1.5 LinkedIn resolution (events: tab + GraphQL + page; posts: guest then session HTML)
      if (message.type === 'RESOLVE_LINKEDIN') {
        const { url } = message.payload || {};
        if (!url) {
          sendResponse({ success: false, error: 'Eksik LinkedIn URL.' });
          return;
        }

        try {
          const eventId = linkedInEventId(url);
          if (eventId) {
            const result = await resolveLinkedInEvent(url, eventId);
            if (!result.streamUrl) {
              sendResponse({
                success: false,
                error: 'Etkinlik video kaydı bulunamadı. Yayın henüz başlamamış veya kayıt yayınlanmamış olabilir.',
                title: result.title,
              });
              return;
            }
            sendResponse({ success: true, finalUrl: url, ...result });
            return;
          }

          const page = await resolveLinkedInPage(url);
          sendResponse({ success: true, ...page });
        } catch (err) {
          sendResponse({ success: false, error: err?.message || 'LinkedIn sayfası alınırken ağ hatası oluştu.' });
        }
        return;
      }

      if (message.type === 'RESOLVE_X_BROADCAST') {
        try {
          const result = await resolveXBroadcast(message.payload?.url);
          sendResponse({ success: true, ...result });
        } catch (err) {
          sendResponse({ success: false, error: err?.message || 'X yayın sayfası alınırken ağ hatası oluştu.' });
        }
        return;
      }

      // 2. Size Probe using Range 0-0
      if (message.type === 'PROBE_SIZE') {
        const { url } = message.payload;
        try {
          const probeRes = await fetch(url, {
            headers: {
              'Range': 'bytes=0-0',
            },
          });

          if (!probeRes.ok && probeRes.status !== 206) {
            sendResponse({
              success: false,
              status: probeRes.status,
              error: `HTTP ${probeRes.status}`,
            });
            return;
          }

          const contentRange = probeRes.headers.get('content-range');
          const contentLength = probeRes.headers.get('content-length');
          let headSeqNum = probeRes.headers.get('x-head-seqnum');
          let seqNum = probeRes.headers.get('x-sequence-num');
          const contentType = probeRes.headers.get('content-type');

          // If it's a live/segmented stream and headSeqNum was not on bytes=0-0 probe, try sq=0
          if (!headSeqNum && (url.includes('noclen=1') || url.includes('source=yt_live_broadcast') || contentRange?.endsWith('/1'))) {
            try {
              const u0 = new URL(url);
              u0.searchParams.set('sq', '0');
              const sqRes = await fetch(u0.toString());
              headSeqNum = sqRes.headers.get('x-head-seqnum');
              if (!seqNum) seqNum = sqRes.headers.get('x-sequence-num');
            } catch {}
          }

          sendResponse({
            success: true,
            status: probeRes.status,
            contentRange,
            contentLength,
            headSeqNum,
            seqNum,
            contentType,
          });
          return;
        } catch (probeErr) {
          sendResponse({ success: false, error: probeErr?.message || 'Probe hatası' });
          return;
        }
      }

      // 3. Parallel Range Chunk Fetch
      if (message.type === 'FETCH_CHUNK') {
        const { url, range } = message.payload;
        const headers = {};
        if (range) headers['Range'] = range;

        const res = await fetch(url, { headers });
        if (!res.ok) {
          if (res.status === 204) {
            // End of stream segment (No content)
            sendResponse({
              success: true,
              base64: '',
              byteLength: 0,
              status: 204,
            });
            return;
          }
          sendResponse({ success: false, error: `HTTP ${res.status}` });
          return;
        }

        const buffer = await res.arrayBuffer();
        const base64Data = arrayBufferToBase64(buffer);

        sendResponse({
          success: true,
          base64: base64Data,
          byteLength: buffer.byteLength,
          status: res.status,
        });
        return;
      }

      // 4. Turbo Segment Batch Fetch (Downloads N segments concurrently in Service Worker and merges them)
      if (message.type === 'FETCH_SEGMENT_BATCH') {
        const { baseUrl, startSq, count } = message.payload;

        const fetchOne = async (sq) => {
          let retries = 2;
          while (retries >= 0) {
            try {
              const u = new URL(baseUrl);
              u.searchParams.set('sq', String(sq));
              const res = await fetch(u.toString());
              if (!res.ok) {
                if (res.status === 204) return new Uint8Array(0);
                throw new Error(`HTTP ${res.status}`);
              }
              const buf = await res.arrayBuffer();
              return new Uint8Array(buf);
            } catch (err) {
              retries--;
              if (retries < 0) throw err;
              await new Promise((r) => setTimeout(r, 200));
            }
          }
          return new Uint8Array(0);
        };

        const promises = [];
        for (let i = 0; i < count; i++) {
          promises.push(fetchOne(startSq + i));
        }

        const chunks = await Promise.all(promises);
        let totalLen = 0;
        for (const c of chunks) totalLen += c.byteLength;

        const merged = new Uint8Array(totalLen);
        let offset = 0;
        for (const c of chunks) {
          merged.set(c, offset);
          offset += c.byteLength;
        }

        const base64Data = arrayBufferToBase64(merged.buffer);
        sendResponse({
          success: true,
          base64: base64Data,
          byteLength: totalLen,
          startSq,
          count,
        });
        return;
      }

      sendResponse({ success: false, error: 'Bilinmeyen istek türü' });
    } catch (err) {
      sendResponse({ success: false, error: err?.message || 'Bilinmeyen hata' });
    }
  })();

  return true;
});
