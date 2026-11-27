/* global currentMatchInfo, renderMatchPanel, cleanScore, cardTotal, updateChannelLabel, escapeHtml */
(() => {
  'use strict';
  const origin = 'https://aws-stream.koratv.click';
  const matchId = new URL(location.href).searchParams.get('match') || '';
  const panel = document.getElementById('match-panel');
  if (!panel || !/^\d{20}$/.test(matchId)) return;
  const imageHosts = new Set(['cdn.sportfeeds.io', 'media.api-sports.io', 'media-1.api-sports.io', 'media-2.api-sports.io', 'media-3.api-sports.io']);
  let timer, request, stopped = false, lastMatch;
  const text = (id, value) => { const node = document.getElementById(id); if (node) node.textContent = value ?? ''; };
  const sourceLabel = document.createElement('p');
  sourceLabel.className = 'match-data-updated';
  panel.querySelector('.match-panel-teams').after(sourceLabel);

  function image(side, url, name) {
    const node = document.getElementById(`match-${side}-logo`);
    if (!node) return;
    let allowed = '';
    try { const candidate = new URL(url); if (candidate.protocol === 'https:' && imageHosts.has(candidate.hostname)
      && !candidate.username && !candidate.password) allowed = candidate.href; } catch {}
    node.alt = name ? `شعار ${name}` : '';
    node.width = 40; node.height = 40; node.decoding = 'async';
    node.referrerPolicy = 'no-referrer'; node.hidden = !allowed;
    if (allowed && node.src !== allowed) node.src = allowed;
    if (!allowed) node.removeAttribute('src');
    node.onerror = () => { node.hidden = true; };
  }

  function apply(match) {
    if (!match || match.publicMatchId !== matchId || typeof match.homeTeam !== 'string' || typeof match.awayTeam !== 'string') return;
    lastMatch = match; currentMatchInfo = match;
    panel.hidden = false;
    text('match-home-name', match.homeTeam); text('match-away-name', match.awayTeam);
    text('match-home-name-ar', ''); text('match-away-name-ar', '');
    image('home', match.homeLogo, match.homeTeam); image('away', match.awayLogo, match.awayTeam);
    text('match-league', match.league); text('match-score', cleanScore(match.score));
    const ended = match.playbackState === 'ended', live = match.playbackState === 'live';
    text('match-state-pill', ended ? 'انتهت' : live ? 'مباشر الآن' : 'قريباً');
    text('match-minute', match.snapshotStale && match.dataSource !== 'api-football' ? 'آخر بيانات متاحة'
      : ended ? 'النتيجة النهائية' : live && match.liveMinute != null ? `${match.liveMinute}${match.liveExtraMinute ? `+${match.liveExtraMinute}` : ''}'`
        : live ? 'مباشر' : new Date(match.scheduledAt).toLocaleTimeString('ar-MA', { timeZone: 'Africa/Casablanca', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }));
    text('match-yellow-cards', cardTotal(match.yellowCards)); text('match-red-cards', cardTotal(match.redCards));
    for (const side of ['home', 'away']) {
      const cards = document.getElementById(`match-${side}-cards`);
      if (cards) cards.innerHTML = ['yellow', 'red'].map(color => {
        const count = Number(match[`${color}Cards`]?.[side]);
        return Number.isFinite(count) && count > 0 ? `<span><i class="card-dot ${color}"></i>${Math.min(99, count)}</span>` : '';
      }).join('');
    }
    updateChannelLabel(match.channelName); renderMatchPanel();
    const goals = document.getElementById('match-goals');
    if (goals) goals.innerHTML = (match.goals || []).filter(goal => goal?.player).slice(0, 8)
      .map(goal => `<span>${escapeHtml(goal.minute ? `${goal.minute}' ` : '')}${escapeHtml(goal.player)}</span>`).join('');
    const at = Date.parse(match.detailsUpdatedAt || match.scheduleUpdatedAt || '');
    const time = Number.isFinite(at) ? new Date(at).toLocaleTimeString('ar-MA', { timeZone: 'Africa/Casablanca', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : '';
    sourceLabel.textContent = `${match.dataSource === 'api-football' ? 'API-Football' : 'Kooora'}${time ? ` · آخر تحديث ${time}` : ''}${match.detailsStale || match.snapshotStale ? ' · بيانات محفوظة' : ''}`;
  }

  async function poll() {
    clearTimeout(timer);
    if (stopped || document.hidden || request) return;
    const controller = new AbortController(); request = controller;
    const deadline = setTimeout(() => controller.abort(), 5000);
    let delay = lastMatch?.playbackState === 'ended' ? 15 * 60000 : 120000;
    try {
      const response = await fetch(`${origin}/site-metadata/match-details.json`, {
        credentials: 'omit', signal: controller.signal, headers: { Accept: 'application/json' }
      });
      if (!response.ok) return;
      const length = Number(response.headers.get('content-length'));
      if (length > 2 * 1024 * 1024) return;
      const body = await response.json();
      const age = Date.now() - Date.parse(body.generatedAt || '');
      if (stopped || body.version !== 1 || !Number.isFinite(age) || age < -300000 || age > 48 * 60 * 60000) return;
      apply(body.matches?.[matchId]);
      delay = lastMatch?.playbackState === 'ended' ? 15 * 60000 : 120000;
    } catch {
      // Keep the last match context; this path never controls video playback.
    } finally {
      clearTimeout(deadline); if (request === controller) request = null;
      if (!stopped) timer = setTimeout(poll, delay);
    }
  }
  document.addEventListener('visibilitychange', () => {
    clearTimeout(timer);
    if (document.hidden) request?.abort(); else poll();
  });
  window.addEventListener('pagehide', () => { stopped = true; clearTimeout(timer); request?.abort(); }, { once: true });
  poll();
})();
