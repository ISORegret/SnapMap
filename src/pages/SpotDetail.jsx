import React, { useMemo, useState, useEffect, useRef } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { navigateBackOr } from '../utils/navigation';
import { ArrowLeft, Heart, MapPin, ExternalLink, Car, Sun, Cloud, Copy, Share2, Users, User, Navigation, Trash2, Image, Flag, Pencil, Star, MessageCircle, Reply, Camera, X, ZoomIn, ZoomOut, ChevronLeft, ChevronRight } from 'lucide-react';
import SunCalc from 'suncalc';
import { createSpotSharePng } from '../utils/shareSpotCard';
import { getSpotImages, resizeImageWithThumbnail } from '../utils/spotImages';
import { haversineKm, kmToMi } from '../utils/geo';
import { insertSpotReport, fetchSpotNotes, insertSpotNote, deleteSpotNote } from '../api/spots';
import { getCheckInCount, hasCheckedIn, addCheckIn } from '../api/checkIns';
import { getSpotRating, getUserRating, setSpotRating } from '../api/ratings';
import { getDeviceId } from '../data/spotStore';
import { hasSupabase, supabase } from '../api/supabase';
import { getBlockedUserIds, reportComment } from '../api/safety';
import DirectionsLauncher from '../components/DirectionsLauncher';
import { appleDirectionsUrl, googleDirectionsUrl } from '../utils/mapNavigation';
import { recordDiagnostic } from '../api/diagnostics';
import { accessSummary, carFitSummary, verifiedLabel } from '../utils/tonight';

// Sun azimuth compass: N up, sunrise marker east side, sunset west side.
function SunCompass({ sunriseAzimuth, sunsetAzimuth }) {
  const point = (deg, r) => {
    const rad = ((deg - 90) * Math.PI) / 180;
    return [60 + r * Math.cos(rad), 60 + r * Math.sin(rad)];
  };
  const [rx, ry] = point(sunriseAzimuth, 44);
  const [sx, sy] = point(sunsetAzimuth, 44);
  return (
    <svg viewBox="0 0 120 120" className="h-28 w-28 shrink-0" role="img" aria-label={`Sun rises at ${sunriseAzimuth} degrees, sets at ${sunsetAzimuth} degrees`}>
      <circle cx="60" cy="60" r="52" fill="none" stroke="rgba(255,255,255,0.12)" />
      <circle cx="60" cy="60" r="44" fill="none" stroke="rgba(255,255,255,0.06)" />
      {['N', 'E', 'S', 'W'].map((label, i) => {
        const [x, y] = point(i * 90, 52);
        return <text key={label} x={x} y={y + 3} textAnchor="middle" fontSize="9" fontWeight="800" fill={label === 'N' ? '#f6b73c' : 'rgba(255,255,255,0.45)'}>{label}</text>;
      })}
      <line x1="60" y1="60" x2={rx} y2={ry} stroke="#7dd3fc" strokeWidth="2" />
      <line x1="60" y1="60" x2={sx} y2={sy} stroke="#f6b73c" strokeWidth="2" />
      <circle cx={rx} cy={ry} r="4" fill="#7dd3fc" />
      <circle cx={sx} cy={sy} r="4" fill="#f6b73c" />
      <circle cx="60" cy="60" r="3" fill="rgba(255,255,255,0.7)" />
    </svg>
  );
}

// Local calendar date (YYYY-MM-DD). toISOString() is UTC, which in EST
// evenings already reads as tomorrow — the wrong day's golden hour.
function localDateString(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function parseLocalDate(value) {
  const [year, month, day] = String(value || '').split('-').map(Number);
  if (!year || !month || !day) return new Date();
  // Local noon: safely inside the chosen day in every timezone.
  return new Date(year, month - 1, day, 12, 0, 0, 0);
}

function formatTime(d) {
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
}

function SpotImageGallery({ images, spotName }) {
  const [index, setIndex] = React.useState(0);
  const [fullscreen, setFullscreen] = React.useState(false);
  const [scale, setScale] = React.useState(1);
  const [offset, setOffset] = React.useState({ x: 0, y: 0 });
  const touchStartX = React.useRef(0);
  const pinchRef = React.useRef(null);
  const panRef = React.useRef(null);
  const SWIPE_THRESHOLD = 50;
  React.useEffect(() => { setIndex((current) => Math.min(current, Math.max(0, (images?.length || 0) - 1))); }, [images?.length]);
  React.useEffect(() => { setScale(1); setOffset({ x: 0, y: 0 }); }, [index, fullscreen]);
  React.useEffect(() => {
    if (!fullscreen) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setFullscreen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [fullscreen]);
  if (!images?.length) return null;
  const current = images[index] || images[0];
  const goPrev = () => setIndex((i) => (i <= 0 ? images.length - 1 : i - 1));
  const goNext = () => setIndex((i) => (i >= images.length - 1 ? 0 : i + 1));
  const onTouchStart = (e) => { touchStartX.current = e.touches[0].clientX; };
  const onTouchEnd = (e) => {
    const dx = e.changedTouches[0].clientX - touchStartX.current;
    if (dx > SWIPE_THRESHOLD) goPrev();
    else if (dx < -SWIPE_THRESHOLD) goNext();
  };
  const clampScale = (value) => Math.min(4, Math.max(1, value));
  const onFullTouchStart = (e) => {
    if (e.touches.length === 2) {
      const [a, b] = e.touches;
      pinchRef.current = { dist: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), scale };
      panRef.current = null;
    } else if (scale > 1) {
      panRef.current = { x: e.touches[0].clientX - offset.x, y: e.touches[0].clientY - offset.y };
    } else {
      touchStartX.current = e.touches[0].clientX;
    }
  };
  const onFullTouchMove = (e) => {
    if (e.touches.length === 2 && pinchRef.current) {
      const [a, b] = e.touches;
      const dist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      setScale(clampScale(pinchRef.current.scale * (dist / pinchRef.current.dist)));
    } else if (panRef.current && e.touches.length === 1) {
      setOffset({ x: e.touches[0].clientX - panRef.current.x, y: e.touches[0].clientY - panRef.current.y });
    }
  };
  const onFullTouchEnd = (e) => {
    if (pinchRef.current) { pinchRef.current = null; if (scale <= 1) setOffset({ x: 0, y: 0 }); return; }
    if (panRef.current) { panRef.current = null; return; }
    if (scale === 1 && images.length > 1) onTouchEnd(e);
  };
  return (
    <div>
      <div
        className="relative aspect-[4/3] w-full overflow-hidden bg-slate-800 touch-pan-y"
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        <button type="button" onClick={() => setFullscreen(true)} className="block h-full w-full" aria-label={`View ${spotName} photo fullscreen`}>
          <img src={current.uri} alt={spotName} decoding="async" className="h-full w-full object-cover select-none" draggable={false} />
        </button>
        <span className="pointer-events-none absolute right-2 top-2 rounded-full bg-black/60 p-1.5 text-white"><ZoomIn className="h-4 w-4" /></span>
        {images.length > 1 && (
          <>
            <div className="absolute bottom-2 left-0 right-0 flex justify-center gap-1.5">
              {images.map((_, i) => (
                <button key={i} type="button" onClick={() => setIndex(i)} className={`h-1.5 rounded-full transition ${i === index ? 'w-4 bg-white' : 'w-1.5 bg-white/50 hover:bg-white/70'}`} aria-label={`Photo ${i + 1}`} />
              ))}
            </div>
            <div className="absolute bottom-7 left-2 right-2 text-center text-[10px] text-white/80 drop-shadow">
              <p>Photo by {current.photoBy}</p>
              <p className="mt-0.5">Uploaded by {current.uploadedBy} · {index + 1}/{images.length}</p>
            </div>
          </>
        )}
        {images.length === 1 && (current.photoBy || current.uploadedBy) && (
          <div className="absolute bottom-2 left-2 text-[10px] text-white/80 drop-shadow">
            {current.photoBy && <p>Photo by {current.photoBy}</p>}
            {current.uploadedBy && <p className="mt-0.5">Uploaded by {current.uploadedBy}</p>}
          </div>
        )}
      </div>
      {images.length > 1 && (
        <div className="px-4 py-3 border-b border-white/[0.06]">
          <p className="text-xs font-medium text-slate-500 mb-2">Photos at this spot ({images.length})</p>
          <div className="flex gap-2 overflow-x-auto scrollbar-none pb-1">
            {images.map((img, i) => (
              <button key={i} type="button" onClick={() => setIndex(i)} className={`shrink-0 w-16 h-16 rounded-lg overflow-hidden border-2 transition ${i === index ? 'border-accent-500' : 'border-transparent opacity-70 hover:opacity-100'}`}>
                <img src={img.thumbnail || img.uri} alt={`${spotName} photo ${i + 1}`} loading="lazy" decoding="async" className="h-full w-full object-cover" />
              </button>
            ))}
          </div>
        </div>
      )}
      {fullscreen && (
        <div className="fixed inset-0 z-[1200] flex flex-col bg-black" role="dialog" aria-modal="true" aria-label={`${spotName} photo viewer`}>
          <div className="flex items-center justify-between px-4 py-3 text-white">
            <span className="text-xs font-bold">{index + 1} / {images.length} · Photo by {current.photoBy}</span>
            <div className="flex items-center gap-2">
              <button type="button" aria-label="Zoom out" onClick={() => setScale((v) => clampScale(v - 0.5))} className="rounded-full bg-white/10 p-2"><ZoomOut className="h-5 w-5" /></button>
              <button type="button" aria-label="Zoom in" onClick={() => setScale((v) => clampScale(v + 0.5))} className="rounded-full bg-white/10 p-2"><ZoomIn className="h-5 w-5" /></button>
              <button type="button" aria-label="Close photo viewer" onClick={() => setFullscreen(false)} className="rounded-full bg-white/10 p-2"><X className="h-5 w-5" /></button>
            </div>
          </div>
          <div className="relative flex-1 overflow-hidden touch-none" onTouchStart={onFullTouchStart} onTouchMove={onFullTouchMove} onTouchEnd={onFullTouchEnd} onDoubleClick={() => setScale((v) => (v > 1 ? 1 : 2))}>
            <img src={current.uri} alt={spotName} decoding="async" draggable={false} className="h-full w-full select-none object-contain" style={{ transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})` }} />
            {images.length > 1 && scale === 1 && (
              <>
                <button type="button" aria-label="Previous photo" onClick={goPrev} className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full bg-black/60 p-2 text-white"><ChevronLeft className="h-6 w-6" /></button>
                <button type="button" aria-label="Next photo" onClick={goNext} className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-black/60 p-2 text-white"><ChevronRight className="h-6 w-6" /></button>
              </>
            )}
          </div>
          <p className="px-4 py-3 text-center text-[11px] text-white/60">Pinch or double-tap to zoom · swipe for next photo</p>
        </div>
      )}
    </div>
  );
}

// Open-Meteo weather code → short label (WMO codes)
function weatherLabel(code) {
  if (code === 0) return 'Clear';
  if (code <= 3) return 'Partly cloudy';
  if (code <= 49) return 'Fog';
  if (code <= 59) return 'Drizzle';
  if (code <= 69) return 'Rain';
  if (code <= 79) return 'Snow';
  if (code <= 84) return 'Rain showers';
  if (code <= 99) return 'Thunderstorm';
  return '—';
}

function WeatherAtSpot({ latitude, longitude, units = 'mi' }) {
  const [weather, setWeather] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(false);
    const temperatureUnit = units === 'km' ? 'celsius' : 'fahrenheit';
    const windUnit = units === 'km' ? 'kmh' : 'mph';
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current_weather=true&temperature_unit=${temperatureUnit}&wind_speed_unit=${windUnit}`;
    fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(res.status);
        return res.json();
      })
      .then((data) => {
        if (!cancelled && data?.current_weather) {
          setWeather(data.current_weather);
        } else {
          setError(true);
        }
      })
      .catch(() => {
        if (!cancelled) setError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [latitude, longitude, units, retry]);

  if (loading) {
    return (
      <div className="mt-3 flex items-center justify-center gap-2 rounded-2xl border border-white/10 bg-[var(--bg-card-solid)] py-3 text-sm text-slate-500">
        <Cloud className="h-4 w-4 animate-pulse" />
        Loading weather…
      </div>
    );
  }
  if (error || !weather) {
    return (
      <div className="mt-3 flex flex-col items-center gap-2 rounded-2xl border border-white/10 bg-[var(--bg-card-solid)] py-3">
        <p className="text-center text-xs text-slate-500">
          Weather unavailable. Check connection or try again.
        </p>
        <button
          type="button"
          onClick={() => setRetry((r) => r + 1)}
          className="rounded-lg bg-white/10 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-white/15"
        >
          Retry
        </button>
      </div>
    );
  }
  const label = weatherLabel(weather.weather_code);
  const temp = Math.round(weather.temperature);
  const unit = units === 'km' ? '°C' : '°F';
  return (
    <div className="mt-3 flex items-center justify-between rounded-2xl border border-white/10 bg-[var(--bg-card-solid)] px-4 py-3">
      <div className="flex items-center gap-2 text-slate-300">
        <Cloud className="h-5 w-5 text-slate-500" />
        <span className="text-sm font-medium">{label}</span>
      </div>
      <div className="text-right">
        <span className="text-lg font-semibold text-primary">{temp}{unit}</span>
        {weather.wind_speed != null && (
          <p className="text-[10px] text-slate-500">Wind {Math.round(weather.wind_speed)} {units === 'km' ? 'km/h' : 'mph'}</p>
        )}
      </div>
    </div>
  );
}

function photoByLabel(profile) {
  if (!profile) return 'You';
  const name = (profile.display_name || profile.displayName || '').trim();
  if (name) return name;
  return 'SnapMap user';
}

function publicEditorLabel(spot, profile) {
  const raw = String(spot?.lastEditedBy || '').trim();
  if (!raw) return '';
  const profileUsername = String(profile?.username || '').trim();
  const profileDisplayName = String(profile?.display_name || profile?.displayName || '').trim();
  if (profileUsername && raw.toLowerCase() === profileUsername.toLowerCase()) return profileDisplayName || 'SnapMap user';
  const creatorUsername = String(spot?.createdBy || '').trim();
  const creatorDisplayName = String(spot?.createdByDisplayName || '').trim();
  if (creatorUsername && raw.toLowerCase() === creatorUsername.toLowerCase()) return creatorDisplayName || 'SnapMap user';
  // Legacy versions stored lowercase account handles here. Hide those rather than
  // leaking the internal route/login identifier into the public UI.
  if (/^[a-z0-9_]{1,32}$/.test(raw)) return 'SnapMap user';
  return raw;
}

export default function SpotDetail({
  getSpotById,
  isUserSpot,
  isFavorite,
  toggleFavorite,
  updateSpot,
  onDeleteSpot,
  onDismissSpotError,
  collections = [],
  addToCollection,
  removeFromCollection,
  userPosition = null,
  units = 'mi',
  currentUser = null,
  currentUserProfile = null,
}) {
  const { id } = useParams();
  const navigate = useNavigate();
  const spot = getSpotById(id);
  const [sunDate, setSunDate] = useState(() => localDateString());
  const [copyFeedback, setCopyFeedback] = useState(null);
  const [addPhotoLoading, setAddPhotoLoading] = useState(false);
  const [addPhotoError, setAddPhotoError] = useState('');
  const [shareImageLoading, setShareImageLoading] = useState(false);
  const [shareImageError, setShareImageError] = useState(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportType, setReportType] = useState('wrong_location');
  const [reportNote, setReportNote] = useState('');
  const [reportSent, setReportSent] = useState(false);
  const [notes, setNotes] = useState([]);
  const [noteText, setNoteText] = useState('');
  const [noteSubmitting, setNoteSubmitting] = useState(false);
  const [replyTo, setReplyTo] = useState(null);
  const [blockedUserIds, setBlockedUserIds] = useState([]);
  const [reportedCommentIds, setReportedCommentIds] = useState([]);
  const [checkInCount, setCheckInCount] = useState(0);
  const [userHasCheckedIn, setUserHasCheckedIn] = useState(false);
  const [checkInLoading, setCheckInLoading] = useState(false);
  const [rating, setRating] = useState({ average: 0, count: 0 });
  const [userRating, setUserRating] = useState(null);
  const [ratingLoading, setRatingLoading] = useState(false);
  const [ratingOpen, setRatingOpen] = useState(false);
  const [discussionOpen, setDiscussionOpen] = useState(false);
  const addPhotoInputRef = useRef(null);
  const conditionsRef = useRef(null);
  const visibleNotes = useMemo(() => notes.filter((note) => !blockedUserIds.includes(note.userId)), [notes, blockedUserIds]);
  const rootNotes = useMemo(() => visibleNotes.filter((note) => !note.parentId), [visibleNotes]);
  const repliesByParent = useMemo(() => {
    const grouped = {};
    visibleNotes.filter((note) => note.parentId).forEach((note) => {
      if (!grouped[note.parentId]) grouped[note.parentId] = [];
      grouped[note.parentId].push(note);
    });
    return grouped;
  }, [visibleNotes]);

  useEffect(() => {
    if (currentUser?.id) getBlockedUserIds().then(setBlockedUserIds);
    else setBlockedUserIds([]);
  }, [currentUser?.id]);

  useEffect(() => {
    if (spot?.id && currentUser?.id) recordDiagnostic('spot_view', { page: 'spot' });
  }, [spot?.id, currentUser?.id]);

  useEffect(() => {
    if (!spot?.id || !hasSupabase) return;
    let cancelled = false;
    Promise.all([getCheckInCount(spot.id), hasCheckedIn(spot.id, getDeviceId())]).then(([count, has]) => {
      if (!cancelled) {
        setCheckInCount(count);
        setUserHasCheckedIn(has);
      }
    });
    return () => { cancelled = true; };
  }, [spot?.id]);

  useEffect(() => {
    if (!spot?.id || !hasSupabase) return;
    let cancelled = false;
    Promise.all([getSpotRating(spot.id), getUserRating(spot.id, getDeviceId())]).then(([r, ur]) => {
      if (!cancelled) {
        setRating(r);
        setUserRating(ur);
      }
    });
    return () => { cancelled = true; };
  }, [spot?.id]);

  const sunTimes = useMemo(() => {
    if (spot?.latitude == null || spot?.longitude == null) return null;
    const d = parseLocalDate(sunDate);
    const times = SunCalc.getTimes(d, spot.latitude, spot.longitude);
    const { sunrise, sunset, dawn, dusk, goldenHour, goldenHourEnd } = times;
    // Golden hour AM: sunrise → goldenHourEnd (soft morning light)
    // Golden hour PM: goldenHour → sunset (soft evening light)
    // Blue hour AM: dawn → sunrise
    // Blue hour PM: sunset → dusk
    return {
      sunrise: formatTime(sunrise),
      sunset: formatTime(sunset),
      goldenAmStart: formatTime(sunrise),
      goldenAmEnd: formatTime(goldenHourEnd),
      goldenPmStart: formatTime(goldenHour),
      sunsetAzimuth: Math.round(((SunCalc.getPosition(sunset, spot.latitude, spot.longitude).azimuth * 180 / Math.PI) + 180) % 360),
      sunriseAzimuth: Math.round(((SunCalc.getPosition(sunrise, spot.latitude, spot.longitude).azimuth * 180 / Math.PI) + 180) % 360),
      goldenPmEnd: formatTime(sunset),
      blueAmStart: formatTime(dawn),
      blueAmEnd: formatTime(sunrise),
      bluePmStart: formatTime(sunset),
      bluePmEnd: formatTime(dusk),
    };
  }, [spot?.latitude, spot?.longitude, sunDate]);

  const canAddNotes = spot?.id && !String(spot.id).startsWith('user-');
  useEffect(() => {
    if (!canAddNotes) return;
    let cancelled = false;
    const refreshNotes = () => fetchSpotNotes(spot.id).then((nextNotes) => {
      if (!cancelled) setNotes(nextNotes);
    });
    refreshNotes();
    if (!hasSupabase) return () => { cancelled = true; };
    const channel = supabase
      .channel(`spot-discussion-${spot.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'spot_notes', filter: `spot_id=eq.${spot.id}` }, refreshNotes)
      .subscribe();
    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
    };
  }, [spot?.id, canAddNotes]);

  if (!spot) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4 px-4">
        <p className="text-slate-400">Spot not found.</p>
        <Link to="/" className="text-accent">
          Back
        </Link>
      </div>
    );
  }

  const { latitude, longitude } = spot;
  const wazeUrl = `https://waze.com/ul?ll=${latitude},${longitude}&navigate=yes`;
  const otherCollections = collections.filter((c) => c.id !== 'favorites');
  const isInCollection = (collId) => collections.find((c) => c.id === collId)?.spotIds?.includes(spot.id) ?? false;

  const spotUrl = `${window.location.origin}${window.location.pathname || ''}#/spot/${spot.id}`;
  const coordsText = `${latitude}, ${longitude}`;
  const copyCoords = () => {
    navigator.clipboard.writeText(coordsText).then(() => {
      setCopyFeedback('coords');
      setTimeout(() => setCopyFeedback(null), 2000);
    });
  };
  const copyLink = () => {
    navigator.clipboard.writeText(spotUrl).then(() => {
      setCopyFeedback('link');
      setTimeout(() => setCopyFeedback(null), 2000);
    });
  };
  const shareSpot = () => {
    if (navigator.share) {
      navigator.share({ title: spot.name, url: spotUrl, text: spot.description || spot.name }).catch(() => copyLink());
    } else {
      copyLink();
    }
  };

  const shareAsImage = async () => {
    if (shareImageLoading) return;
    setShareImageError(null);
    setShareImageLoading(true);
    try {
      const shareLocationText = (spot.address && spot.address !== 'Not specified')
        ? spot.address
        : (latitude != null && longitude != null ? `${Number(latitude).toFixed(5)}, ${Number(longitude).toFixed(5)}` : '');
      const dataUrl = await createSpotSharePng({ spot, locationText: shareLocationText });
      const base64 = dataUrl.split(',')[1];
      if (!base64) throw new Error('Failed to create share image.');

      const safeName = (spot.name || 'spot')
        .replace(/\s+/g, '-')
        .replace(/[^a-zA-Z0-9-]/g, '')
        .slice(0, 30);
      const fileName = `snapmap-${safeName || 'spot'}.png`;

      const { Capacitor } = await import('@capacitor/core');
      if (Capacitor.isNativePlatform()) {
        const { Filesystem, Directory } = await import('@capacitor/filesystem');
        const { Share } = await import('@capacitor/share');
        await Filesystem.writeFile({
          path: fileName,
          data: base64,
          directory: Directory.Cache,
        });
        const { uri } = await Filesystem.getUri({ path: fileName, directory: Directory.Cache });
        await Share.share({
          url: uri,
          dialogTitle: 'Share spot image',
        });
      } else {
        const response = await fetch(dataUrl);
        const blob = await response.blob();
        const file = new File([blob], fileName, { type: 'image/png' });
        if (navigator.share && navigator.canShare?.({ files: [file] })) {
          await navigator.share({ files: [file] });
        } else {
          const objectUrl = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = objectUrl;
          a.download = file.name;
          a.click();
          setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
        }
      }
    } catch (e) {
      console.warn('Share as image failed', e);
      setShareImageError(e?.message || 'Could not share image');
    } finally {
      setShareImageLoading(false);
    }
  };

  const canReport = spot.id && !String(spot.id).startsWith('user-');

  const addNote = async () => {
    if (!canAddNotes || !noteText.trim() || noteSubmitting) return;
    setNoteSubmitting(true);
    try {
      const { note } = await insertSpotNote(spot.id, noteText.trim(), replyTo?.id || null);
      if (note) {
        setNotes((prev) => [...prev, note]);
        setNoteText('');
        setReplyTo(null);
      }
    } finally {
      setNoteSubmitting(false);
    }
  };

  const removeComment = async (noteId) => {
    if (!window.confirm('Delete this comment?')) return;
    const ok = await deleteSpotNote(noteId);
    if (ok) setNotes((prev) => prev.filter((note) => note.id !== noteId && note.parentId !== noteId));
  };

  const flagComment = async (comment) => {
    if (!currentUser || reportedCommentIds.includes(comment.id)) return;
    if (!window.confirm('Report this comment for review?')) return;
    const ok = await reportComment(comment.id);
    if (ok) setReportedCommentIds((ids) => [...ids, comment.id]);
  };

  const sendReport = async () => {
    if (!canReport) return;
    const { ok } = await insertSpotReport(spot.id, reportType, reportNote);
    if (ok) {
      setReportSent(true);
      setReportOpen(false);
      setReportNote('');
      setReportType('wrong_location');
    }
  };

  const CROWD_LABELS = { quiet: 'Quiet', moderate: 'Moderate', busy: 'Busy' };
  const crowdLevel = spot.crowdLevel && CROWD_LABELS[spot.crowdLevel] ? spot.crowdLevel : null;
  const spotImages = getSpotImages(spot);

  const canAddPhoto = isUserSpot(spot.id);
  const handleAddPhoto = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !canAddPhoto || addPhotoLoading) return;
    setAddPhotoError('');
    if (!file.type.startsWith('image/')) {
      setAddPhotoError('Please choose an image file.');
      return;
    }
    setAddPhotoLoading(true);
    const attributedTo = photoByLabel(currentUserProfile);
    try {
      const { uri: dataUrl, thumbnail } = await resizeImageWithThumbnail(file, 1200);
      const current = getSpotImages(spot);
      const saved = await updateSpot(spot.id, { images: [...current, { uri: dataUrl, thumbnail, photoBy: attributedTo, uploadedBy: attributedTo }] });
      if (!saved) setAddPhotoError('Your photo could not sync. Check your connection and try again.');
    } catch {
      setAddPhotoError('Could not add that photo. Try another image.');
    } finally {
      setAddPhotoLoading(false);
    }
  };

    const locationText = (spot.address && spot.address !== 'Not specified')
      ? spot.address
      : (latitude != null && longitude != null ? `${Number(latitude).toFixed(5)}, ${Number(longitude).toFixed(5)}` : '');
    const mapsUrl =
      latitude != null && longitude != null
        ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(latitude + ',' + longitude)}`
        : null;

    return (
    <div className="page-shell pb-32 animate-fade-in">
      {(spot.syncError || spot.uploadError) && (
        <div className="mx-4 mt-3 flex items-center justify-between gap-2 rounded-lg bg-amber-950/95 px-3 py-2 text-sm text-amber-200 backdrop-blur-sm">
          <span>{spot.syncError ? "Edit didn't sync to cloud." : `Couldn't sync: ${spot.uploadError}`}</span>
          {onDismissSpotError && (
            <button
              type="button"
              onClick={() => onDismissSpotError(spot.id)}
              className="shrink-0 rounded px-2 py-1 text-xs font-semibold text-amber-300 hover:bg-amber-500/30"
            >
              Dismiss
            </button>
          )}
        </div>
      )}
      <header className="page-header sticky top-0 z-20">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => navigateBackOr(navigate, '/')}
          className="icon-button gap-1.5 rounded-2xl px-3 py-2 text-sm font-bold"
        >
          <ArrowLeft className="h-5 w-5" />
          Back
        </button>
        <p className="eyebrow">Spot details</p>
        <span className="h-10 w-[5.45rem]" aria-hidden />
        </div>
      </header>
      <SpotImageGallery images={spotImages} spotName={spot.name} />
      {canAddPhoto && (
        <div className="px-4 pt-2">
          <input
            ref={addPhotoInputRef}
            type="file"
            accept="image/*"
            onChange={handleAddPhoto}
            className="hidden"
            aria-hidden
          />
          <button
            type="button"
            onClick={() => addPhotoInputRef.current?.click()}
            disabled={addPhotoLoading}
            className="w-full rounded-2xl border border-dashed border-accent-500/40 bg-accent-500/5 py-2.5 text-sm font-medium text-accent-400 transition hover:bg-accent-500/10 disabled:opacity-50"
          >
            {addPhotoLoading ? 'Adding…' : 'Add your photo to this spot'}
          </button>
          <button type="button" disabled={addPhotoLoading} onClick={() => navigate('/add', { state: { editSpot: spot } })} className="mt-2 w-full rounded-2xl border border-white/10 px-4 py-2.5 text-sm font-semibold text-secondary disabled:opacity-50">Manage photos & cover</button>
          {addPhotoError && <p role="alert" className="mt-2 text-sm text-rose-400">{addPhotoError}</p>}
        </div>
      )}
      {currentUser && canReport && (
        <div className="px-4 pt-2">
          <Link to={`/explore?compose=1&spot=${spot.id}`} className="primary-button w-full py-3 text-sm"><Camera className="h-4 w-4" />Post from this location</Link>
        </div>
      )}
      <div className="px-4 pt-4">
        <h1 className="text-xl font-semibold text-primary">{spot.name}</h1>
        {userPosition && spot.latitude != null && spot.longitude != null && (
          <p className="mt-1 text-sm text-accent-400">
            {units === 'km'
              ? (haversineKm(userPosition.lat, userPosition.lng, spot.latitude, spot.longitude)).toFixed(1) + ' km away'
              : (kmToMi(haversineKm(userPosition.lat, userPosition.lng, spot.latitude, spot.longitude))).toFixed(1) + ' mi away'}
          </p>
        )}
        {(spot.createdBy != null && String(spot.createdBy).trim()) || (spot.createdByDisplayName != null && String(spot.createdByDisplayName).trim()) ? (
          <p className="mt-1 text-xs text-slate-500">
            Added by{' '}
            {(spot.createdBy != null && String(spot.createdBy).trim()) ? (
              <Link
                to={`/user/${encodeURIComponent(String(spot.createdBy).trim().toLowerCase().replace(/^@/, '').replace(/[^a-z0-9_]/g, '_'))}`}
                className="text-accent-400 hover:underline"
              >
                {String(spot.createdByDisplayName || '').trim() || (currentUserProfile?.username === String(spot.createdBy).trim() ? (currentUserProfile?.display_name || currentUserProfile?.displayName || '').trim() : '') || 'SnapMap user'}
              </Link>
            ) : (
              <span className="text-slate-400">{String(spot.createdByDisplayName).trim()}</span>
            )}
          </p>
        ) : (
          <p className="mt-1 text-xs text-slate-500">Added by Anonymous</p>
        )}
        {(spot.lastEditedBy != null && String(spot.lastEditedBy).trim()) ? (
          <p className="mt-0.5 text-xs text-slate-500">
            Last edited by <span className="text-accent-400">{publicEditorLabel(spot, currentUserProfile)}</span>
          </p>
        ) : null}
        {hasSupabase && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {(checkInCount > 0 || userHasCheckedIn) && <span className="flex items-center gap-1.5 text-sm text-slate-500">
              <MapPin className="h-4 w-4 shrink-0 text-accent-500/80" />
              {checkInCount === 1 ? '1 person has been here' : `${checkInCount} people have been here`}
            </span>}
            {!userHasCheckedIn ? (
              <button
                type="button"
                onClick={async () => {
                  setCheckInLoading(true);
                  const result = await addCheckIn(spot.id, getDeviceId());
                  setCheckInLoading(false);
                  if (result.ok) {
                    setUserHasCheckedIn(true);
                    setCheckInCount((c) => c + 1);
                  }
                }}
                disabled={checkInLoading}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.035] px-3 py-2 text-xs font-bold text-secondary transition hover:border-accent-500/25 hover:text-accent-400 disabled:opacity-50"
              >
                <MapPin className="h-3.5 w-3.5" />{checkInLoading ? '…' : 'I was here'}
              </button>
            ) : (
              <span className="shrink-0 rounded-xl bg-emerald-400/10 px-3 py-2 text-xs font-bold text-emerald-400">You&apos;ve been here</span>
            )}
          </div>
        )}
        {hasSupabase && (rating.count > 0 || userRating != null || ratingOpen ? (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {rating.count > 0 && <span className="text-sm font-semibold text-secondary">{rating.average.toFixed(1)} <span className="font-normal text-muted">({rating.count})</span></span>}
            <div className="flex items-center gap-0.5" role="group" aria-label="Rate this spot">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={async () => {
                    setRatingLoading(true);
                    const ok = await setSpotRating(spot.id, getDeviceId(), star);
                    setRatingLoading(false);
                    if (ok) {
                      setUserRating(star);
                      const r = await getSpotRating(spot.id);
                      setRating(r);
                      setRatingOpen(false);
                    }
                  }}
                  disabled={ratingLoading}
                  className="rounded p-0.5 text-amber-400 transition hover:scale-110 disabled:opacity-50"
                  aria-label={`${star} star${star > 1 ? 's' : ''}`}
                >
                  <Star className="h-5 w-5" fill={userRating != null && star <= userRating ? 'currentColor' : 'transparent'} stroke="currentColor" strokeWidth={1.5} />
                </button>
              ))}
            </div>
            {userRating != null && <span className="text-xs font-bold text-muted">Your rating: {userRating}</span>}
          </div>
        ) : (
          <button type="button" onClick={() => setRatingOpen(true)} className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.035] px-3 py-2 text-xs font-bold text-secondary transition hover:border-amber-400/30 hover:text-amber-400">
            <Star className="h-3.5 w-3.5" />Rate this spot
          </button>
        ))}
        {(() => {
          const hasCoords = spot.latitude != null && spot.longitude != null;
          const locText = (spot.address && spot.address !== 'Not specified')
            ? spot.address
            : (hasCoords ? `${Number(spot.latitude).toFixed(5)}, ${Number(spot.longitude).toFixed(5)}` : null);
          return locText ? (
            <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-500">
              <MapPin className="h-4 w-4 shrink-0" />
              {locText}
            </p>
          ) : null;
        })()}
        {(accessSummary(spot) || carFitSummary(spot) || spot.howToAccess) && <div className="field-panel mt-4"><p className="eyebrow">Access</p><h2 className="mt-1">Getting in</h2></div>}
        {accessSummary(spot) && (
          <p className="mt-2 flex items-center gap-1.5 text-sm text-slate-400">
            <Car className="h-4 w-4 shrink-0" />
            {accessSummary(spot)}
          </p>
        )}
        {spot.parking && spot.parkingType && (
          <p className="mt-1 text-sm text-slate-500">{spot.parking}</p>
        )}
        {spot.howToAccess && spot.howToAccess.trim() && (
          <p className="mt-2 flex items-center gap-1.5 text-sm text-slate-500">
            <Navigation className="h-4 w-4 shrink-0" />
            {spot.howToAccess.trim()}
          </p>
        )}
        {carFitSummary(spot) && (
          <p className="mt-2 text-sm font-semibold text-accent-400">{carFitSummary(spot)}</p>
        )}
        {verifiedLabel(spot) && (
          <p className="mt-1 text-xs text-slate-500">{verifiedLabel(spot)}</p>
        )}
        {spot.description && (
          <p className="mt-3 text-sm text-slate-400 leading-relaxed">{spot.description}</p>
        )}

        {/* Directions live in the sticky action bar only (Phase 2). */}
        {(spot.score != null && spot.score > 0) && (
          <p className="mt-2 text-sm text-slate-500">Score {spot.score}</p>
        )}
        {crowdLevel && (
          <p className="mt-2 flex items-center gap-1.5 text-sm text-slate-500">
            <Users className="h-4 w-4 shrink-0" />
            {CROWD_LABELS[crowdLevel]}
          </p>
        )}
        {spot.tags?.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {spot.tags.map((tag) => (
              <span
                key={tag}
                className="rounded-full bg-[var(--bg-card-hover)] px-2.5 py-1 text-xs text-slate-400"
              >
                {tag}
              </span>
            ))}
          </div>
        )}

        {/* Optional link (webcam, permit, more info) */}
        {spot.linkUrl && spot.linkUrl.trim() && (
          <div className="mt-3">
            <a
              href={spot.linkUrl.trim()}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-2xl border border-white/10 bg-[var(--bg-card-solid)] px-3 py-2 text-sm font-medium text-accent-400 transition hover:bg-[var(--bg-card-hover)]"
            >
              <ExternalLink className="h-4 w-4" />
              {spot.linkLabel && spot.linkLabel.trim() ? spot.linkLabel.trim() : 'More info'}
            </a>
          </div>
        )}

        {/* Shoot planning: light and current weather */}
        <section ref={conditionsRef} className="mt-5 scroll-mt-20">
          <div className="mb-2 flex items-center justify-between">
            <div>
              <p className="eyebrow">Light</p>
              <h2 className="mt-1 text-base font-extrabold text-primary">Light panel</h2>
            </div>
            <Sun className="h-5 w-5 text-amber-400" />
          </div>
        {sunTimes && (
          <div className="rounded-2xl border border-white/10 bg-[var(--bg-card-solid)] p-3">
            <div className="flex items-center gap-2 text-sm font-medium text-primary">
              <Sun className="h-4 w-4 text-amber-400" />
              Best light at this spot
            </div>
            <input
              type="date"
              value={sunDate}
              onChange={(e) => setSunDate(e.target.value)}
              className="mt-2 w-full rounded-lg border border-white/10 bg-[var(--bg-page)] px-2 py-1.5 text-xs text-slate-300"
            />
            <div className="mt-3 flex items-start gap-3">
            <SunCompass sunriseAzimuth={sunTimes.sunriseAzimuth} sunsetAzimuth={sunTimes.sunsetAzimuth} />
            <ul className="min-w-0 flex-1 space-y-2 text-xs text-slate-400">
              <li>Sunrise <span className="light-time">{sunTimes.sunrise}</span> · sun rises at {sunTimes.sunriseAzimuth}°</li>
              <li>Sunset <span className="light-time">{sunTimes.sunset}</span> · sun sets at {sunTimes.sunsetAzimuth}°</li>
              <li className="text-amber-400/90">
                Golden hour (AM) {sunTimes.goldenAmStart} – {sunTimes.goldenAmEnd}
              </li>
              <li className="text-amber-400/90">
                Golden hour (PM) {sunTimes.goldenPmStart} – {sunTimes.goldenPmEnd}
              </li>
              <li className="text-sky-400/90">
                Blue hour (AM) {sunTimes.blueAmStart} – {sunTimes.blueAmEnd}
              </li>
              <li className="text-sky-400/90">
                Blue hour (PM) {sunTimes.bluePmStart} – {sunTimes.bluePmEnd}
              </li>
            </ul>
            </div>
            <p className="mt-2 text-[11px] text-slate-500">Compass: <span className="text-sky-400">sunrise {sunTimes.sunriseAzimuth}°</span> · <span className="text-amber-400">sunset {sunTimes.sunsetAzimuth}°</span> — face the amber line for golden-hour backdrop.</p>
          </div>
        )}
        <WeatherAtSpot latitude={latitude} longitude={longitude} units={units} />
        </section>

        {/* Waze lives here — Google/Apple Maps moved to the "Open in Maps" button above */}
        <details className="surface-card group mt-4 rounded-2xl px-4 py-3">
          <summary className="cursor-pointer list-none text-sm font-bold text-secondary marker:hidden">
            <span className="flex items-center justify-between gap-3"><span>More navigation options</span><span className="text-xs font-extrabold text-accent-400 group-open:hidden">Show</span><span className="hidden text-xs font-extrabold text-accent-400 group-open:inline">Hide</span></span>
          </summary>
          <div className="mt-3 flex flex-wrap gap-2 border-t border-[var(--border-subtle)] pt-3">
            <a
              href={wazeUrl}
              onClick={() => recordDiagnostic('directions', { page: 'spot' })}
              target="_blank"
              rel="noopener noreferrer"
              className="flex flex-1 min-w-[100px] items-center justify-center gap-1.5 rounded-2xl border border-white/10 bg-[var(--bg-card-solid)] py-2.5 text-sm font-medium text-slate-300 transition hover:bg-[var(--bg-card-hover)]"
            >
              <ExternalLink className="h-4 w-4" />
              Waze
            </a>
          </div>
        </details>

        {/* Creator discussion (cloud spots only) */}
        {canAddNotes && (visibleNotes.length > 0 || discussionOpen) && (
          <div className="mt-5">
            <div className="mb-3 flex items-center gap-2">
              <MessageCircle className="h-4 w-4 text-accent-400" />
              <div><p className="eyebrow">At this location</p><h2 className="mt-0.5 text-base font-extrabold text-primary">Creator discussion</h2></div>
              <span className="ml-auto rounded-full border border-white/10 px-2.5 py-1 text-xs font-bold text-slate-500">{visibleNotes.length}</span>
            </div>
            <div className="surface-card mb-3 space-y-3 rounded-[1.5rem] p-3">
              {rootNotes.length === 0 ? (
                <p className="px-2 py-5 text-center text-xs text-slate-500">No comments yet. Start the conversation about access, lighting, or current conditions.</p>
              ) : rootNotes.map((note) => {
                const creator = note.profile;
                const replies = repliesByParent[note.id] || [];
                const renderComment = (comment, nested = false) => {
                  const author = comment.profile;
                  return (
                    <div key={comment.id} className={`flex gap-3 ${nested ? 'ml-8 border-l border-white/10 pl-3 pt-2' : 'border-b border-white/[0.06] pb-3 last:border-0'}`}>
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-accent-500/15 text-accent-400">
                        {author?.avatar_url ? <img src={author.avatar_url} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" /> : <User className="h-4 w-4" />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline gap-x-2">
                          {author?.username ? <Link to={`/user/${author.username}`} className="text-xs font-extrabold text-primary hover:text-accent-400">{author.display_name || 'Community member'}</Link> : <span className="text-xs font-extrabold text-primary">Community member</span>}
                          <span className="text-[10px] text-slate-500">{comment.createdAt ? new Date(comment.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''}</span>
                        </div>
                        <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-secondary">{comment.body}</p>
                        <div className="mt-1.5 flex items-center gap-3">
                          {!nested && currentUser && <button type="button" onClick={() => { setReplyTo(note); setNoteText(''); }} className="flex items-center gap-1 text-[11px] font-bold text-slate-500 hover:text-accent-400"><Reply className="h-3 w-3" />Reply</button>}
                          {comment.userId === currentUser?.id && <button type="button" onClick={() => removeComment(comment.id)} className="text-[11px] font-bold text-slate-500 hover:text-rose-400">Delete</button>}
                          {currentUser && comment.userId && comment.userId !== currentUser.id && <button type="button" onClick={() => flagComment(comment)} disabled={reportedCommentIds.includes(comment.id)} className="text-[11px] font-bold text-slate-500 hover:text-amber-400 disabled:opacity-60">{reportedCommentIds.includes(comment.id) ? 'Reported' : 'Report'}</button>}
                        </div>
                      </div>
                    </div>
                  );
                };
                return <div key={note.id}>{renderComment(note)}{replies.map((reply) => renderComment(reply, true))}</div>;
              })}
            </div>
            {currentUser ? (
              <div className="surface-card rounded-[1.35rem] p-3">
                {replyTo && <div className="mb-2 flex items-center justify-between rounded-xl bg-accent-500/10 px-3 py-2 text-xs text-accent-400"><span>Replying to {replyTo.profile?.display_name || 'Community member'}</span><button type="button" onClick={() => setReplyTo(null)} className="font-extrabold">Cancel</button></div>}
                <div className="flex gap-2">
                  <textarea value={noteText} onChange={(e) => setNoteText(e.target.value)} placeholder={replyTo ? 'Write a reply…' : 'Share access tips, conditions, or a question…'} rows={2} maxLength={1000} className="min-w-0 flex-1 resize-none rounded-xl border border-white/10 bg-[var(--bg-page)] px-3 py-2 text-sm text-primary placeholder-slate-500 focus:border-accent-500 focus:outline-none" />
                  <button type="button" onClick={addNote} disabled={!noteText.trim() || noteSubmitting} className="primary-button self-end px-4 py-2.5 text-xs disabled:opacity-50">{noteSubmitting ? '…' : replyTo ? 'Reply' : 'Post'}</button>
                </div>
              </div>
            ) : (
              <Link to="/signin" className="surface-card block rounded-[1.35rem] px-4 py-3 text-center text-sm font-bold text-accent-400">Sign in to join the discussion</Link>
            )}
          </div>
        )}
        {canAddNotes && visibleNotes.length === 0 && !discussionOpen && (
          <button type="button" onClick={() => setDiscussionOpen(true)} className="mt-5 flex w-full items-center justify-between rounded-2xl border border-white/10 bg-white/[0.025] px-4 py-3 text-left transition hover:border-accent-500/25 hover:bg-accent-500/[0.04]">
            <span className="flex items-center gap-2"><MessageCircle className="h-4 w-4 text-accent-400" /><span><span className="block text-sm font-extrabold text-primary">Start a location discussion</span><span className="mt-0.5 block text-xs text-muted">Ask about access, lighting, or current conditions.</span></span></span>
            <Reply className="h-4 w-4 rotate-180 text-muted" />
          </button>
        )}

        {/* Share / Copy */}
        <div className="mt-4">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
            Share
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={copyCoords}
              className="flex flex-1 min-w-[100px] items-center justify-center gap-1.5 rounded-2xl border border-white/10 bg-[var(--bg-card-solid)] py-2.5 text-sm font-medium text-slate-300 transition hover:bg-[var(--bg-card-hover)]"
            >
              <Copy className="h-4 w-4" />
              {copyFeedback === 'coords' ? 'Copied!' : 'Copy coordinates'}
            </button>
            <button
              type="button"
              onClick={shareSpot}
              className="flex flex-1 min-w-[100px] items-center justify-center gap-1.5 rounded-2xl border border-white/10 bg-[var(--bg-card-solid)] py-2.5 text-sm font-medium text-slate-300 transition hover:bg-[var(--bg-card-hover)]"
            >
              <Share2 className="h-4 w-4" />
              {copyFeedback === 'link' ? 'Copied!' : 'Share spot'}
            </button>
            {currentUser && <Link
              to="/messages"
              state={{ share: { type: 'spot', id: spot.id, title: spot.name, subtitle: spot.address || locationText, imageUrl: spotImages[0]?.uri || '' } }}
              className="flex flex-1 min-w-[100px] items-center justify-center gap-1.5 rounded-2xl border border-accent-500/20 bg-accent-500/[0.06] py-2.5 text-sm font-medium text-accent-400 transition hover:bg-accent-500/10"
            >
              <MessageCircle className="h-4 w-4" />
              Send to friend
            </Link>}
            <button
              type="button"
              onClick={shareAsImage}
              disabled={shareImageLoading}
              className="flex flex-1 min-w-[100px] items-center justify-center gap-1.5 rounded-2xl border border-white/10 bg-[var(--bg-card-solid)] py-2.5 text-sm font-medium text-slate-300 transition hover:bg-[var(--bg-card-hover)] disabled:opacity-50"
            >
              <Image className="h-4 w-4" />
              {shareImageLoading ? 'Creating…' : 'Share as image'}
            </button>
            {shareImageError && (
              <p className="w-full text-center text-xs text-amber-400 mt-1">{shareImageError}</p>
            )}
          </div>
        </div>

        {/* Report / Wrong location (community spots only) */}
        {canReport && (
          <div className="mt-4">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
              Something wrong?
            </p>
            {reportSent ? (
              <p className="rounded-2xl border border-accent-500/30 bg-accent-500/10 py-2.5 text-center text-sm text-accent-400">
                Thanks, we&apos;ll look into it.
              </p>
            ) : !reportOpen ? (
              <button
                type="button"
                onClick={() => setReportOpen(true)}
                className="flex w-full items-center justify-center gap-2 rounded-2xl border border-white/10 bg-[var(--bg-card-solid)] py-2.5 text-sm font-medium text-slate-400 transition hover:bg-white/5 hover:text-slate-300"
              >
                <Flag className="h-4 w-4" />
                Report or wrong location
              </button>
            ) : (
              <div className="rounded-2xl border border-white/10 bg-[var(--bg-card-solid)] p-3 space-y-3">
                <p className="text-xs text-slate-500">What&apos;s wrong?</p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setReportType('wrong_location')}
                    className={`flex-1 rounded-lg px-3 py-2 text-xs font-medium transition ${
                      reportType === 'wrong_location' ? 'bg-amber-500/20 text-amber-400' : 'bg-white/5 text-slate-400 hover:bg-white/10'
                    }`}
                  >
                    Wrong location
                  </button>
                  <button
                    type="button"
                    onClick={() => setReportType('other')}
                    className={`flex-1 rounded-lg px-3 py-2 text-xs font-medium transition ${
                      reportType === 'other' ? 'bg-amber-500/20 text-amber-400' : 'bg-white/5 text-slate-400 hover:bg-white/10'
                    }`}
                  >
                    Other
                  </button>
                </div>
                <input
                  type="text"
                  value={reportNote}
                  onChange={(e) => setReportNote(e.target.value)}
                  placeholder="Optional note"
                  className="w-full rounded-lg border border-white/10 bg-[var(--bg-page)] px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-accent-500 focus:outline-none"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => { setReportOpen(false); setReportNote(''); }}
                    className="flex-1 rounded-lg border border-white/10 py-2 text-sm font-medium text-slate-400 hover:bg-white/5"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={sendReport}
                    className="flex-1 rounded-lg bg-amber-500/20 py-2 text-sm font-medium text-amber-400 hover:bg-amber-500/30"
                  >
                    Send report
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Edit / Delete (user spots only) */}
        {isUserSpot(spot.id) && (
          <div className="mt-6 pt-4 border-t border-white/10">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
              Your listing
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => navigate('/add', { state: { editSpot: spot } })}
                className="flex flex-1 items-center justify-center gap-2 rounded-2xl border border-accent-500/30 bg-accent-500/10 py-2.5 text-sm font-medium text-accent-400 transition hover:bg-accent-500/20"
              >
                <Pencil className="h-4 w-4" />
                Edit spot
              </button>
              {onDeleteSpot && (
                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm('Delete this spot? This cannot be undone.')) {
                      onDeleteSpot(spot.id);
                    }
                  }}
                  className="flex flex-1 items-center justify-center gap-2 rounded-2xl border border-red-500/30 bg-red-500/10 py-2.5 text-sm font-medium text-red-400 transition hover:bg-red-500/20"
                >
                  <Trash2 className="h-4 w-4" />
                  Delete
                </button>
              )}
            </div>
          </div>
        )}

        {/* Add to collection */}
        {otherCollections.length > 0 && (
          <div className="mt-4">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
              Add to list
            </p>
            <div className="flex flex-wrap gap-2">
              {otherCollections.map((coll) => {
                const inColl = isInCollection(coll.id);
                return (
                  <button
                    key={coll.id}
                    type="button"
                    onClick={() => (inColl ? removeFromCollection(coll.id, spot.id) : addToCollection(coll.id, spot.id))}
                    className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
                      inColl
                        ? 'bg-accent-500/20 text-accent-400'
                        : 'bg-white/5 text-slate-400 hover:bg-white/10 hover:text-slate-300'
                    }`}
                  >
                    {inColl ? '✓ ' : ''}{coll.name}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {spot.photoBy && (
          <p className="mt-3 text-xs text-slate-500">Photo: {spot.photoBy}</p>
        )}
      </div>
      <div className="context-action-wrap">
        <div className="context-action-dock grid grid-cols-4 gap-1 p-1.5">
          <button type="button" onClick={() => { const saving = !isFavorite(spot.id); toggleFavorite(spot.id); if (saving) recordDiagnostic('save_spot', { page: 'spot' }); }} className={`flex flex-col items-center gap-1 rounded-[1.05rem] py-2 text-[10px] font-extrabold ${isFavorite(spot.id) ? 'bg-accent-500 text-[#211603]' : 'text-secondary hover:bg-white/5'}`}>
            <Heart className="h-4 w-4" fill={isFavorite(spot.id) ? 'currentColor' : 'none'} />
            {isFavorite(spot.id) ? 'Saved' : 'Save'}
          </button>
          <DirectionsLauncher googleUrl={googleDirectionsUrl(latitude, longitude)} appleUrl={appleDirectionsUrl(latitude, longitude)} className="flex flex-col items-center gap-1 rounded-[1.05rem] py-2 text-[10px] font-extrabold text-secondary hover:bg-white/5">
            <Navigation className="h-4 w-4" />
            Directions
          </DirectionsLauncher>
          <button type="button" onClick={() => conditionsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })} className="flex flex-col items-center gap-1 rounded-[1.05rem] py-2 text-[10px] font-extrabold text-secondary hover:bg-white/5">
            <Sun className="h-4 w-4" />
            Plan
          </button>
          <button type="button" onClick={shareSpot} className="flex flex-col items-center gap-1 rounded-[1.05rem] py-2 text-[10px] font-extrabold text-secondary hover:bg-white/5">
            <Share2 className="h-4 w-4" />
            Share
          </button>
        </div>
      </div>
    </div>
  );
}
