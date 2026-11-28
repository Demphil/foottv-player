/* global activeMatchId, embeddedMatchId, publicMatchId */
import { createNotice, renderNotice, startNotice, stopNotice } from './broadcast-notice.js?v=20261128-clean-neon';
import { noticeProgress, selectNextNotice } from './notice-schedule.js?v=f6c7f80719f9';
(() => {
  const api = 'https://aws-stream.koratv.click';
  const container = document.getElementById('player-container');
  if (!container) return;
  const video = document.getElementById('video');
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
    const external = window.KoraAwsRoutes?.isExternalSource?.() === true;
    return { ...notices, items: notices.items.filter(item => item.design?.placement !== 'source-bottom' || external) };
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
    if (document.hidden || container.querySelector('.watch-support[data-blocks-video="true"]:not([hidden]), .embed-modal[open]')) {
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
    const above = document.querySelector('.player-app-promotion');
    if (above) above.hidden = data.notices.showAbovePlayer === false;
    if (!data.notices.enabled) { hide(); campaign = ''; return; }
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
  video?.addEventListener('playing', () => { if (eligible()) schedule(); else hide(); });
  for (const event of ['pause', 'ended']) video?.addEventListener(event, () => { if (control?.notices.onlyWhilePlaying) hide(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { schedule(); poll(); } });
  window.addEventListener('pagehide', () => { stopped = true; events.close(); request?.abort(); clearInterval(fallback); hide(); }, { once: true });
})();
