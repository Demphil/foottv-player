/* global activeMatchId, embeddedMatchId, publicMatchId */
import { createNotice, renderNotice, startNotice, stopNotice } from './broadcast-notice.js?v=20261201-full-banner1';
import { noticeProgress, selectNextNotice, selectPersistentNotices } from './notice-schedule.js?v=20261130-support3';
(() => {
  const api = 'https://aws-stream.koratv.click';
  const container = document.getElementById('player-container');
  if (!container) return;
  const video = document.getElementById('video');
  const strip = createNotice(container);
  strip.card.dataset.persistent = 'true';
  const preloadedImages = new Map();
  let stripTimer, stripId = '', stripSignature = '';
  let control, campaign = '', timer, revision = -1, disconnected = true, stopped = false, request;
  let progress = noticeProgress();
  const view = createNotice(container, { onClose: () => { hide(); schedule(); }, onImage: src => {
    fullImage.src = src; viewer.hidden = false; dismiss.focus();
  } });
  const viewer = document.createElement('div'); viewer.className = 'notice-image-viewer'; viewer.hidden = true;
  viewer.setAttribute('role', 'dialog'); viewer.setAttribute('aria-label', 'صورة الإشعار');
  const fullImage = document.createElement('img'); fullImage.alt = 'صورة الإشعار';
  const dismiss = document.createElement('button'); dismiss.type = 'button'; dismiss.className = 'notice-close';
  dismiss.textContent = '×'; dismiss.setAttribute('aria-label', 'إغلاق الصورة'); viewer.append(fullImage, dismiss); container.append(viewer);
  function closeImage() { viewer.hidden = true; if (!view.card.hidden) view.media.focus(); }
  dismiss.onclick = closeImage; viewer.onkeydown = event => { if (event.key === 'Escape') closeImage(); };
  function matchKey() { const id = activeMatchId || embeddedMatchId; return /^\d{20}$/.test(id) ? id : id ? publicMatchId(id) : ''; }
  function storageKey() { return `broadcast-notice:${campaign}${control?.notices.repeatScope === 'match' ? ':' + matchKey() : ''}`; }
  function save() { try { sessionStorage.setItem(storageKey(), JSON.stringify(progress)); } catch {} }
  function hide() { clearTimeout(timer); stopNotice(view); view.card.hidden = true; viewer.hidden = true; }
  function scopedNotices() {
    const notices = control?.notices;
    if (!notices) return;
    return { ...notices, items: notices.items.filter(item => item.design?.placement !== 'source-bottom') };
  }
  function persistentItems() {
    return selectPersistentNotices(control?.notices, { external: window.KoraAwsRoutes?.isExternalSource?.() === true,
      embedded: window.self !== window.top, matchId: matchKey() });
  }
  function hideStrip() { clearTimeout(stripTimer); stripTimer = null; stopNotice(strip); strip.card.hidden = true; }
  function supportBlocked() { return Boolean(container.querySelector('.watch-support[data-blocks-video="true"]:not([hidden])')); }
  function refreshStrip({ advance = false } = {}) {
    clearTimeout(stripTimer); stripTimer = null;
    const items = persistentItems();
    if (stopped || !items.length || !video || video.paused || video.ended || video.readyState < 2 || supportBlocked()) {
      hideStrip(); return;
    }
    let index = Math.max(0, items.findIndex(item => item.id === stripId));
    if (advance) index = (index + 1) % items.length;
    const item = items[index], signature = JSON.stringify(item);
    if (stripId !== item.id || stripSignature !== signature) {
      stripId = item.id; stripSignature = signature;
      renderNotice(strip, { ...item, design: { ...item.design, motion: 'none', closable: false } }, api);
    }
    strip.card.hidden = false;
    // Supplier-cover banners remain mounted; multiple languages rotate without a hide interval or repeat cap.
    if (items.length > 1 && !document.hidden) stripTimer = setTimeout(() => refreshStrip({ advance: true }),
      Math.max(5, Math.min(120, Number(item.duration || control.notices.duration) || 20)) * 1000);
  }
  function preloadStrips() {
    const keep = new Set();
    for (const item of control?.notices.items || []) {
      if (item.enabled === false || item.kind !== 'banner' || item.design?.placement !== 'source-bottom' || !item.image) continue;
      const source = api + item.image; keep.add(source);
      if (!preloadedImages.has(source)) { const image = new Image(); image.decoding = 'async'; image.src = source; preloadedImages.set(source, image); }
    }
    for (const source of preloadedImages.keys()) if (!keep.has(source)) preloadedImages.delete(source);
  }
  function eligible() {
    const notices = scopedNotices(), embedded = window.self !== window.top;
    return !stopped && Boolean(notices?.enabled && notices.items.some(item => item.enabled !== false) && (!notices.matchIds.length || notices.matchIds.includes(matchKey()))
      && !(notices.surface === 'watch' && embedded) && !(notices.surface === 'embed' && !embedded)
      && (!notices.onlyWhilePlaying || (video && !video.paused && !video.ended)));
  }
  function schedule() {
    if (!view.card.hidden) return;
    clearTimeout(timer);
    if (!eligible() || !selectNextNotice(scopedNotices(), progress)) return;
    if (!progress.nextAt) { progress.nextAt = Date.now() + (control.notices.firstDelay || 0) * 1000; save(); }
    timer = setTimeout(next, Math.max(0, progress.nextAt - Date.now()));
  }
  function next() {
    hide();
    if (!eligible()) return;
    if (document.hidden || supportBlocked() || container.querySelector('.embed-modal[open]')) {
      timer = setTimeout(next, 15000); return;
    }
    const selected = selectNextNotice(scopedNotices(), progress);
    if (!selected) return;
    const { item, id } = selected, duration = item.duration || control.notices.duration;
    renderNotice(view, item, api); startNotice(view, duration);
    progress.cursor = selected.cursor; progress.shown++; progress.counts[id] = (progress.counts[id] || 0) + 1;
    progress.nextAt = Date.now() + (duration + (item.interval ?? control.notices.interval)) * 1000; save();
    timer = setTimeout(() => { hide(); schedule(); }, duration * 1000);
  }
  function apply(data) {
    if (stopped || !data?.notices || !Array.isArray(data.notices.items) || !Array.isArray(data.notices.matchIds) || data.revision === revision) return;
    revision = data.revision; control = data;
    preloadStrips(); refreshStrip();
    const above = document.querySelector('.player-app-promotion');
    if (above) above.hidden = data.notices.showAbovePlayer === false;
    if (!data.notices.enabled) { hide(); hideStrip(); campaign = ''; return; }
    if (campaign !== data.notices.campaign) {
      campaign = data.notices.campaign;
      try { progress = noticeProgress(JSON.parse(sessionStorage.getItem(storageKey()) || 'null'), data.notices.items); }
      catch { progress = noticeProgress(); }
      hide(); schedule();
    }
  }
  // Ad updates are independent: never reconnect, pause, mute or replace the video.
  const events = new EventSource(`${api}/api/broadcast-events`);
  events.addEventListener('control', event => { disconnected = false; try { apply(JSON.parse(event.data)); } catch {} });
  events.onerror = () => { disconnected = true; };
  async function poll() {
    if (stopped || !disconnected || document.hidden || request) return;
    const controller = new AbortController(); request = controller;
    const deadline = setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetch(`${api}/api/broadcast-control`, { cache: 'no-store', credentials: 'omit', signal: controller.signal });
      if (response.ok) apply(await response.json());
    } catch {} finally { clearTimeout(deadline); if (request === controller) request = null; }
  }
  const fallback = setInterval(poll, 15000); poll();
  video?.addEventListener('playing', () => { refreshStrip(); if (eligible()) schedule(); else hide(); });
  for (const event of ['pause', 'ended']) video?.addEventListener(event, () => { hideStrip(); if (control?.notices.onlyWhilePlaying) hide(); });
  window.addEventListener('watch-support-change', () => { refreshStrip(); if (!supportBlocked()) schedule(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { refreshStrip(); schedule(); poll(); } else clearTimeout(stripTimer); });
  window.addEventListener('pagehide', () => { stopped = true; events.close(); request?.abort(); clearInterval(fallback); hide(); hideStrip(); preloadedImages.clear(); }, { once: true });
})();
