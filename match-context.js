/* global currentMatchInfo, renderMatchPanel, cleanScore, cardTotal, updateChannelLabel, escapeHtml, publicMatchId */
(() => {
  'use strict';
  const origin = 'https://aws-stream.koratv.click';
  const publicFeed = 'https://raw.githubusercontent.com/Demphil/koratv-web/public-match-feed/site-metadata/matches.json';
  const publicDetails = 'https://raw.githubusercontent.com/Demphil/foottv-player/player-match-data/match-details.json';
  const matchId = new URL(location.href).searchParams.get('match') || '';
  const panel = document.getElementById('match-panel');
  if (!panel || !/^\d{20}$/.test(matchId)) return;
  const imageHosts = new Set(['cdn.sportfeeds.io', 'media.api-sports.io', 'media-1.api-sports.io', 'media-2.api-sports.io', 'media-3.api-sports.io']);
  let timer, request, stopped = false, lastMatch;
  const text = (id, value) => { const node = document.getElementById(id); if (node) node.textContent = value ?? ''; };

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
    const confirmedAt = Date.parse(match.finishConfirmedAt || '');
    if (match.playbackState === 'ended' && match.finishConfirmedBy === 'kooora'
      && Number.isFinite(confirmedAt) && confirmedAt <= Date.now() + 300000) {
      window.KoraMatchFinal = { matchId, source: 'kooora', confirmedAt };
      window.dispatchEvent(new CustomEvent('kora:match-ended', { detail: window.KoraMatchFinal }));
    }
    panel.hidden = false;
    if (window.KoraPageMode?.detailsOnly) document.title = `${match.homeTeam} - ${match.awayTeam} | معلومات المباراة`;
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
    if (window.KoraPageMode?.detailsOnly) { const channel = document.getElementById('match-channel-name'); if (channel) channel.hidden = !match.channelName; }
    const goals = document.getElementById('match-goals');
    if (goals) goals.innerHTML = (match.goals || []).filter(goal => goal?.player).slice(0, 8)
      .map(goal => `<span>${escapeHtml(goal.minute ? `${goal.minute}' ` : '')}${escapeHtml(goal.player)}</span>`).join('');
  }

  function scheduleFallback(body) {
    const age = Date.now() - Date.parse(body.generatedAt || '');
    if (body.version !== 1 || !Array.isArray(body.matches) || body.matches.length > 5000
      || !Number.isFinite(age) || age < -300000 || age > 48 * 60 * 60000) return;
    const matches = body.matches.filter(row => row?.source === 'kooora' && publicMatchId(row.match_id) === matchId);
    if (matches.length !== 1) return;
    const row = matches[0], p = row.payload || {};
    const ended = p.isFinished === true || ['RESULT', 'FT', 'AET', 'PEN'].includes(p.status);
    const live = p.isLive === true || ['LIVE', '1H', 'HT', '2H', 'ET'].includes(p.status);
    return { matchId: row.match_id, publicMatchId: matchId, homeTeam: row.home_team, awayTeam: row.away_team,
      homeLogo: p.homeLogo, awayLogo: p.awayLogo, league: row.league, scheduledAt: row.kickoff_time,
      score: p.score, playbackState: ended ? 'ended' : live ? 'live' : 'upcoming', liveMinute: p.liveMinute,
      liveExtraMinute: p.liveExtraMinute, scheduleUpdatedAt: body.generatedAt, snapshotStale: age > 30 * 60000,
      finishConfirmedBy: ended ? 'kooora' : '', finishConfirmedAt: ended ? p.finishConfirmedAt || '' : '',
      dataSource: 'kooora', statistics: [], lineups: [], events: [], goals: [], detailStates: {}, detailsState: 'pending' };
  }

  async function readSnapshot(url, signal) {
    const response = await fetch(url, { credentials: 'omit', signal, headers: { Accept: 'application/json' } });
    if (!response.ok || Number(response.headers.get('content-length')) > 2 * 1024 * 1024) throw new Error('Metadata unavailable');
    return response.json();
  }

  async function poll() {
    clearTimeout(timer);
    if (stopped || document.hidden || request) return;
    const controller = new AbortController(); request = controller;
    const deadline = setTimeout(() => controller.abort(), 8000);
    let delay = lastMatch?.playbackState === 'ended' ? 15 * 60000 : 120000;
    try {
      let match;
      if (location.protocol === 'https:') {
        try {
          const body = await readSnapshot(`${origin}/api/match-info?match=${encodeURIComponent(matchId)}`, AbortSignal.any([controller.signal, AbortSignal.timeout(3500)]));
          if (body.match?.publicMatchId === matchId) match = body.match;
          if (body.refreshPending) delay = 30000;
        } catch {}
      }
      if (!match && !controller.signal.aborted) {
        try {
          const body = await readSnapshot(publicDetails, controller.signal);
          const age = Date.now() - Date.parse(body.generatedAt || '');
          if (body.version === 1 && Number.isFinite(age) && age >= -300000 && age <= 48 * 60 * 60000) match = body.matches?.[matchId];
        } catch {}
      }
      // Public schedule fallback also works while GitHub is issuing the HTTPS certificate.
      if (!match && !controller.signal.aborted) match = scheduleFallback(await readSnapshot(publicFeed, controller.signal));
      if (stopped || controller.signal.aborted) return;
      apply(match);
      if (delay !== 30000) delay = lastMatch?.playbackState === 'ended' ? 15 * 60000 : 120000;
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
  panel.addEventListener('error', event => {
    const image = event.target;
    if (!(image instanceof HTMLImageElement) || !image.parentElement?.matches('.player-portrait, .bench-portrait')) return;
    const card = image.closest('.lineup-player, .bench-player');
    const name = card?.getAttribute('title') || card?.querySelector('strong')?.textContent || '';
    const fallback = document.createElement('span');
    fallback.className = image.parentElement.matches('.bench-portrait') ? 'bench-initials' : 'lineup-player-placeholder';
    fallback.textContent = name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase();
    image.replaceWith(fallback);
  }, true);
  poll();
})();
