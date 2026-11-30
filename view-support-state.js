export const SUPPORT_HINT_KEY = 'watch-support-required-v1';
export function initialSupportState() {
  return { blocked: false, blockedChecks: 0, clearChecks: 0, verdict: 'unknown', reason: null };
}
export function probeErrorStatus({ httpStatus, errorName } = {}) {
  if (Number.isInteger(httpStatus)) return 'unknown';
  return errorName === 'TypeError' ? 'blocked' : 'unknown';
}
export function providerHealthAttested(value, source, now = Date.now()) {
  return value?.version === 1 && value.source === source && value.healthy === true
    && Number.isFinite(value.checkedAt) && now >= value.checkedAt && now - value.checkedAt <= 180000;
}
export function providerSupportStatus(records, configuredZones = []) {
  const zones = new Set(configuredZones);
  const current = records.filter(record => zones.has(record.zone));
  if (!current.length) return 'not-started';
  if (current.some(record => record.policyBlocked)) return 'unknown';
  if (current.some(record => record.state === 'failed')) return 'failed';
  return current.every(record => record.state === 'ready') ? 'ready' : 'pending';
}
export function supportProviderSource(config, domains = {}) {
  const valid = value => {
    try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password ? url.href : ''; }
    catch { return ''; }
  };
  const configured = valid(config?.multitagSrc);
  if (configured) return configured;
  // A new player domain can test the shared SDK without reusing another domain's ad zones.
  const sources = [...new Set(Object.values(domains).map(row => valid(row?.multitagSrc)).filter(Boolean))];
  return sources.length === 1 ? sources[0] : '';
}
export function evaluateSupport(state, sample) {
  const localEvidence = sample.cosmeticHidden || sample.probe === 'blocked';
  const providerEvidence = sample.providerHealthy === true && sample.providerProbe === 'blocked';
  if (!sample.controlHealthy || (!localEvidence && !providerEvidence && sample.probe !== 'clear')) {
    return { ...state, blockedChecks: 0, clearChecks: 0, verdict: 'unknown' };
  }
  const evidence = localEvidence || providerEvidence;
  const blockedChecks = evidence ? state.blockedChecks + 1 : 0;
  const clearChecks = evidence ? 0 : state.clearChecks + 1;
  return { blocked: blockedChecks >= 2 ? true : clearChecks >= 2 ? false : state.blocked,
    blockedChecks, clearChecks, verdict: evidence ? 'blocked' : 'clear',
    reason: evidence ? localEvidence ? 'local' : 'provider' : clearChecks >= 2 ? null : state.reason };
}
