import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CloudSun, MapPin, Navigation } from 'lucide-react';
import { goldenWindow, fetchGoldenCloudCover, cloudVerdict, rankTonightSpots, accessSummary } from '../utils/tonight';
import { kmToMi } from '../utils/geo';
import { getSpotThumbnailImage } from '../utils/spotImages';

// Jacksonville fallback so the planner still answers before location is shared.
const FALLBACK = { lat: 30.3322, lng: -81.6557 };

export default function TonightPlanner({ allSpots = [], userPosition = null, ratings = {}, units = 'mi', requestPosition, showToast }) {
  const [now, setNow] = useState(() => new Date());
  const [cover, setCover] = useState(null);
  const [coverError, setCoverError] = useState(false);
  const [locating, setLocating] = useState(false);
  const origin = userPosition || FALLBACK;

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(id);
  }, []);

  const win = useMemo(() => goldenWindow(origin.lat, origin.lng, now), [origin.lat, origin.lng, now]);

  useEffect(() => {
    if (!win) return undefined;
    let cancelled = false;
    setCoverError(false);
    fetchGoldenCloudCover(origin.lat, origin.lng, win)
      .then((v) => { if (!cancelled) setCover(v); })
      .catch(() => { if (!cancelled) setCoverError(true); });
    return () => { cancelled = true; };
    // Refetch when the golden window rolls to a new day, not every minute.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [origin.lat, origin.lng, win?.dayOffset, win?.start?.getDate()]);

  const ranked = useMemo(
    () => rankTonightSpots(allSpots, userPosition, ratings, 5),
    [allSpots, userPosition, ratings]
  );

  const enableLocation = async () => {
    if (!requestPosition) return;
    setLocating(true);
    try {
      const pos = await requestPosition();
      if (!pos) showToast?.('Location unavailable. Allow location access for nearby ranking.');
    } finally { setLocating(false); }
  };

  if (!win) return null;
  return (
    <section className="surface-card rounded-[1.5rem] p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="eyebrow">Tonight planner</p>
          <h2 className="mt-1 text-xl font-extrabold tracking-tight text-primary">
            Golden {win.dayOffset ? 'tomorrow' : 'tonight'} <span className="light-time">{win.label}</span>
          </h2>
          <p className="mt-1 text-sm font-bold text-accent-400">{win.countdown}</p>
          <p className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-muted">
            <CloudSun className="h-4 w-4" />
            {coverError
              ? 'Cloud cover unavailable right now'
              : cover == null
                ? 'Checking cloud cover at golden hour…'
                : `${cover}% cloud at golden hour · ${cloudVerdict(cover)}`}
          </p>
          {!userPosition && (
            <p className="mt-1 text-[11px] text-muted">Showing Jacksonville light. Share location to rank spots near you.</p>
          )}
        </div>
        {!userPosition && requestPosition && (
          <button type="button" onClick={enableLocation} disabled={locating} className="flex shrink-0 items-center gap-1.5 rounded-xl border border-white/10 px-3 py-2.5 text-xs font-extrabold text-secondary disabled:opacity-60">
            <Navigation className="h-3.5 w-3.5" />{locating ? 'Locating…' : 'Near me'}
          </button>
        )}
      </div>

      {ranked.length > 0 && (
        <div className="mt-4 space-y-2">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-muted">
            {userPosition ? 'Best bets near you' : 'Best-documented spots'}
          </p>
          {ranked.map(({ spot, km }, i) => {
            const dist = km == null ? '' : units === 'km' ? `${km.toFixed(1)} km` : `${kmToMi(km).toFixed(1)} mi`;
            const access = accessSummary(spot);
            return (
              <Link key={spot.id} to={`/spot/${spot.id}`} className="flex items-center gap-3 rounded-2xl border border-white/[0.06] bg-black/10 p-2.5 transition hover:border-accent-500/30">
                <span className="w-5 shrink-0 text-center text-sm font-extrabold text-accent-400">{i + 1}</span>
                <img src={getSpotThumbnailImage(spot)} alt="" loading="lazy" decoding="async" className="h-12 w-14 shrink-0 rounded-xl object-cover" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-extrabold text-primary">{spot.name}</span>
                  <span className="mt-0.5 flex items-center gap-1 truncate text-[11px] font-semibold text-muted">
                    <MapPin className="h-3 w-3 shrink-0" />
                    {[dist, access || spot.address || 'Access not noted yet'].filter(Boolean).join(' · ')}
                  </span>
                </span>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}
