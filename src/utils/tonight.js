import SunCalc from 'suncalc';
import { haversineKm } from './geo.js';

// Structured access / car-fit intel (Phase 3). All fields optional; spots
// saved before the migration simply have them empty.
export const PARKING_TYPES = [
  ['lot', 'Parking lot'], ['street', 'Street parking'], ['garage', 'Garage'],
  ['shoulder', 'Shoulder / pull-off'], ['none', 'No parking'], ['permit', 'Permit only'],
];
export const SURFACE_TYPES = [
  ['paved', 'Paved'], ['gravel', 'Gravel'], ['dirt', 'Dirt'], ['sand', 'Sand'], ['grass', 'Grass'],
];
export const ROLLER_OPTIONS = [
  ['great', 'Great for rollers'], ['ok', 'Rollers OK'], ['parked-only', 'Parked only'],
];
export const BACKDROP_TYPES = [
  ['water', 'Water'], ['industrial', 'Industrial'], ['forest', 'Forest / trees'],
  ['urban', 'Urban'], ['garage', 'Garage'], ['open-sky', 'Open sky'], ['historic', 'Historic'],
];
export const TURNAROUND_OPTIONS = [
  ['easy', 'Easy turnaround'], ['tight', 'Tight turnaround'], ['none', 'No turnaround'],
];
export const NIGHT_LIGHTING_OPTIONS = [
  ['bright', 'Bright at night'], ['some', 'Some night lighting'], ['dark', 'Dark at night'],
];

const labelOf = (options, value) => options.find(([id]) => id === value)?.[1] || '';

function fmtTimeInput(value) {
  // 'HH:MM' or 'HH:MM:SS' (Postgres time) -> 'h:MM AM'
  const m = /^(\d{1,2}):(\d{2})/.exec(String(value || ''));
  if (!m) return '';
  const h = Number(m[1]);
  const suffix = h >= 12 ? 'PM' : 'AM';
  return `${h % 12 || 12}:${m[2]} ${suffix}`;
}

export function gateStatus(spot, now = new Date()) {
  const opens = spot?.gateOpens || '';
  const closes = spot?.gateCloses || '';
  if (!opens && !closes) return null;
  const mins = (v) => { const m = /^(\d{1,2}):(\d{2})/.exec(String(v)); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
  const o = mins(opens); const c = mins(closes);
  const cur = now.getHours() * 60 + now.getMinutes();
  let open = true;
  if (o != null && c != null) open = o <= c ? (cur >= o && cur < c) : (cur >= o || cur < c);
  else if (c != null) open = cur < c;
  else if (o != null) open = cur >= o;
  const hours = [opens && `opens ${fmtTimeInput(opens)}`, closes && `closes ${fmtTimeInput(closes)}`].filter(Boolean).join(' · ');
  return { open, label: open ? `Open now · ${hours}` : `Closed now · ${hours}` };
}

export function accessSummary(spot, now = new Date()) {
  if (!spot) return '';
  const parts = [];
  const gate = gateStatus(spot, now);
  if (gate) parts.push(gate.label);
  const parking = labelOf(PARKING_TYPES, spot.parkingType);
  if (parking) parts.push(parking);
  else if (spot.parking) parts.push(`Parking: ${spot.parking}`);
  const surface = labelOf(SURFACE_TYPES, spot.surface);
  if (surface) parts.push(surface);
  if (!parts.length && spot.howToAccess) parts.push(spot.howToAccess);
  return parts.join(' · ');
}

export function carFitSummary(spot) {
  if (!spot) return '';
  return [
    labelOf(ROLLER_OPTIONS, spot.rollerSuitability),
    labelOf(BACKDROP_TYPES, spot.backdropType) && `${labelOf(BACKDROP_TYPES, spot.backdropType)} backdrop`,
    labelOf(TURNAROUND_OPTIONS, spot.turnaround),
    labelOf(NIGHT_LIGHTING_OPTIONS, spot.nightLighting),
  ].filter(Boolean).join(' · ');
}

// 0..1 — how much decision intel a spot carries.
export function intelCompleteness(spot) {
  if (!spot) return 0;
  const fields = [
    spot.parking || spot.parkingType, spot.howToAccess, spot.gateOpens || spot.gateCloses,
    spot.surface, spot.accessVerifiedAt, spot.rollerSuitability, spot.backdropType,
    spot.turnaround, spot.nightLighting, spot.bestTime && spot.bestTime !== 'Not specified',
  ];
  return fields.filter(Boolean).length / fields.length;
}

export function verifiedLabel(spot) {
  if (!spot?.accessVerifiedAt) return '';
  const d = new Date(`${String(spot.accessVerifiedAt).slice(0, 10)}T12:00:00`);
  if (Number.isNaN(d.getTime())) return '';
  return `Access verified ${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`;
}

// Tonight's (or tomorrow's, once sunset passes) golden window for a point.
export function goldenWindow(lat, lng, now = new Date()) {
  if (lat == null || lng == null) return null;
  let times = SunCalc.getTimes(now, lat, lng);
  let dayOffset = 0;
  if (now > times.sunset) {
    const tomorrow = new Date(now); tomorrow.setDate(tomorrow.getDate() + 1);
    times = SunCalc.getTimes(tomorrow, lat, lng);
    dayOffset = 1;
  }
  const start = times.goldenHour; const end = times.sunset;
  const state = now < start ? 'before' : now <= end ? 'golden' : 'after';
  const target = state === 'before' ? start : end;
  const ms = Math.max(0, target - now);
  const h = Math.floor(ms / 3600000); const m = Math.round((ms % 3600000) / 60000);
  const countdown = state === 'golden'
    ? `Golden now · ends in ${h ? `${h}h ` : ''}${m}m`
    : `Golden ${dayOffset ? 'tomorrow ' : ''}in ${h ? `${h}h ` : ''}${m}m`;
  const fmt = (d) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return { start, end, state, dayOffset, countdown, label: `${fmt(start)}–${fmt(end)}` };
}

// Open-Meteo hourly cloud cover (%) at the golden-hour midpoint. Free, no key.
export async function fetchGoldenCloudCover(lat, lng, window) {
  if (lat == null || lng == null || !window) return null;
  const mid = new Date((window.start.getTime() + window.end.getTime()) / 2);
  const date = `${mid.getFullYear()}-${String(mid.getMonth() + 1).padStart(2, '0')}-${String(mid.getDate()).padStart(2, '0')}`;
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&hourly=cloud_cover&start_date=${date}&end_date=${date}&timezone=auto`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`weather ${res.status}`);
  const data = await res.json();
  const times = data?.hourly?.time || [];
  const cover = data?.hourly?.cloud_cover || [];
  if (!times.length) return null;
  let best = 0; let bestDiff = Infinity;
  times.forEach((t, i) => {
    const diff = Math.abs(new Date(t).getTime() - mid.getTime());
    if (diff < bestDiff) { bestDiff = diff; best = i; }
  });
  const value = cover[best];
  return Number.isFinite(value) ? Math.round(value) : null;
}

export function cloudVerdict(cover) {
  if (cover == null) return '';
  if (cover <= 25) return 'Clear — clean sunset likely';
  if (cover <= 55) return 'Partly cloudy — color potential';
  if (cover <= 80) return 'Mostly cloudy — moody, soft light';
  return 'Overcast — golden hour likely muted';
}

// Rank spots for tonight: close + well-documented + golden-friendly wins.
// Closed gates sink. Returns [{ spot, km, score }] best first.
export function rankTonightSpots(spots, userPosition, ratings = {}, limit = 5, now = new Date()) {
  if (!Array.isArray(spots)) return [];
  return spots
    .filter((s) => s.latitude != null && s.longitude != null)
    .map((spot) => {
      const km = userPosition
        ? haversineKm(userPosition.lat, userPosition.lng, spot.latitude, spot.longitude)
        : null;
      let score = intelCompleteness(spot) * 40;
      if (km != null) score += Math.max(0, 40 - km * 0.8); // ~50km → 0
      if (/(golden|sunset|evening)/i.test(spot.bestTime || '')) score += 10;
      const avg = ratings[spot.id]?.average;
      if (avg) score += avg * 2;
      const gate = gateStatus(spot, now);
      if (gate && !gate.open) score -= 50;
      return { spot, km, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
