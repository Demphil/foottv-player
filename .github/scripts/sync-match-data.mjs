import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const file = resolve(process.argv[2] || 'match-details.json');
const response = await fetch('https://aws-stream.koratv.click/site-metadata/match-details.json', { redirect: 'error', signal: AbortSignal.timeout(15000) });
if (!response.ok) throw new Error('Public match data is unavailable');
const parts = []; let size = 0;
for await (const part of response.body) { size += part.byteLength; if (size > 2 * 1024 * 1024) throw new Error('Snapshot too large'); parts.push(part); }
const source = JSON.parse(Buffer.concat(parts).toString('utf8'));
if (source.version !== 1 || !source.matches || Array.isArray(source.matches) || Object.keys(source.matches).length > 5000
  || !Number.isFinite(Date.parse(source.generatedAt)) || Date.now() - Date.parse(source.generatedAt) > 15 * 60000) throw new Error('Invalid public snapshot');
const fields = ['matchId','publicMatchId','homeTeam','awayTeam','league','scheduledAt','homeLogo','awayLogo','score','playbackState',
  'liveMinute','liveExtraMinute','channelName','dataSource','detailsState','scheduleUpdatedAt','snapshotStale','statistics','events',
  'goals','lineups','players','detailStates','eventDetailsLoaded','sourceFixtureId','homeTeamId','awayTeamId','homeTeamEnglish',
  'awayTeamEnglish','referee','venue','venueCity','yellowCards','redCards','detailsUpdatedAt','detailsStale','sourceMode',
  'finishConfirmedBy','finishConfirmedAt'];
const matches = Object.fromEntries(Object.entries(source.matches).map(([id, row]) => {
  if (!/^\d{20}$/.test(id) || row.publicMatchId !== id || typeof row.homeTeam !== 'string' || typeof row.awayTeam !== 'string') throw new Error('Invalid fixture identity');
  return [id, Object.fromEntries(fields.filter(field => Object.hasOwn(row, field)).map(field => [field, row[field]]))];
}));
const body = { version: 1, generatedAt: source.generatedAt, matches };
let previous; try { previous = JSON.parse(await readFile(file, 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
const comparable = value => JSON.stringify(value, (key, item) => ['generatedAt','scheduleUpdatedAt','detailsUpdatedAt'].includes(key) ? undefined : item);
if (previous && comparable(previous) === comparable(body) && Date.now() - Date.parse(previous.generatedAt) < 6 * 3600000) {
  console.log('Public match data is unchanged; no commit needed.');
} else {
  await writeFile(file, JSON.stringify(body) + '\n');
  console.log(`Published ${Object.keys(matches).length} sanitized match contexts; no credentials included.`);
}
