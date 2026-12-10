// NimTube Bridge Content Script (Manifest V3)

// "Send to NimTube" always opens the main site, never whichever NimTube host
// (a subdomain, localhost) was visited last. A function rather than a const so
// the script can be injected into the same tab more than once.
function getNimTubeAppUrl() {
  return 'https://nimtube.tr/';
}

function getExtensionVersion() {
  try {
    return chrome.runtime.getManifest().version;
  } catch (e) {
    return '1.2.3';
  }
}

// Track right-clicked elements for background context menu
document.addEventListener('contextmenu', (e) => {
  window.__nimtubeLastRightClick = e.target;
}, true);

// Announce presence to the web application
function notifyReady() {
  window.postMessage({
    source: 'nimtube-extension',
    type: 'EXTENSION_READY',
    version: getExtensionVersion(),
  }, '*');
}

// Only the NimTube app listens for this; other sites (X, YouTube, LinkedIn) get no
// stray messages posted into their pages. (A function, not a top-level const, so the
// script can be injected into the same tab more than once.)
function isNimTubeHost() {
  return /(^|\.)nimtube\.tr$|^localhost$|^127\.0\.0\.1$/.test(window.location.hostname);
}
if (isNimTubeHost()) {
  notifyReady();
  document.addEventListener('DOMContentLoaded', notifyReady);
}

// Forward requests from web app to extension service worker
window.addEventListener('message', (event) => {
  if (event.source !== window) return;
  if (!event.data || event.data.source !== 'nimtube-client') return;

  const { requestId, type, payload } = event.data;

  // Instant response for PING
  if (type === 'PING') {
    window.postMessage({
      source: 'nimtube-extension',
      requestId,
      success: true,
      version: getExtensionVersion(),
    }, '*');
    return;
  }

  try {
    if (!chrome.runtime || !chrome.runtime.id) {
      window.postMessage({
        source: 'nimtube-extension',
        requestId,
        success: false,
        error: 'Eklenti yenilendi. Lütfen sayfayı yenileyin (F5).',
      }, '*');
      return;
    }

    chrome.runtime.sendMessage({ type, payload }, (response) => {
      if (chrome.runtime.lastError) {
        window.postMessage({
          source: 'nimtube-extension',
          requestId,
          success: false,
          error: chrome.runtime.lastError.message,
        }, '*');
        return;
      }

      window.postMessage({
        source: 'nimtube-extension',
        requestId,
        ...response,
      }, '*');
    });
  } catch (err) {
    window.postMessage({
      source: 'nimtube-extension',
      requestId,
      success: false,
      error: 'Eklenti bağlantısı koptu. Lütfen sayfayı yenileyin (F5).',
    }, '*');
  }
});

// --- YouTube Native In-Player Context Menu Injection ---
if (window.location.hostname.includes('youtube.com')) {
  // Inject dedicated soft pastel translucent styles
  function ensureStyles() {
    if (document.getElementById('nimtube-yt-styles')) return;
    const style = document.createElement('style');
    style.id = 'nimtube-yt-styles';
    style.textContent = `
      .nimtube-injected-item {
        background-color: rgba(239, 68, 68, 0.12) !important;
        border: 1px solid rgba(239, 68, 68, 0.22) !important;
        border-radius: 8px !important;
        margin: 4px 6px 6px 6px !important;
        transition: all 0.15s ease !important;
        cursor: pointer !important;
        user-select: none !important;
      }
      .nimtube-injected-item:hover {
        background-color: rgba(239, 68, 68, 0.22) !important;
        border-color: rgba(239, 68, 68, 0.38) !important;
      }
      .nimtube-injected-item:active {
        background-color: rgba(239, 68, 68, 0.30) !important;
        transform: scale(0.985) !important;
      }
      .nimtube-injected-item .ytp-menuitem-icon {
        display: table-cell !important;
        vertical-align: middle !important;
        padding-left: 10px !important;
        width: 24px !important;
      }
      .nimtube-injected-item .ytp-menuitem-icon svg {
        display: block !important;
        fill: #fca5a5 !important;
        width: 18px !important;
        height: 18px !important;
        transition: fill 0.15s ease !important;
      }
      .nimtube-injected-item:hover .ytp-menuitem-icon svg {
        fill: #fecdd3 !important;
      }
      .nimtube-injected-item .ytp-menuitem-label {
        display: table-cell !important;
        vertical-align: middle !important;
        padding-left: 12px !important;
        padding-right: 14px !important;
        color: #fecdd3 !important;
        font-weight: 500 !important;
        font-size: 13px !important;
        letter-spacing: -0.01em !important;
        transition: color 0.15s ease !important;
      }
      .nimtube-injected-item:hover .ytp-menuitem-label {
        color: #ffffff !important;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  ensureStyles();

  function injectNimTubeMenuItem() {
    ensureStyles();
    const menus = document.querySelectorAll('.ytp-contextmenu .ytp-panel-menu');
    menus.forEach((menu) => {
      if (menu.querySelector('.nimtube-injected-item')) return;

      const item = document.createElement('div');
      item.className = 'ytp-menuitem nimtube-injected-item';
      item.setAttribute('role', 'menuitem');
      item.setAttribute('tabindex', '0');

      const icon = document.createElement('div');
      icon.className = 'ytp-menuitem-icon';
      icon.innerHTML = `<svg height="18" viewBox="0 0 24 24" width="18"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>`;

      const label = document.createElement('div');
      label.className = 'ytp-menuitem-label';
      label.textContent = 'NimTube ile İndir';

      const content = document.createElement('div');
      content.className = 'ytp-menuitem-content';

      item.appendChild(icon);
      item.appendChild(label);
      item.appendChild(content);

      item.addEventListener('click', (e) => {
        e.stopPropagation();
        e.preventDefault();

        // Close YouTube's context menu
        const popup = menu.closest('.ytp-contextmenu') || menu.closest('.ytp-popup');
        if (popup) {
          popup.style.display = 'none';
        }

        const url = window.location.href;
        const match = url.match(/(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=|shorts\/))([\w-]{11})/);
        
        const appUrl = getNimTubeAppUrl();
        const targetUrl = match
          ? `${appUrl}?v=${match[1]}`
          : `${appUrl}?url=${encodeURIComponent(url)}`;

        window.open(targetUrl, '_blank');
      });

      // Insert at the very top of YouTube's context menu
      menu.insertBefore(item, menu.firstChild);
    });
  }

  // Listen on right click inside YouTube player
  document.addEventListener('contextmenu', () => {
    setTimeout(injectNimTubeMenuItem, 20);
    setTimeout(injectNimTubeMenuItem, 80);
    setTimeout(injectNimTubeMenuItem, 200);
  }, true);

  // Observer for dynamic menu creations
  const observer = new MutationObserver(() => {
    const contextmenu = document.querySelector('.ytp-contextmenu');
    if (contextmenu && contextmenu.style.display !== 'none') {
      injectNimTubeMenuItem();
    }
  });

  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['style', 'class'],
  });
}

// --- LinkedIn: single source of truth for video context (overlay button, context menu, popup, events) ---
if (window.location.hostname.includes('linkedin.com') && !window.__nimtubeLinkedInReady) {
  window.__nimtubeLinkedInReady = true;

  const VIDEO_WRAPPER_SELECTOR =
    '.share-native-video, .video-js, .feed-shared-linkedin-video, .live-video-hero, .event-live-stream-player, [data-view-name*="video"]';
  const MIN_VIDEO_WIDTH = 200;

  function ensureLinkedInStyles() {
    if (document.getElementById('nimtube-li-styles')) return;
    const style = document.createElement('style');
    style.id = 'nimtube-li-styles';
    style.textContent = `
      .nimtube-li-btn {
        position: absolute !important;
        top: 10px !important;
        right: 10px !important;
        z-index: 99999 !important;
        display: inline-flex !important;
        align-items: center !important;
        gap: 6px !important;
        background: rgba(18, 18, 18, 0.88) !important;
        backdrop-filter: blur(8px) !important;
        -webkit-backdrop-filter: blur(8px) !important;
        border: 1px solid rgba(255, 255, 255, 0.18) !important;
        color: #ffffff !important;
        font-family: -apple-system, system-ui, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif !important;
        font-size: 11.5px !important;
        font-weight: 600 !important;
        padding: 6px 12px !important;
        border-radius: 20px !important;
        cursor: pointer !important;
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.35) !important;
        transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1) !important;
        opacity: 0.9 !important;
        user-select: none !important;
      }
      .nimtube-li-btn:hover {
        opacity: 1 !important;
        background: rgba(220, 38, 38, 0.92) !important;
        border-color: rgba(239, 68, 68, 0.45) !important;
        transform: translateY(-1px) scale(1.03) !important;
        box-shadow: 0 6px 18px rgba(220, 38, 38, 0.4) !important;
      }
      .nimtube-li-btn svg {
        width: 14px !important;
        height: 14px !important;
        fill: currentColor !important;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  // --- Small helpers ---

  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const meta = (prop) =>
    document.querySelector(`meta[property="${prop}"], meta[name="${prop}"]`)?.getAttribute('content') || '';
  const pageTitle = () => clean(document.title.replace(/\s*\|\s*LinkedIn.*$/i, '').replace(/^\(\d+\)\s*/, ''));
  const isUsableSrc = (u) => Boolean(u) && !u.startsWith('blob:') && u.includes('licdn.com');
  const isProgressiveMp4 = (u) => /\/mp4-\d+p|\.mp4(?:\?|$)/i.test(u || '');

  /** Event id from a path; LinkedIn ids are 19-digit snowflakes and slugs may end in digits. */
  function eventIdFromPath(path) {
    const seg = String(path || '').match(/\/events\/([^/?#]+)/i)?.[1];
    const digits = seg?.match(/(\d+)$/)?.[1];
    if (!digits) return null;
    return digits.length > 19 ? digits.slice(-19) : digits;
  }

  const isEventPage = () => Boolean(eventIdFromPath(window.location.pathname));

  // Decode protobuf zigzag varint from SDUI comment tools ID (modern LinkedIn web)
  function decodeProtobufVarint(b64) {
    try {
      const bin = atob(b64.replace(/-/g, '+').replace(/_/g, '/'));
      let val = 0n;
      let shift = 0n;
      for (let i = 3; i < bin.length; i++) {
        const b = bin.charCodeAt(i);
        val |= BigInt(b & 0x7f) << shift;
        shift += 7n;
        if ((b & 0x80) === 0) break;
      }
      const id = (val >> 1n).toString();
      return id && id !== '0' ? id : null;
    } catch {
      return null;
    }
  }

  /** Walks up to the enclosing post/update container, skipping video player wrappers. */
  function findPostContainer(el) {
    let cur = el;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      const isVideoWrapper =
        cur.classList?.contains('share-native-video') ||
        cur.classList?.contains('video-js') ||
        cur.classList?.contains('vjs-tech') ||
        cur.classList?.contains('feed-shared-linkedin-video');

      if (!isVideoWrapper) {
        const compKey = cur.getAttribute?.('componentkey') || '';
        const idAttr = cur.getAttribute?.('id') || '';
        const urn = cur.getAttribute?.('data-urn') || cur.getAttribute?.('data-id') || cur.getAttribute?.('data-activity-urn') || '';
        const viewName = cur.getAttribute?.('data-view-name') || '';
        if (
          cur.getAttribute?.('role') === 'listitem' ||
          /update-card-focus|expanded|FeedType_/.test(compKey) ||
          /expanded|FeedType_|replaceableCommentTools/.test(idAttr) ||
          /activity:|ugcPost:/.test(urn) ||
          viewName.includes('update') ||
          cur.classList?.contains('feed-shared-update-v2') ||
          cur.classList?.contains('occluded-update') ||
          cur.tagName === 'ARTICLE'
        ) {
          return cur;
        }
      }
      cur = cur.parentElement;
    }
    return null;
  }

  // --- Field extractors ---

  function getTargetUrl(video, post) {
    const eventId = eventIdFromPath(window.location.pathname);
    if (eventId) return `https://www.linkedin.com/events/${eventId}/`;

    const root = video || post;
    let cur = root;
    let depth = 0;
    while (cur && cur !== document.body && cur !== document.documentElement && depth++ < 20) {
      // 1. Direct attributes on current element
      for (const attr of ['data-urn', 'data-activity-urn', 'data-id', 'id', 'componentkey', 'data-chameleon-result-urn']) {
        const val = cur.getAttribute?.(attr);
        const m = val?.match(/(?:urn:li:(activity|ugcPost|share):|activity-)(\d{15,20})/i);
        if (m) {
          const type = m[1] || 'activity';
          const id = m[2];
          return `https://www.linkedin.com/feed/update/urn:li:${type}:${id}/`;
        }
      }

      // 2. Child nodes with URNs in id, componentkey, or data-urn
      const urnEl = cur.querySelector?.(
        '[id*="urn:li:activity:"], [id*="urn:li:ugcPost:"], [id*="urn:li:share:"], ' +
        '[componentkey*="urn:li:"], [data-urn*="urn:li:"], [data-activity-urn*="urn:li:"]'
      );
      if (urnEl) {
        const str = (urnEl.id || '') + ' ' + (urnEl.getAttribute?.('componentkey') || '') + ' ' + (urnEl.getAttribute?.('data-urn') || '') + ' ' + (urnEl.getAttribute?.('data-activity-urn') || '');
        const m = str.match(/urn:li:(activity|ugcPost|share):(\d{15,20})/);
        if (m) return `https://www.linkedin.com/feed/update/urn:li:${m[1]}:${m[2]}/`;
      }

      // 3. Child links to post
      const link = cur.querySelector?.(
        'a[href*="/feed/update/urn:li:"], a[href*="/posts/"], a[href*="lnkd.in/"], a[href*="/feed/update/activity-"]'
      );
      if (link?.href) return link.href.split('?')[0];

      // 4. Comment tools protobuf varint
      const tools = cur.querySelector?.('[id*="-replaceableCommentTools"]');
      const toolsId = tools?.id?.match(/^([A-Za-z0-9_-]+)-replaceableCommentTools/)?.[1];
      const decoded = toolsId && decodeProtobufVarint(toolsId);
      if (decoded) return `https://www.linkedin.com/feed/update/urn:li:ugcPost:${decoded}/`;

      // 5. Check outerHTML/innerHTML if post container reached
      if (cur.tagName === 'ARTICLE' || cur.classList?.contains('feed-shared-update-v2') || cur.getAttribute?.('role') === 'listitem' || /expanded|FeedType_/.test(cur.id || '')) {
        const m = cur.innerHTML?.match(/urn:li:(activity|ugcPost|share):(\d{15,20})/);
        if (m) return `https://www.linkedin.com/feed/update/urn:li:${m[1]}:${m[2]}/`;
      }

      cur = cur.parentElement;
    }

    if (/\/(?:posts|feed\/update)\//.test(window.location.pathname)) {
      return window.location.href.split(/[?#]/)[0];
    }
    return ''; // never return a generic feed/company URL
  }

  /** Progressive MP4 or stream URL for feed videos. */
  function getStreamUrl(video, post) {
    if (isEventPage()) return '';

    try {
      const vjs = video?.player || video?.closest?.('.video-js')?.player;
      const src = vjs?.currentSource?.()?.src || vjs?.currentSrc?.() || vjs?.options_?.sources?.[0]?.src;
      if (isUsableSrc(src)) return src;
    } catch {
      /* no video.js instance */
    }

    const sourcesAttr =
      video?.getAttribute?.('data-sources') ||
      video?.closest?.(VIDEO_WRAPPER_SELECTOR)?.querySelector?.('[data-sources]')?.getAttribute?.('data-sources') ||
      post?.querySelector?.('[data-sources]')?.getAttribute?.('data-sources');
    if (sourcesAttr) {
      try {
        const sources = JSON.parse(sourcesAttr);
        const mp4s = sources.filter((s) => isProgressiveMp4(s?.src));
        const best =
          mp4s.find((s) => /1080p/.test(s.src)) || mp4s.find((s) => /720p/.test(s.src)) || mp4s[0] || sources[0];
        if (best?.src) return best.src;
      } catch {
        /* not JSON */
      }
    }

    if (video) {
      for (const source of video.querySelectorAll('source')) {
        const s = source.getAttribute('src');
        if (isUsableSrc(s)) return s;
      }
    }

    for (const src of [video?.currentSrc, video?.src]) {
      if (isUsableSrc(src)) return src;
    }

    try {
      const resources = window.performance?.getEntriesByType?.('resource') || [];
      for (let i = resources.length - 1; i >= 0 && i >= resources.length - 40; i--) {
        const rName = resources[i]?.name || '';
        if (/dms\.licdn\.com\/(?:playlist|media)\//i.test(rName) && !/\.(?:ts|m4s|vtt|webvtt)(?:\?|$)/i.test(rName)) {
          return rName;
        }
      }
    } catch {}

    return '';
  }

  function getTitle(post) {
    if (isEventPage()) {
      const heading = document.querySelector(
        '.event-details__title, .event-header__title, h1, .artdeco-entity-lockup__title'
      )?.innerText;
      return clean(heading) || clean(meta('og:title')) || pageTitle();
    }
    const text = post?.querySelector(
      '[data-testid="expandable-text-box"], .feed-shared-update-v2__description, .update-components-text, .feed-shared-inline-show-more-text, .break-words'
    )?.innerText;
    if (clean(text)) return clean(text).slice(0, 120);
    const t = pageTitle();
    return /^(feed|akış|linkedin)$/i.test(t) ? '' : t;
  }

  function getAuthor(post) {
    if (isEventPage()) {
      return clean(
        document.querySelector(
          '.event-organizer a, .event-details__organizer, a[href*="/company/"] .hoverable-link-text, [data-anonymize="company-name"]'
        )?.innerText
      );
    }
    return clean(
      post?.querySelector(
        '.update-components-actor__name, .feed-shared-actor__name, [data-anonymize="person-name"], a[href*="/company/"] .hoverable-link-text, a[href*="/in/"] .hoverable-link-text, .update-components-actor__title span'
      )?.innerText
    ).split(' • ')[0];
  }

  function getThumbnail(video, post) {
    const poster = video?.getAttribute('data-poster-url') || video?.getAttribute('poster') || '';
    if (poster) return poster;
    if (isEventPage()) {
      return (
        document.querySelector('.event-details__hero-image, img.event-banner, .event-hero img')?.src ||
        meta('og:image')
      );
    }
    return post?.querySelector('.feed-shared-linkedin-video img, img.feed-shared-image__image')?.src || '';
  }

  /** HLS playlists requested by the page's player (event pages only; validated by the background). */
  function getPagePlaylists() {
    return (window.performance?.getEntriesByType?.('resource') || [])
      .map((r) => r.name)
      .filter((u) => /dms\.licdn\.com\/playlist\/vid\/(?:dynamic|pl)\//i.test(u) && !/\.(?:ts|m4s|aac|m4a|vtt)(?:\?|$)/i.test(u));
  }

  function collectFromVideo(video) {
    const post = isEventPage() ? null : findPostContainer(video);
    const streamUrl = getStreamUrl(video, post);
    const targetUrl = getTargetUrl(video, post);
    return {
      targetUrl: targetUrl || streamUrl,
      streamUrl: streamUrl || undefined,
      title: getTitle(post) || undefined,
      thumb: getThumbnail(video, post) || undefined,
      author: getAuthor(post) || undefined,
    };
  }

  /** The video the user is most likely looking at: playing first, then largest visible area. */
  function pickVisibleVideo() {
    const vh = window.innerHeight;
    const vw = window.innerWidth;
    let best = null;
    let bestScore = 0;
    for (const v of document.querySelectorAll('video')) {
      const r = v.getBoundingClientRect();
      const visible = Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0)) * Math.max(0, Math.min(r.right, vw) - Math.max(r.left, 0));
      const score = visible * (v.paused ? 1 : 4);
      if (score > bestScore) {
        bestScore = score;
        best = v;
      }
    }
    return best;
  }

  function videoFromElement(el) {
    if (!el) return null;
    if (el.tagName === 'VIDEO') return el;
    return (
      el.closest?.(VIDEO_WRAPPER_SELECTOR)?.querySelector('video') ||
      findPostContainer(el)?.querySelector('video') ||
      null
    );
  }

  function collectContext(mode) {
    if (mode === 'event') {
      const video = pickVisibleVideo();
      return { ...collectFromVideo(video), playlists: getPagePlaylists() };
    }
    const fromClick = mode === 'contextmenu' ? videoFromElement(window.__nimtubeLastRightClick) : null;
    const video = fromClick || pickVisibleVideo();
    if (video) return collectFromVideo(video);

    // No video element: still useful on event and single-post pages
    const post = mode === 'contextmenu' ? findPostContainer(window.__nimtubeLastRightClick) : null;
    return {
      targetUrl: getTargetUrl(null, post),
      title: getTitle(post) || undefined,
      thumb: getThumbnail(null, post) || undefined,
      author: getAuthor(post) || undefined,
    };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type !== 'NIMTUBE_LI_COLLECT') return false;
    try {
      sendResponse(collectContext(msg.mode));
    } catch (err) {
      sendResponse(null);
    }
    return false;
  });

  // --- Overlay button ---

  function openFromVideo(video) {
    let ctx = collectFromVideo(video);
    if (!ctx.targetUrl && !ctx.streamUrl) {
      if (video && video.paused) {
        try {
          const p = video.play();
          if (p) p.then(() => video.pause()).catch(() => {});
        } catch {}
      }

      setTimeout(() => {
        ctx = collectFromVideo(video);
        if (!ctx.targetUrl && !ctx.streamUrl) {
          alert('Bu videonun bağlantısı tespit edilemedi. Gönderinin sağ üstündeki "..." menüsünden "Gönderi bağlantısını kopyala" seçeneğini kullanarak bağlantıyı kopyalayıp NimTube\'a yapıştırabilirsiniz.');
          return;
        }
        dispatchOpen(ctx);
      }, 350);
      return;
    }
    dispatchOpen(ctx);
  }

  function dispatchOpen(ctx) {
    try {
      chrome.runtime.sendMessage({ type: 'OPEN_NIMTUBE', payload: ctx }, (resp) => {
        if (chrome.runtime.lastError || !resp?.success) fallbackOpen(ctx);
      });
    } catch {
      fallbackOpen(ctx);
    }
  }

  function fallbackOpen(ctx) {
    const params = new URLSearchParams({ url: ctx.targetUrl });
    if (ctx.streamUrl && ctx.streamUrl !== ctx.targetUrl) params.set('streamUrl', ctx.streamUrl);
    if (ctx.title) params.set('title', ctx.title);
    if (ctx.thumb) params.set('thumb', ctx.thumb);
    if (ctx.author) params.set('author', ctx.author);
    window.open(`${getNimTubeAppUrl()}?${params.toString()}`, '_blank');
  }

  function injectLinkedInButtons() {
    ensureLinkedInStyles();
    for (const video of document.querySelectorAll('video')) {
      if (video.getBoundingClientRect().width < MIN_VIDEO_WIDTH) continue; // avatars, previews
      const wrapper = video.closest(VIDEO_WRAPPER_SELECTOR) || video.parentElement;
      if (!wrapper || wrapper.querySelector(':scope > .nimtube-li-btn')) continue;

      const btn = document.createElement('div');
      btn.className = 'nimtube-li-btn';
      btn.title = 'NimTube ile İndir';
      btn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg><span>NimTube İndir</span>';
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        e.preventDefault();
        openFromVideo(video);
      });

      if (window.getComputedStyle(wrapper).position === 'static') wrapper.style.position = 'relative';
      wrapper.appendChild(btn);
    }
  }

  ensureLinkedInStyles();
  setInterval(injectLinkedInButtons, 1500);
}

// --- Twitter / X: In-feed video overlay and tweet context ---
if ((window.location.hostname.includes('twitter.com') || window.location.hostname.includes('x.com')) && !window.__nimtubeTwitterReady) {
  window.__nimtubeTwitterReady = true;

  function ensureTwitterStyles() {
    if (document.getElementById('nimtube-tw-styles')) return;
    const style = document.createElement('style');
    style.id = 'nimtube-tw-styles';
    style.textContent = `
      .nimtube-tw-btn {
        position: fixed !important;
        z-index: 2147483000 !important;
        display: inline-flex !important;
        align-items: center !important;
        gap: 6px !important;
        background: rgba(15, 20, 25, 0.85) !important;
        backdrop-filter: blur(8px) !important;
        -webkit-backdrop-filter: blur(8px) !important;
        border: 1px solid rgba(255, 255, 255, 0.2) !important;
        color: #ffffff !important;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif !important;
        font-size: 11.5px !important;
        font-weight: 600 !important;
        padding: 5px 11px !important;
        border-radius: 20px !important;
        cursor: pointer !important;
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.45) !important;
        transition: background-color 0.2s, border-color 0.2s, box-shadow 0.2s, transform 0.2s !important;
        opacity: 0.9 !important;
        user-select: none !important;
      }
      .nimtube-tw-btn[hidden] {
        display: none !important;
      }
      .nimtube-tw-btn:hover {
        opacity: 1 !important;
        background: rgba(239, 68, 68, 0.92) !important;
        border-color: rgba(239, 68, 68, 0.5) !important;
        transform: translateY(-1px) scale(1.03) !important;
        box-shadow: 0 6px 18px rgba(239, 68, 68, 0.4) !important;
      }
      .nimtube-tw-btn svg {
        width: 14px !important;
        height: 14px !important;
        fill: currentColor !important;
      }
      .nimtube-tw-action-btn {
        display: inline-flex !important;
        align-items: center !important;
        justify-content: center !important;
        color: rgb(113, 118, 123) !important;
        cursor: pointer !important;
        border-radius: 9999px !important;
        padding: 6px !important;
        margin-left: 2px !important;
        transition: background-color 0.2s, color 0.2s !important;
      }
      .nimtube-tw-action-btn:hover {
        color: rgb(244, 33, 46) !important;
        background-color: rgba(244, 33, 46, 0.1) !important;
      }
      .nimtube-tw-action-btn svg {
        width: 18px !important;
        height: 18px !important;
        fill: currentColor !important;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function findTweetContainer(el) {
    let cur = el;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      if (cur.tagName === 'ARTICLE' || cur.getAttribute?.('data-testid') === 'tweet') {
        return cur;
      }
      cur = cur.parentElement;
    }
    return null;
  }

  function getTweetUrl(el) {
    // Check if element is inside a quote tweet
    const quoteBox = el?.closest?.('[data-testid="quoteTweet"], div[role="link"][href*="/status/"]');
    if (quoteBox) {
      const qLink = quoteBox.querySelector('a[href*="/status/"]') || quoteBox.getAttribute?.('href');
      if (typeof qLink === 'string') return qLink.split('?')[0];
      if (qLink?.href) return qLink.href.split('?')[0];
    }

    const tweet = findTweetContainer(el);
    if (tweet) {
      const link = tweet.querySelector('a[href*="/status/"]');
      if (link?.href) return link.href.split('?')[0];
    }
    if (window.location.pathname.includes('/status/')) {
      return window.location.href.split('?')[0];
    }
    return '';
  }

  function getTwitterStream(video) {
    if (video?.src && !video.src.startsWith('blob:') && video.src.includes('twimg.com')) {
      return video.src;
    }
    try {
      const resources = window.performance?.getEntriesByType?.('resource') || [];
      for (let i = resources.length - 1; i >= 0 && i >= resources.length - 30; i--) {
        const name = resources[i]?.name || '';
        if (name.includes('video.twimg.com') && (name.includes('.mp4') || name.includes('.m3u8'))) {
          return name;
        }
      }
    } catch {}
    return '';
  }

  function openFromTwitterVideo(video) {
    const tweetUrl = getTweetUrl(video);
    const streamUrl = getTwitterStream(video);

    if (!tweetUrl && !streamUrl) {
      alert('Bu videonun tweet bağlantısı tespit edilemedi. Tweetin "Paylaş" menüsünden bağlantıyı kopyalayabilirsiniz.');
      return;
    }

    const tweet = findTweetContainer(video);
    const authorEl = tweet?.querySelector('[data-testid="User-Name"]');
    const author = authorEl ? authorEl.innerText.split('\n')[0] : 'Twitter (X)';
    const textEl = tweet?.querySelector('[data-testid="tweetText"]');
    const title = textEl ? textEl.innerText.slice(0, 120) : 'Twitter Video';

    // Check if video is inside a quote tweet
    const isQuote = !!video.closest('[data-testid="quoteTweet"], div[role="link"][href*="/status/"]');
    let quotedUrl = '';
    if (isQuote && tweet) {
      const parentLink = tweet.querySelector('a[href*="/status/"]');
      if (parentLink?.href) quotedUrl = tweetUrl; // original quote url
    }

    // Check clip index if multiple videos exist in tweet
    let clipIndex = undefined;
    if (tweet) {
      const videosInTweet = Array.from(tweet.querySelectorAll('video'));
      if (videosInTweet.length > 1) {
        clipIndex = videosInTweet.indexOf(video);
      }
    }

    const ctx = {
      targetUrl: tweetUrl || streamUrl,
      streamUrl: streamUrl || undefined,
      title,
      author,
      thumb: video.getAttribute('poster') || undefined,
      isQuote: isQuote || undefined,
      quotedUrl: quotedUrl || undefined,
      clip: clipIndex !== undefined && clipIndex >= 0 ? clipIndex : undefined,
    };

    const open = () => {
      const params = new URLSearchParams({ url: ctx.targetUrl });
      if (ctx.streamUrl && ctx.streamUrl !== ctx.targetUrl) params.set('streamUrl', ctx.streamUrl);
      if (ctx.title) params.set('title', ctx.title);
      if (ctx.thumb) params.set('thumb', ctx.thumb);
      if (ctx.author) params.set('author', ctx.author);
      if (ctx.isQuote) params.set('isQuote', 'true');
      if (ctx.quotedUrl) params.set('quotedUrl', ctx.quotedUrl);
      if (ctx.clip !== undefined) params.set('clip', String(ctx.clip));
      window.open(`${getNimTubeAppUrl()}?${params.toString()}`, '_blank');
    };

    try {
      chrome.runtime.sendMessage({ type: 'OPEN_NIMTUBE', payload: ctx }, (resp) => {
        if (chrome.runtime.lastError || !resp?.success) open();
      });
    } catch {
      open();
    }
  }

  function openFromTwitterTweet(tweet) {
    const tweetUrl = getTweetUrl(tweet);
    if (!tweetUrl) return;

    const authorEl = tweet?.querySelector('[data-testid="User-Name"]');
    const author = authorEl ? authorEl.innerText.split('\n')[0] : 'Twitter (X)';
    const textEl = tweet?.querySelector('[data-testid="tweetText"]');
    const title = textEl ? textEl.innerText.slice(0, 120) : 'Twitter Gönderisi';

    // Find first video in tweet if any
    const video = tweet?.querySelector('video');
    const streamUrl = video ? getTwitterStream(video) : '';

    const ctx = {
      targetUrl: tweetUrl,
      streamUrl: streamUrl || undefined,
      title,
      author,
      thumb: video?.getAttribute('poster') || undefined,
    };

    const open = () => {
      const params = new URLSearchParams({ url: ctx.targetUrl });
      if (ctx.streamUrl && ctx.streamUrl !== ctx.targetUrl) params.set('streamUrl', ctx.streamUrl);
      if (ctx.title) params.set('title', ctx.title);
      if (ctx.author) params.set('author', ctx.author);
      if (ctx.thumb) params.set('thumb', ctx.thumb);
      window.open(`${getNimTubeAppUrl()}?${params.toString()}`, '_blank');
    };

    try {
      chrome.runtime.sendMessage({ type: 'OPEN_NIMTUBE', payload: ctx }, (resp) => {
        if (chrome.runtime.lastError || !resp?.success) open();
      });
    } catch {
      open();
    }
  }

  // --- Floating "NimTube'a Gönder" button for the video under the pointer ---
  // It lives in its own layer on <body>, never inside X's player: anything added to the
  // player's tree sits in its stacking context and pointer handling, and with X's
  // redesigned player that broke the volume control. The button shows only while the
  // pointer is over a video and hides while one of the player's own popups is open.

  let floatBtn = null;
  let hoverVideo = null;
  let lastPointer = null;
  let framePending = false;

  function ensureFloatButton() {
    if (floatBtn && floatBtn.isConnected) return floatBtn;
    floatBtn = document.createElement('div');
    floatBtn.className = 'nimtube-tw-btn';
    floatBtn.hidden = true;
    floatBtn.setAttribute('role', 'button');
    floatBtn.title = "NimTube'a Gönder (Video, Ses & Studio Araçları)";
    floatBtn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 14.5v-9l6 4.5-6 4.5z"/></svg><span>NimTube\'a Gönder</span>';
    // Keep the press from reaching X (it would start/stop the video or open the post).
    for (const type of ['pointerdown', 'mousedown', 'mouseup', 'pointerup']) {
      floatBtn.addEventListener(type, (e) => e.stopPropagation());
    }
    floatBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      e.preventDefault();
      if (hoverVideo) openFromTwitterVideo(hoverVideo);
    });
    (document.body || document.documentElement).appendChild(floatBtn);
    return floatBtn;
  }

  /** The player root that holds a <video> and X's own controls. */
  function playerRootOf(video) {
    return video.closest('[data-testid="videoComponent"], [data-testid="videoPlayer"]') || video.parentElement;
  }

  /** The video whose player is the topmost thing at (x, y), ignoring our own button. */
  function videoAtPoint(x, y) {
    const target = document.elementsFromPoint(x, y).find((el) => !floatBtn || !floatBtn.contains(el));
    if (!target) return null;
    for (const video of document.querySelectorAll('video')) {
      const root = playerRootOf(video);
      if (!root || !root.contains(target)) continue;
      const r = video.getBoundingClientRect();
      if (r.width < 160 || r.height < 90) return null;
      // A player popup (volume slider, settings menu) is open: stay out of its way.
      if (root.querySelector('[role="dialog"], [role="menu"], [role="listbox"]')) return null;
      return video;
    }
    return null;
  }

  function updateFloatButton() {
    framePending = false;
    const btn = ensureFloatButton();
    hoverVideo = lastPointer ? videoAtPoint(lastPointer.x, lastPointer.y) : null;
    if (!hoverVideo) {
      btn.hidden = true;
      return;
    }
    const r = hoverVideo.getBoundingClientRect();
    // Stay below X's sticky page header when the video is partly scrolled under it.
    const headerH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--x-page-header-h')) || 0;
    const top = Math.max(r.top, headerH) + 10;
    if (top + 40 > r.bottom) {
      btn.hidden = true;
      return;
    }
    btn.style.top = `${Math.round(top)}px`;
    btn.style.left = `${Math.round(r.left + 10)}px`;
    btn.hidden = false;
  }

  function scheduleFloatUpdate() {
    if (framePending) return;
    framePending = true;
    requestAnimationFrame(updateFloatButton);
  }

  document.addEventListener(
    'pointermove',
    (e) => {
      lastPointer = { x: e.clientX, y: e.clientY };
      scheduleFloatUpdate();
    },
    { passive: true, capture: true }
  );
  // Timeline scrolling moves videos under a still pointer.
  window.addEventListener('scroll', scheduleFloatUpdate, { passive: true, capture: true });
  document.addEventListener(
    'mouseout',
    (e) => {
      if (e.relatedTarget) return; // still inside the page
      lastPointer = null;
      scheduleFloatUpdate();
    },
    true
  );

  function injectTwitterButtons() {
    ensureTwitterStyles();

    // Tweet Action Bar Button (in reply/retweet/like row)
    for (const group of document.querySelectorAll('article [role="group"]')) {
      if (group.querySelector('.nimtube-tw-action-btn')) continue;

      const tweet = findTweetContainer(group);
      if (!tweet) continue;

      const actionBtn = document.createElement('div');
      actionBtn.className = 'nimtube-tw-action-btn';
      actionBtn.title = "NimTube'a Gönder";
      actionBtn.setAttribute('role', 'button');
      actionBtn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 14.5v-9l6 4.5-6 4.5z"/></svg>';
      actionBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        e.preventDefault();
        openFromTwitterTweet(tweet);
      });

      group.appendChild(actionBtn);
    }
  }

  ensureTwitterStyles();
  setInterval(injectTwitterButtons, 1500);
}

