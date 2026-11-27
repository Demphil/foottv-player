/* global Hls */
(() => {
  'use strict';
  const gateway = 'https://aws-stream.koratv.click/qa-e2e';
  const video = document.getElementById('video');
  const container = document.getElementById('player-container');
  const status = document.getElementById('status');
  let instance, controller, timer, pictureTimer, matchId, routes = [], selected = 0, active = false, waiting = false, stopped = false, failures = 0;
  const pictureFailures = new Set();
  let bar;
  const hide = () => { status.hidden = true; status.style.display = 'none'; };
  const show = text => { status.hidden = false; status.style.display = ''; status.textContent = text; };
  const validRoute = route => {
    try { const url = new URL(route.proxyUrl); return url.origin === 'https://aws-stream.koratv.click'
      && url.pathname === '/qa-e2e/api/proxy-hls' && url.searchParams.has('ticket') && !url.searchParams.has('target'); }
    catch { return false; }
  };
  function render(event) {
    if (!bar) { bar = document.createElement('div'); bar.className = 'aws-event-servers'; bar.setAttribute('role', 'group');
      bar.setAttribute('aria-label', 'سيرفرات البث'); container.before(bar); }
    bar.replaceChildren(...routes.map((route, index) => {
      const button = document.createElement('button'); button.type = 'button'; button.dataset.noPopunder = '';
      button.textContent = `سيرفر ${index + 1}`;
      button.setAttribute('aria-pressed', String(active && index === selected));
      button.addEventListener('click', click => { if (selected === index && active) return;
        if (click.isTrusted) window.MonetagAds?.trigger('switch', click); failures = 0; connect(index, true); });
      return button;
    }));
    if (event) {
      document.getElementById('match-home-name').textContent = event.homeTeam;
      document.getElementById('match-away-name').textContent = event.awayTeam;
      document.getElementById('match-panel').hidden = false;
    }
  }
  function connect(index, force = false) {
    if (stopped || !routes[index]) return;
    const changed = instance?.url !== routes[index].proxyUrl;
    if (!force && !changed && video.readyState >= 2) return;
    clearTimeout(pictureTimer); pictureTimer = null;
    selected = index; instance?.destroy(); instance = null; active = true; waiting = false;
    [...bar.children].forEach((button, item) => button.setAttribute('aria-pressed', String(item === index)));
    show('جاري تحميل البث...');
    if (Hls.isSupported()) {
      instance = new Hls({ maxBufferLength: 12, maxMaxBufferLength: 24, backBufferLength: 5,
        fragLoadingMaxRetry: 2, manifestLoadingMaxRetry: 2,
        ...(window.HdPngTs ? { fLoader: window.HdPngTs.fragmentLoader(Hls.DefaultConfig.loader) } : {}) });
      instance.on(Hls.Events.MANIFEST_PARSED, () => video.play().catch(hide));
      instance.on(Hls.Events.ERROR, (_event, data) => {
        if (!data.fatal || stopped) return;
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR && failures++ < 2) return instance.recoverMediaError();
        if (routes.length > 1 && failures++ < routes.length + 2) return connect((selected + 1) % routes.length, true);
        show('تعذر الاتصال بالبث. حاول مجددًا.');
      });
      instance.loadSource(routes[index].proxyUrl); instance.attachMedia(video);
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = routes[index].proxyUrl; video.play().catch(hide);
    } else { active = false; show('هذا المتصفح لا يدعم تشغيل البث.'); }
  }
  async function refresh({ force = false, background = false } = {}) {
    if (stopped || !matchId) return false;
    clearTimeout(timer); timer = null; controller?.abort(); controller = new AbortController();
    const request = controller, deadline = setTimeout(() => request.abort(), 5000);
    try {
      const response = await fetch(`${gateway}/api/event-stream?match=${encodeURIComponent(matchId)}`, {
        cache: 'no-store', credentials: 'omit', signal: request.signal
      });
      const body = await response.json();
      if (controller !== request || stopped) return false;
      if (response.status === 503 && body.error?.code === 'STREAM_PREPARING' && (waiting || (!background && video.readyState < 2))) {
        waiting = true; show('يجري تجهيز البث، سيبدأ التشغيل تلقائيًا.');
        timer = setTimeout(() => refresh({ background: true }), 15000);
        return true;
      }
      const next = Array.isArray(body.routes) ? body.routes.filter(validRoute).slice(0, 24) : [];
      if (!response.ok || !body.ok || body.matchId !== matchId || !next.length) return false;
      const previous = routes[selected]?.proxyUrl;
      for (const failed of pictureFailures) if (!next.some(route => route.proxyUrl === failed)) pictureFailures.delete(failed);
      routes = next; selected = Math.min(selected, routes.length - 1); render(body.event);
      if (!background || active || video.readyState < 2) connect(selected, force || (active && previous !== routes[selected].proxyUrl));
      const expiry = Date.parse(body.expiresAt);
      timer = setTimeout(() => refresh({ background: true }), Number.isFinite(expiry) ? Math.max(10000, expiry - Date.now() - 15000) : 60000);
      return active;
    } catch { return false; }
    finally {
      clearTimeout(deadline);
      if (controller === request && !timer && !stopped) timer = setTimeout(() => refresh({ background: true }), 30000);
    }
  }
  window.KoraAwsRoutes = Object.freeze({
    isActive: () => active || waiting,
    async tryStart(id) { if (!id || stopped) return false; matchId = id; return refresh({ force: true }); }
  });
  video.addEventListener('playing', () => {
    if (!active) return;
    hide(); failures = 0; clearTimeout(pictureTimer);
    if (video.videoWidth > 0 || routes.length < 2) return;
    const route = routes[selected]?.proxyUrl;
    pictureTimer = setTimeout(() => {
      pictureTimer = null;
      if (stopped || video.videoWidth > 0 || routes[selected]?.proxyUrl !== route) return;
      pictureFailures.add(route);
      const next = routes.findIndex(item => !pictureFailures.has(item.proxyUrl));
      if (next >= 0) connect(next, true);
      else show('تعذر عرض الصورة. اختر سيرفرًا آخر أو أعد المحاولة.');
    }, 8000);
  });
  window.addEventListener('pagehide', () => { stopped = true; clearTimeout(timer); clearTimeout(pictureTimer); pictureFailures.clear(); controller?.abort(); instance?.destroy(); }, { once: true });
})();
