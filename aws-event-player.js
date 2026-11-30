/* global Hls */
(() => {
  'use strict';
  const gateway = 'https://aws-stream.koratv.click/qa-e2e';
  const video = document.getElementById('video');
  const container = document.getElementById('player-container');
  const status = document.getElementById('status');
  let instance, controller, timer, pictureTimer, matchId, routes = [], selected = 0, active = false, waiting = false, stopped = false, failures = 0, waitingSince = 0;
  const pictureFailures = new Set();
  let terminalState = false, recoveryAttempts = 0;
  let bar, connectedRoute;
  const hide = () => { status.hidden = true; status.style.display = 'none'; status.classList.remove('aws-state-detailed'); };
  const show = text => { status.hidden = false; status.style.display = ''; status.classList.remove('aws-state-detailed'); status.textContent = text; };
  function showUnavailable(text = 'يرجى الانتظار قليلًا أو إعادة المحاولة.', { retry = true } = {}) {
    status.hidden = false; status.style.display = ''; status.classList.add('aws-state-detailed');
    const card = document.createElement('div'); card.className = 'aws-state-card';
    const title = document.createElement('strong'); title.textContent = text;
    const actions = document.createElement('div'); actions.className = 'aws-state-actions';
    if (retry) {
      const button = document.createElement('button'); button.type = 'button'; button.dataset.noPopunder = '';
      const icon = document.createElement('img'); icon.src = './icons/refresh-cw.svg'; icon.alt = ''; icon.width = 18; icon.height = 18;
      button.append(icon, document.createTextNode('إعادة المحاولة'));
      button.onclick = () => { terminalState = false; pictureFailures.clear(); failures = 0; waitingSince = Date.now(); waiting = true; refresh({ force: true }); };
      actions.append(button);
    }
    card.append(title, actions); status.replaceChildren(card);
  }
  function recoverAutomatically() {
    if (stopped) return;
    active = false; waiting = true; waitingSince = Date.now();
    pictureFailures.clear(); failures = 0;
    instance?.destroy(); instance = null; clearTimeout(pictureTimer); pictureTimer = null;
    showUnavailable();
    clearTimeout(timer); timer = setTimeout(() => refresh({ force: true }), Math.min(30000, 5000 * 2 ** Math.min(recoveryAttempts++, 3)));
  }
  const validRoute = route => {
    try { const url = new URL(route.proxyUrl); return url.origin === 'https://aws-stream.koratv.click'
      && url.pathname === '/qa-e2e/api/proxy-hls' && url.searchParams.has('ticket') && !url.searchParams.has('target'); }
    catch { return false; }
  };
  const routeKey = route => route?.id || route?.name || route?.proxyUrl;
  async function preferredVideoRoute(candidates, signal) {
    // Probe only small playlists, never media chunks or another browser session.
    for (let index = 0; index < Math.min(candidates.length, 3); index++) {
      if (pictureFailures.has(routeKey(candidates[index]))) continue;
      const abort = new AbortController(), deadline = setTimeout(() => abort.abort(), 2500);
      const onAbort = () => abort.abort();
      signal.addEventListener('abort', onAbort, { once: true });
      let reader;
      try {
        if (signal.aborted) return 0;
        const response = await fetch(candidates[index].proxyUrl, { credentials: 'omit', signal: abort.signal });
        if (!response.ok || !response.body) continue;
        reader = response.body.getReader();
        const decoder = new TextDecoder(); let text = '', bytes = 0;
        while (bytes < 131072) {
          const part = await reader.read();
          if (part.done) break;
          bytes += part.value.byteLength;
          if (bytes > 131072) break;
          text += decoder.decode(part.value, { stream: true });
          if (/#EXT-X-STREAM-INF:[^\r\n]*(?:RESOLUTION=\d+x\d+|CODECS="[^"]*(?:avc|hvc|hev|av01|vp0))/i.test(text)) return index;
        }
      } catch {} finally {
        clearTimeout(deadline); signal.removeEventListener('abort', onAbort);
        await reader?.cancel().catch(() => {}); abort.abort();
      }
    }
    return Math.max(0, candidates.findIndex(route => !pictureFailures.has(routeKey(route))));
  }
  function failPicture() {
    if (stopped || !active) return;
    pictureFailures.add(routeKey(routes[selected]));
    const next = routes.findIndex(route => !pictureFailures.has(routeKey(route)));
    if (next >= 0) return connect(next, true);
    video.pause(); recoverAutomatically();
  }
  function watchPicture(delay = 16000) {
    if (pictureTimer || video.videoWidth > 0) return;
    const key = routeKey(routes[selected]);
    pictureTimer = setTimeout(() => {
      pictureTimer = null;
      if (stopped || video.videoWidth > 0 || routeKey(routes[selected]) !== key) return;
      failPicture();
    }, delay);
  }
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
    const changed = connectedRoute !== routeKey(routes[index]);
    if (!force && !changed && video.readyState >= 2) return;
    clearTimeout(pictureTimer); pictureTimer = null;
    selected = index; instance?.destroy(); instance = null; connectedRoute = routeKey(routes[index]); active = true; waiting = false; waitingSince = 0;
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
        recoverAutomatically();
      });
      instance.loadSource(routes[index].proxyUrl); instance.attachMedia(video); watchPicture();
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = routes[index].proxyUrl; video.play().catch(hide); watchPicture();
    } else { active = false; show('هذا المتصفح لا يدعم تشغيل البث.'); }
  }
  async function refresh({ force = false, background = false } = {}) {
    if (stopped || !matchId || window.KoraPageMode?.detailsOnly) return false;
    clearTimeout(timer); timer = null; controller?.abort(); controller = new AbortController();
    const request = controller, deadline = setTimeout(() => request.abort(), 5000);
    try {
      const response = await fetch(`${gateway}/api/event-stream?match=${encodeURIComponent(matchId)}`, {
        cache: 'no-store', credentials: 'omit', signal: request.signal
      });
      const body = await response.json();
      if (controller !== request || stopped) return false;
      if (response.status === 503 && body.error?.code === 'STREAM_PREPARING' && (waiting || (!background && video.readyState < 2))) {
        waiting = true; waitingSince ||= Date.now();
        const delayed = Date.now() - waitingSince >= 12000;
        if (delayed) showUnavailable();
        else show('جارٍ الاتصال بالبث...');
        timer = setTimeout(() => refresh({ background: true }), delayed ? 20000 : 3000);
        return true;
      }
      if (['SOURCE_UNAVAILABLE', 'MATCH_UNAVAILABLE', 'event_not_selected'].includes(body.error?.code || body.error)) {
        // A temporary directory miss must not cover a stream that is still delivering video.
        if (active && video.readyState >= 2 && video.videoWidth > 0 && (body.error?.code || body.error) !== 'event_not_selected') {
          timer = setTimeout(() => refresh({ background: true }), 20000);
          return true;
        }
        if (!active && !waiting && video.readyState >= 2) return false;
        waiting = true;
        terminalState = false;
        showUnavailable('يرجى الانتظار قليلًا أو إعادة المحاولة.');
        timer = setTimeout(() => refresh({ background: true }), Math.min(60000, Math.max(20000, Number(body.retryAfterSeconds || 20) * 1000)));
        return true;
      }
      const next = Array.isArray(body.routes) ? body.routes.filter(validRoute).slice(0, 24) : [];
      if (!response.ok || !body.ok || body.matchId !== matchId || !next.length) return false;
      const previousKey = routeKey(routes[selected]);
      for (const failed of pictureFailures) if (!next.some(route => routeKey(route) === failed)) pictureFailures.delete(failed);
      let choice = next.findIndex(route => routeKey(route) === previousKey);
      if ((!routes.length && !background) || waiting) {
        clearTimeout(deadline);
        choice = await preferredVideoRoute(next, request.signal);
        if (controller !== request || stopped || request.signal.aborted) return false;
      }
      routes = next; selected = choice >= 0 ? choice : Math.min(selected, routes.length - 1); render(body.event);
      if (!background || !active || video.readyState < 2 || previousKey !== routeKey(routes[selected])) connect(selected, force);
      const expiry = Date.parse(body.expiresAt);
      const renewalDelay = Number.isFinite(expiry) ? Math.max(10000, expiry - Date.now() - 90000) : 60000;
      timer = setTimeout(() => refresh({ background: true }), body.partial === true ? Math.min(20000, renewalDelay) : renewalDelay);
      return active;
    } catch {
      if (waiting || !background && video.readyState < 2) {
        waiting = true; showUnavailable(); return true;
      }
      return false;
    }
    finally {
      clearTimeout(deadline);
      if (controller === request && !timer && !stopped && !terminalState) timer = setTimeout(() => refresh({ background: true }), 30000);
    }
  }
  window.KoraAwsRoutes = Object.freeze({
    isActive: () => active || waiting || terminalState,
    isExternalSource: () => active && !stopped && routes.some(validRoute),
    async tryStart(id) {
      await window.KoraPageMode?.ready;
      if (!id || window.KoraPageMode?.detailsOnly) return false;
      if (stopped) return terminalState;
      matchId = id;
      if (window.KoraMatchFinal?.matchId === id && finishConfirmed(window.KoraMatchFinal)) return true;
      terminalState = false; return refresh({ force: true });
    }
  });
  video.addEventListener('playing', () => {
    if (!active) return;
    if (video.videoWidth > 0) { hide(); failures = 0; recoveryAttempts = 0; clearTimeout(pictureTimer); pictureTimer = null; }
    else { show('جاري تحميل صورة البث...'); watchPicture(8000); }
  });
  function finishConfirmed(confirmation) {
    if (confirmation?.source !== 'kooora' || confirmation.matchId !== matchId
      || !Number.isFinite(confirmation.confirmedAt) || confirmation.confirmedAt > Date.now() + 300000) return false;
    terminalState = true; stopped = true; active = false; waiting = false;
    clearTimeout(timer); clearTimeout(pictureTimer); controller?.abort();
    instance?.destroy(); instance = null; routes = [];
    video.pause(); video.removeAttribute('src'); video.load();
    if (bar) bar.hidden = true;
    showUnavailable('انتهت المباراة.', { retry: false });
    return true;
  }
  window.addEventListener('kora:match-ended', event => finishConfirmed(event.detail));
  window.addEventListener('pagehide', () => { stopped = true; clearTimeout(timer); clearTimeout(pictureTimer); pictureFailures.clear(); controller?.abort(); instance?.destroy(); }, { once: true });
})();
