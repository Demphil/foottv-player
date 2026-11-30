import { SUPPORT_HINT_KEY, initialSupportState, evaluateSupport, providerSupportStatus,
  probeErrorStatus, providerHealthAttested, supportProviderSource } from './view-support-state.js?v=20261130-support3';

function startSupportNotice() {
  const container = document.getElementById('player-container'), video = document.getElementById('video');
  const panel = document.getElementById('watch-support-panel'), button = document.getElementById('watch-support-check');
  const feedback = document.getElementById('watch-support-feedback');
  if (!container || !video || !panel || !button || !feedback) return;
  try { localStorage.removeItem(SUPPORT_HINT_KEY); } catch {}
  let state = initialSupportState(), started = !video.paused || video.currentTime > 0;
  let checking = false, timer, stopped = false, lastCheckAt = 0;
  let healthSample, healthSampleAt = 0, providerSample;
  const probeUrl = new URL('./ads/prebid-ads.js', import.meta.url);
  probeUrl.searchParams.set('v', '20261130-support3');
  const controlUrl = new URL('./icons/tv.svg', import.meta.url);
  const bait = document.createElement('div');
  bait.className = 'adsbox ad-banner advertisement';
  bait.setAttribute('aria-hidden', 'true');
  Object.assign(bait.style, { position: 'fixed', left: '-10000px', top: '0', width: '10px', height: '10px', pointerEvents: 'none' });
  document.body.appendChild(bait);

  function mount() {
    const fullscreen = document.fullscreenElement || container.querySelector('.plyr--fullscreen-fallback');
    const host = fullscreen && container.contains(fullscreen) && fullscreen.contains(video)
      ? fullscreen : container;
    if (panel.parentElement !== host) host.appendChild(panel);
  }
  function render() {
    mount();
    const wasHidden = panel.hidden;
    panel.hidden = !started || !state.blocked;
    panel.dataset.state = state.blocked ? 'blocked' : state.verdict;
    panel.dataset.reason = state.reason || 'local';
    panel.dataset.playback = started ? 'started' : 'waiting';
    panel.dataset.blocksVideo = 'true';
    button.disabled = checking;
    panel.setAttribute('aria-busy', String(checking));
    panel.setAttribute('aria-modal', String(!panel.hidden));
    panel.tabIndex = -1;
    feedback.hidden = !checking && state.verdict !== 'unknown';
    feedback.dataset.kind = checking ? 'checking' : 'network';
    container.classList.toggle('watch-support-blocked', !panel.hidden);
    if (wasHidden !== panel.hidden) {
      window.dispatchEvent(new CustomEvent('watch-support-change', { detail: { blocked: !panel.hidden } }));
      if (!panel.hidden && document.hasFocus()) button.focus({ preventScroll: true });
    }
  }
  function schedule(delay = 30000) {
    clearTimeout(timer);
    if (!stopped) timer = setTimeout(() => {
      if (document.visibilityState === 'visible' && (started || state.blockedChecks === 1 || state.clearChecks === 1)) check(); else schedule();
    }, delay);
  }
  function sampleProbe() {
    return new Promise(resolve => {
      const script = document.createElement('script');
      const token = Array.from(crypto.getRandomValues(new Uint32Array(2)), value => value.toString(16)).join('-');
      let executed = false, done = false;
      const onProbe = event => { if (event.detail === token) executed = true; };
      const finish = result => {
        if (done) return;
        done = true; clearTimeout(timeout);
        window.removeEventListener('watch-support-probe', onProbe); script.remove(); resolve(result);
      };
      window.addEventListener('watch-support-probe', onProbe);
      script.dataset.probe = token; script.src = probeUrl.href; script.async = true;
      script.onload = () => finish(executed ? 'clear' : 'unknown');
      script.onerror = () => {
        fetch(probeUrl, { method: 'HEAD', cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(2500) })
          .then(response => finish(probeErrorStatus({ httpStatus: response.status })))
          .catch(error => finish(probeErrorStatus({ errorName: error.name })));
      };
      const timeout = setTimeout(() => finish('unknown'), 3500);
      document.head.appendChild(script);
    });
  }
  function providerRecords() {
    return providerSupportStatus([...document.querySelectorAll('script[data-koratv-monetag="true"]')].map(script => ({
      zone: script.dataset.zone, state: script.dataset.supportState, policyBlocked: script.dataset.supportPolicy === 'blocked',
    })), [window.MonetagAds?.config?.multitagZoneId].filter(Boolean));
  }
  function sampleProvider() {
    const source = supportProviderSource(window.MonetagAds?.config, window.MonetagDomains?.domains);
    if (!source || providerRecords() === 'ready') return Promise.resolve({ probe: 'clear', healthy: false });
    if (!state.blocked && state.clearChecks >= 2 && providerSample?.source === source
      && Date.now() - providerSample.checkedAt < 60000) return Promise.resolve(providerSample.result);
    const health = healthSample?.source === source && Date.now() - healthSampleAt < 60000
      ? Promise.resolve(providerHealthAttested(healthSample, source))
      : fetch('https://aws-stream.koratv.click/site-metadata/match-details.json', {
      cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(3000),
    }).then(response => response.ok ? response.json() : null).then(body => {
      const value = body?.supportNetwork;
      panel.dataset.networkSampleSource = value?.source || '';
      panel.dataset.networkSampleAge = String(Date.now() - value?.checkedAt);
      healthSample = value; healthSampleAt = Date.now();
      return providerHealthAttested(value, source);
    }).catch(() => false);
    return new Promise(resolve => {
      const link = document.createElement('link'), url = new URL(source);
      url.searchParams.set('_support_probe', String(Date.now()));
      let done = false, policyBlocked = false;
      const policy = event => {
        if (event.disposition !== 'enforce' || !event.effectiveDirective.startsWith('script-src')) return;
        try { if (new URL(event.blockedURI).origin === url.origin) policyBlocked = true; } catch {}
      };
      const finish = async probe => {
        if (done) return; done = true;
        const healthy = await health;
        clearTimeout(timeout); document.removeEventListener('securitypolicyviolation', policy); link.remove();
        const result = { probe: policyBlocked ? 'unknown' : probe, healthy };
        if (result.probe === 'clear') providerSample = { source, checkedAt: Date.now(), result };
        resolve(result);
      };
      document.addEventListener('securitypolicyviolation', policy);
      // Preload only: detect delivery filtering without executing an ad or making an impression.
      link.rel = 'preload'; link.as = 'script'; link.href = url.href;
      link.onload = () => finish('clear'); link.onerror = () => finish('blocked');
      const timeout = setTimeout(() => finish('unknown'), 3500);
      document.head.appendChild(link);
    });
  }
  async function check() {
    if (checking || stopped) return;
    checking = true; lastCheckAt = Date.now(); render();
    try {
      const control = fetch(controlUrl, { method: 'HEAD', cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(3500) })
        .then(response => response.ok).catch(() => false);
      const [controlHealthy, probe, provider] = await Promise.all([control, sampleProbe(), sampleProvider()]);
      const style = getComputedStyle(bait);
      const cosmeticHidden = !bait.isConnected || bait.offsetHeight === 0 || bait.offsetWidth === 0
        || style.display === 'none' || style.visibility === 'hidden';
      panel.dataset.providers = providerRecords(); panel.dataset.probe = probe; panel.dataset.control = String(controlHealthy);
      panel.dataset.providerProbe = provider.probe; panel.dataset.networkHealthy = String(provider.healthy);
      if (!stopped) state = evaluateSupport(state, { controlHealthy, probe, cosmeticHidden,
        providerProbe: provider.probe, providerHealthy: provider.healthy });
    } catch {
      if (!stopped) state = evaluateSupport(state, { controlHealthy: false, probe: 'unknown' });
    } finally {
      checking = false;
      if (!stopped) {
        render();
        schedule(state.blockedChecks === 1 || state.clearChecks === 1 ? 1000 : 30000);
      }
    }
  }
  button.addEventListener('click', event => {
    clearTimeout(timer);
    providerSample = null;
    window.dispatchEvent(new CustomEvent('watch-support-retry', { detail: { userGesture: event.isTrusted } }));
    check();
  });
  window.addEventListener('watch-support-provider', () => { if (started) check(); });
  panel.addEventListener('click', event => event.stopPropagation());
  panel.addEventListener('keydown', event => {
    if (!panel.hidden) {
      event.stopPropagation();
      if (event.key === 'Tab') { event.preventDefault(); (button.disabled ? panel : button).focus({ preventScroll: true }); }
    }
  });
  video.addEventListener('playing', () => {
    started = true; render();
    if (state.verdict === 'unknown' || state.blockedChecks === 1 || Date.now() - lastCheckAt > 10000) check();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - lastCheckAt > 10000) check();
  });
  window.addEventListener('online', () => check());
  const observer = new MutationObserver(mount);
  observer.observe(container, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  document.addEventListener('fullscreenchange', mount);
  window.addEventListener('pagehide', event => {
    clearTimeout(timer);
    if (event.persisted) return;
    stopped = true; observer.disconnect(); document.removeEventListener('fullscreenchange', mount); bait.remove();
  });
  window.addEventListener('pageshow', event => { if (event.persisted) check(); });
  render(); check();
}
startSupportNotice();
