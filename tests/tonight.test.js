import test from 'node:test';
import assert from 'node:assert/strict';
import { gateStatus, accessSummary, carFitSummary, intelCompleteness, goldenWindow, rankTonightSpots, cloudVerdict } from '../src/utils/tonight.js';

test('gateStatus open/closed', () => {
  const spot = { gateOpens: '08:00', gateCloses: '18:00' };
  assert.equal(gateStatus(spot, new Date('2026-12-12T12:00:00')).open, true);
  assert.equal(gateStatus(spot, new Date('2026-12-12T19:00:00')).open, false);
  assert.match(gateStatus(spot, new Date('2026-12-12T12:00:00')).label, /closes 6:00 PM/);
  assert.equal(gateStatus({}, new Date()), null);
});

test('summaries use structured fields, fall back to legacy text', () => {
  assert.match(accessSummary({ parkingType: 'lot', surface: 'gravel' }), /Parking lot · Gravel/);
  assert.match(accessSummary({ parking: 'Street, free' }), /Parking: Street, free/);
  assert.equal(accessSummary({}), '');
  assert.match(carFitSummary({ rollerSuitability: 'great', backdropType: 'water', nightLighting: 'dark' }), /Great for rollers · Water backdrop · Dark at night/);
});

test('intelCompleteness 0..1', () => {
  assert.equal(intelCompleteness({}), 0);
  assert.ok(intelCompleteness({ parking: 'lot', surface: 'paved', bestTime: 'Sunset' }) > 0.2);
});

test('goldenWindow rolls to tomorrow after sunset', () => {
  const late = new Date('2026-12-12T23:00:00');
  const w = goldenWindow(30.33, -81.65, late);
  assert.equal(w.dayOffset, 1);
  assert.match(w.countdown, /tomorrow/);
  const noon = goldenWindow(30.33, -81.65, new Date('2026-12-12T12:00:00'));
  assert.equal(noon.dayOffset, 0);
  assert.equal(noon.state, 'before');
});

test('rankTonightSpots prefers close + documented, sinks closed gates', () => {
  const pos = { lat: 30.33, lng: -81.65 };
  const near = { id: 'near', latitude: 30.34, longitude: -81.65, parking: 'lot', surface: 'paved', bestTime: 'Sunset' };
  const far = { id: 'far', latitude: 31.5, longitude: -81.65 };
  const closed = { id: 'closed', latitude: 30.34, longitude: -81.65, gateOpens: '08:00', gateCloses: '09:00', parking: 'lot' };
  const ranked = rankTonightSpots([far, closed, near], pos, {}, 3, new Date('2026-12-12T17:00:00'));
  assert.equal(ranked[0].spot.id, 'near');
  assert.equal(ranked[ranked.length - 1].spot.id, 'closed');
});

test('cloudVerdict bands', () => {
  assert.match(cloudVerdict(10), /Clear/);
  assert.match(cloudVerdict(95), /Overcast/);
  assert.equal(cloudVerdict(null), '');
});
