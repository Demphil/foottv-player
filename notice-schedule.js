export function noticeProgress(t,n=[]){const e={cursor:0,shown:0,counts:{},nextAt:0,...t};if(!t?.counts&&Number.isInteger(e.shown)){for(let t=0;t<Math.min(1e4,Math.max(0,e.shown))&&n.length;t++){const o=n[t%n.length].id||String(t%n.length);e.counts[o]=(e.counts[o]||0)+1}}return e}export function selectNextNotice(t,n){const e=t?.items||[];for(let o=0;o<e.length;o++){const r=(n.cursor+o)%e.length,s=e[r],c=s.id||String(r);if(s.enabled===false||(n.counts[c]||0)>=(s.repeats??t.repeats??1))continue;return{item:s,id:c,cursor:(r+1)%e.length}}return null}
export function selectPersistentNotices(notices, { external = false, embedded = false, matchId = '' } = {}) {
  if (!notices?.enabled || !external || !Array.isArray(notices.items)
    || (notices.matchIds?.length && !notices.matchIds.includes(matchId))
    || (notices.surface === 'watch' && embedded) || (notices.surface === 'embed' && !embedded)) return [];
  return notices.items.filter(item => item.enabled !== false && item.kind === 'banner'
    && item.design?.placement === 'source-bottom' && item.image);
}
