import React, { useState, useEffect, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { MapPin, User, ChevronDown, FileClock, X, Search, CheckCircle2 } from 'lucide-react';
import { getSpotImages } from '../utils/spotImages';
import { hasSupabase } from '../api/supabase';
import { getCurrentPosition } from '../utils/geo';
import { PARKING_TYPES, SURFACE_TYPES, ROLLER_OPTIONS, BACKDROP_TYPES, TURNAROUND_OPTIONS, NIGHT_LIGHTING_OPTIONS } from '../utils/tonight';

function IntelSelect({ label, value, onChange, options }) {
  return (
    <label className="block">
      <span className="block text-xs font-medium text-slate-500">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className="mt-1 w-full rounded-2xl border border-white/10 bg-[var(--bg-input)] px-3 py-2.5 text-sm text-primary focus:border-accent-500 focus:outline-none">
        <option value="">Not noted</option>
        {options.map(([id, text]) => <option key={id} value={id}>{text}</option>)}
      </select>
    </label>
  );
}

import SpotPhotoEditor from '../components/SpotPhotoEditor';
const DEFAULT_IMAGE = 'https://images.unsplash.com/photo-1501594907352-04cda38ebc29?w=800&q=80';
const DRAFT_KEY = 'snapmap_add_draft';

async function geocodeAddress(query) {
  const response = await fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&format=json&addressdetails=1&limit=1`, {
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) throw new Error('Address lookup failed.');
  const result = (await response.json())?.[0];
  if (!result) return null;
  const latitude = Number(result.lat);
  const longitude = Number(result.lon);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  return { latitude, longitude, label: result.display_name || query };
}

export default function Add({ onAdd, onUpdate, currentUser, currentUserProfile }) {
  const location = useLocation();
  const navigate = useNavigate();
  const editSpot = location.state?.editSpot;
  const fromMap = !editSpot && location.state?.lat != null && location.state?.lng != null;

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [address, setAddress] = useState('');
  const [parking, setParking] = useState('');
  const [howToAccess, setHowToAccess] = useState('');
  const [lat, setLat] = useState(() =>
    fromMap ? String(location.state.lat) : ''
  );
  const [lng, setLng] = useState(() =>
    fromMap ? String(location.state.lng) : ''
  );
  const [bestTime, setBestTime] = useState('');
  const [crowdLevel, setCrowdLevel] = useState('');
  const [gateOpens, setGateOpens] = useState('');
  const [gateCloses, setGateCloses] = useState('');
  const [parkingType, setParkingType] = useState('');
  const [surface, setSurface] = useState('');
  const [accessVerifiedAt, setAccessVerifiedAt] = useState('');
  const [rollerSuitability, setRollerSuitability] = useState('');
  const [backdropType, setBackdropType] = useState('');
  const [turnaround, setTurnaround] = useState('');
  const [nightLighting, setNightLighting] = useState('');
  const [images, setImages] = useState([]); // [{ uri, photoBy, uploadedBy }]
  const [tags, setTags] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [linkLabel, setLinkLabel] = useState('');
  const [createdBy, setCreatedBy] = useState('');
  const [photoError, setPhotoError] = useState('');
  const [photoLoading, setPhotoLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [locationLoading, setLocationLoading] = useState(false);
  const [addressSearching, setAddressSearching] = useState(false);
  const [addressMatch, setAddressMatch] = useState('');
  const [addressDirty, setAddressDirty] = useState(false);
  const [locationError, setLocationError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({ name: '', latitude: '', longitude: '' });
  const [saveFeedback, setSaveFeedback] = useState(null); // 'success' | 'error' | null
  const [saveError, setSaveError] = useState('');
  const [showDetails, setShowDetails] = useState(Boolean(editSpot));
  const [draftAvailable, setDraftAvailable] = useState(() => {
    if (editSpot) return null;
    try { return JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); } catch { return null; }
  });
  const [draftReady, setDraftReady] = useState(() => Boolean(editSpot) || !localStorage.getItem(DRAFT_KEY));

  useEffect(() => {
    if (!editSpot) return;
    setName(editSpot.name ?? '');
    setDescription(editSpot.description ?? '');
    setAddress(editSpot.address ?? '');
    setParking(editSpot.parking ?? '');
    setHowToAccess(editSpot.howToAccess ?? '');
    setLat(editSpot.latitude != null ? String(editSpot.latitude) : '');
    setLng(editSpot.longitude != null ? String(editSpot.longitude) : '');
    setBestTime(editSpot.bestTime ?? '');
    setCrowdLevel(editSpot.crowdLevel ?? '');
    setGateOpens(String(editSpot.gateOpens || '').slice(0, 5));
    setGateCloses(String(editSpot.gateCloses || '').slice(0, 5));
    setParkingType(editSpot.parkingType ?? '');
    setSurface(editSpot.surface ?? '');
    setAccessVerifiedAt(String(editSpot.accessVerifiedAt || '').slice(0, 10));
    setRollerSuitability(editSpot.rollerSuitability ?? '');
    setBackdropType(editSpot.backdropType ?? '');
    setTurnaround(editSpot.turnaround ?? '');
    setNightLighting(editSpot.nightLighting ?? '');
    setImages(getSpotImages(editSpot));
    setTags(Array.isArray(editSpot.tags) ? editSpot.tags.join(', ') : (editSpot.tags ?? ''));
    setLinkUrl(editSpot.linkUrl ?? '');
    setLinkLabel(editSpot.linkLabel ?? 'More info');
    setCreatedBy(editSpot.createdBy ?? '');
    setAddressDirty(false);
    setAddressMatch('');
    setFieldErrors({ name: '', latitude: '', longitude: '' });
    setSaveFeedback(null);
  }, [editSpot]);

  // When signed in and creating (not editing), prefill "Added by" with current user
  useEffect(() => {
    if (editSpot || !currentUserProfile?.username) return;
    setCreatedBy((prev) => (prev === '' ? currentUserProfile.username : prev));
  }, [currentUserProfile?.username, editSpot]);

  const hydrateDraft = useCallback((draft) => {
    if (!draft) return;
    setName(draft.name || '');
    setDescription(draft.description || '');
    setAddress(draft.address || '');
    setParking(draft.parking || '');
    setHowToAccess(draft.howToAccess || '');
    setLat(draft.lat || '');
    setLng(draft.lng || '');
    setBestTime(draft.bestTime || '');
    setCrowdLevel(draft.crowdLevel || '');
    setGateOpens(draft.gateOpens || ''); setGateCloses(draft.gateCloses || '');
    setParkingType(draft.parkingType || ''); setSurface(draft.surface || '');
    setAccessVerifiedAt(draft.accessVerifiedAt || '');
    setRollerSuitability(draft.rollerSuitability || ''); setBackdropType(draft.backdropType || '');
    setTurnaround(draft.turnaround || ''); setNightLighting(draft.nightLighting || '');
    setImages(Array.isArray(draft.images) ? draft.images : []);
    setTags(draft.tags || '');
    setLinkUrl(draft.linkUrl || '');
    setLinkLabel(draft.linkLabel || '');
    setCreatedBy(draft.createdBy || '');
    setShowDetails(Boolean(draft.showDetails));
    setAddressDirty(Boolean(draft.address));
    setAddressMatch('');
  }, []);

  const resumeDraft = () => {
    hydrateDraft(draftAvailable);
    setDraftAvailable(null);
    setDraftReady(true);
  };

  const discardDraft = () => {
    localStorage.removeItem(DRAFT_KEY);
    setDraftAvailable(null);
    setDraftReady(true);
  };

  useEffect(() => {
    if (editSpot || !draftReady) return undefined;
    const meaningful = name.trim() || description.trim() || address.trim() || images.length || fromMap;
    if (!meaningful) return undefined;
    const id = setTimeout(() => {
      try {
        // Photos stay in memory only: base64 images routinely exceed the ~5 MB
        // localStorage quota on phones, so the draft saves text fields alone.
        // The form warns about this whenever photos are attached (below).
        localStorage.setItem(DRAFT_KEY, JSON.stringify({ name, description, address, parking, howToAccess, lat, lng, bestTime, crowdLevel, gateOpens, gateCloses, parkingType, surface, accessVerifiedAt, rollerSuitability, backdropType, turnaround, nightLighting, tags, linkUrl, linkLabel, createdBy, showDetails, savedAt: Date.now() }));
      } catch (_) {
        setPhotoError('Draft is too large for this device. Your form is still open.');
      }
    }, 500);
    return () => clearTimeout(id);
  }, [editSpot, draftReady, fromMap, name, description, address, parking, howToAccess, lat, lng, bestTime, crowdLevel, gateOpens, gateCloses, parkingType, surface, accessVerifiedAt, rollerSuitability, backdropType, turnaround, nightLighting, images, tags, linkUrl, linkLabel, createdBy, showDetails]);

  const searchAddress = useCallback(async () => {
    const query = address.trim();
    if (!query) {
      setLocationError('Enter an address or place name first.');
      return null;
    }
    setLocationError(null);
    setAddressMatch('');
    setAddressSearching(true);
    try {
      const match = await geocodeAddress(query);
      if (!match) {
        setLocationError('Address not found. Add the city/state or try a nearby business or landmark.');
        return null;
      }
      setLat(match.latitude.toFixed(6));
      setLng(match.longitude.toFixed(6));
      setAddressMatch(match.label);
      setAddressDirty(false);
      setFieldErrors((prev) => ({ ...prev, latitude: '', longitude: '' }));
      return match;
    } catch {
      setLocationError('Address search is unavailable right now. Try again or use your current location.');
      return null;
    } finally {
      setAddressSearching(false);
    }
  }, [address]);

  const useMyLocation = useCallback(async () => {
    setLocationError(null);
    setAddressMatch('');
    setLocationLoading(true);
    const pos = await getCurrentPosition();
    setLocationLoading(false);
    if (pos) {
      setLat(pos.lat.toFixed(6));
      setLng(pos.lng.toFixed(6));
      setAddressDirty(false);
      setFieldErrors((prev) => ({ ...prev, latitude: '', longitude: '' }));
    } else {
      setLocationError('Location unavailable. Allow access or search by address.');
    }
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting || addressSearching || photoLoading) return;
    if (!currentUser) {
      navigate('/signin', {
        replace: true,
        state: { from: '/add', authMessage: 'Sign in or create an account to publish a spot.' },
      });
      return;
    }

    const errors = { name: '', latitude: '', longitude: '' };
    if (!name.trim()) errors.name = 'Name is required.';

    let latNum = parseFloat(String(lat).trim());
    let lngNum = parseFloat(String(lng).trim());
    let validLat = Number.isFinite(latNum) && latNum >= -90 && latNum <= 90;
    let validLng = Number.isFinite(lngNum) && lngNum >= -180 && lngNum <= 180;

    if (address.trim() && (addressDirty || !validLat || !validLng)) {
      const match = await searchAddress();
      if (!match) return;
      latNum = match.latitude;
      lngNum = match.longitude;
      validLat = true;
      validLng = true;
    }

    if (!editSpot) {
      if (!validLat) errors.latitude = 'Search an address or use your location.';
      if (!validLng) errors.longitude = 'Search an address or use your location.';
    }
    setFieldErrors(errors);
    if (errors.name || errors.latitude || errors.longitude) return;

    const creatorPhotoBy = (currentUserProfile?.display_name || currentUserProfile?.displayName || '').trim()
      || 'SnapMap user';
    const fallbackUploader = (editSpot?.createdByDisplayName || '').trim() || creatorPhotoBy;
    const validImages = images
      .filter((img) => img?.uri && String(img.uri).trim())
      .map((img) => {
        const by = (img.photoBy || creatorPhotoBy).trim();
        const photoBy = (by === 'You' && currentUserProfile) ? creatorPhotoBy : by;
        const uploadedBy = String(img.uploadedBy || fallbackUploader).trim() || fallbackUploader;
        return {
          uri: img.uri.trim(),
          ...(img.thumbnail ? { thumbnail: img.thumbnail } : {}),
          ...(img.storagePath ? { storagePath: img.storagePath } : {}),
          ...(img.thumbnailPath ? { thumbnailPath: img.thumbnailPath } : {}),
          photoBy, uploadedBy,
        };
      });
    const hasRealPhoto = validImages.some((img) => img.uri && img.uri !== DEFAULT_IMAGE);
    if (!editSpot && !hasRealPhoto) {
      setPhotoError('Add at least one photo of the spot.');
      return;
    }
    setPhotoError('');
    const finalImages = validImages.length ? validImages : [{ uri: DEFAULT_IMAGE, photoBy: creatorPhotoBy, uploadedBy: fallbackUploader }];

    const latitude = validLat ? latNum : editSpot?.latitude;
    const longitude = validLng ? lngNum : editSpot?.longitude;
    if (!Number.isFinite(Number(latitude)) || !Number.isFinite(Number(longitude))) {
      setLocationError('Search an address or use your current location before saving.');
      return;
    }
    const addressOrLocation = address.trim()
      || `${Number(latitude).toFixed(5)}, ${Number(longitude).toFixed(5)}`;
    setSubmitting(true);
    setSaveError('');
    try {
      const payload = {
        name: name.trim(),
        description: description.trim() || '',
        address: addressOrLocation,
        parking: parking.trim() || '',
        howToAccess: howToAccess.trim() || '',
        latitude: Number(latitude),
        longitude: Number(longitude),
        bestTime: bestTime.trim() || 'Not specified',
        crowdLevel: crowdLevel === 'quiet' || crowdLevel === 'moderate' || crowdLevel === 'busy' ? crowdLevel : '',
        gateOpens: gateOpens || '', gateCloses: gateCloses || '',
        parkingType, surface, accessVerifiedAt,
        rollerSuitability, backdropType, turnaround, nightLighting,
        score: editSpot ? (editSpot.score ?? 0) : 0,
        tags: tags.trim() ? tags.split(',').map((t) => t.trim()) : [],
        images: finalImages,
        linkUrl: linkUrl.trim() || '',
        linkLabel: linkLabel.trim() || 'More info',
        createdBy: (currentUserProfile?.username && !editSpot) ? currentUserProfile.username : (createdBy.trim() || ''),
        createdByDisplayName: (currentUserProfile && !editSpot)
          ? ((currentUserProfile.display_name || currentUserProfile.displayName || '').trim() || 'SnapMap user')
          : '',
      };
      if (editSpot && onUpdate) {
        setSaveFeedback(null);
        const ok = await onUpdate(editSpot.id, payload);
        setSaveFeedback(ok ? 'success' : 'error');
        if (ok) {
          localStorage.removeItem(DRAFT_KEY);
          setTimeout(() => navigate(`/spot/${editSpot.id}`, { replace: true }), 1500);
        } else {
          setSaveError('Your changes did not sync. Nothing was published — check your connection and save again.');
        }
      } else {
        const result = await onAdd(payload);
        if (result?.ok) {
          localStorage.removeItem(DRAFT_KEY);
        } else {
          // Keep the draft (and this form) so the spot can be retried.
          setSaveFeedback('error');
          setSaveError(result?.error
            ? `Not published: ${result.error} Your draft is kept on this device — fix the problem and tap Add spot again.`
            : 'Not published. Your draft is kept on this device — check your connection and tap Add spot again.');
        }
      }
    } catch (error) {
      setSaveFeedback('error');
      setSaveError(`Not published: ${error?.message || 'something went wrong.'} Your draft is kept on this device — try again.`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="page-shell-narrow pb-24 animate-fade-in">
      <header className="pb-6 pt-2">
        <p className="eyebrow">Scout capture</p>
        <h1 className="mt-1 text-3xl font-extrabold tracking-[-0.04em] text-primary">
          {editSpot ? 'Edit spot' : 'Scout a spot'}
        </h1>
        <p className="mt-2 max-w-md text-sm font-medium leading-relaxed text-muted">
          {editSpot
            ? "Update name, description, location, photos, and more. All changes sync across devices."
            : currentUser && hasSupabase
              ? 'This spot will be published to the community map.'
              : hasSupabase
                ? 'You need an account to publish. Fill this in now if you like — tapping Add spot will ask you to sign in, and your text draft is kept on this device (photos are not saved in the draft).'
                : 'Publishing is unavailable: Supabase is not configured for this build.'}
        </p>
      </header>
      {draftAvailable && !editSpot && (
        <div className="surface-card mb-5 rounded-[1.5rem] p-4">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-accent-500/15 text-accent-400"><FileClock className="h-5 w-5" /></span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-extrabold text-primary">Continue your unfinished spot?</p>
              <p className="mt-1 truncate text-xs text-slate-500">{draftAvailable.name || draftAvailable.address || 'Untitled draft'}</p>
              <div className="mt-3 flex gap-2">
                <button type="button" onClick={resumeDraft} className="primary-button px-4 py-2 text-xs">Resume</button>
                <button type="button" onClick={discardDraft} className="rounded-xl border border-white/10 px-4 py-2 text-xs font-bold text-slate-400">Start fresh</button>
              </div>
            </div>
            <button type="button" onClick={discardDraft} className="rounded-lg p-1 text-slate-600" aria-label="Discard draft"><X className="h-4 w-4" /></button>
          </div>
        </div>
      )}
      <div className="step-rail mb-5" aria-label="Scout capture steps"><div className="step-chip"><b>Step 1</b>Photo + pin</div><div className="step-chip"><b>Step 2</b>Details</div><div className="step-chip"><b>Step 3</b>Access + light</div></div>
      <form onSubmit={handleSubmit} className="space-y-5">
        <div>
          <label className="block text-xs font-medium text-slate-500">Name *</label>
          <input
            type="text"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (fieldErrors.name) setFieldErrors((prev) => ({ ...prev, name: '' }));
            }}
            placeholder="Spot name"
            required
            className={`mt-1 w-full rounded-2xl border bg-[var(--bg-input)] px-3 py-2.5 text-primary placeholder-slate-500 focus:outline-none focus:ring-1 ${
              fieldErrors.name ? 'border-amber-500 focus:border-amber-500 focus:ring-amber-500' : 'border-white/10 focus:border-accent-500 focus:ring-accent-500'
            }`}
          />
          {fieldErrors.name && (
            <p className="mt-1 text-xs text-amber-400">{fieldErrors.name}</p>
          )}
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500">Short description (optional)</label>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="e.g. Iconic overlook with city views"
            className="mt-1 w-full rounded-2xl border border-white/10 bg-[var(--bg-input)] px-3 py-2.5 text-primary placeholder-slate-500 focus:border-accent-500 focus:outline-none focus:ring-1 focus:ring-accent-500"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500">Address or place</label>
          <p className="mt-0.5 text-[11px] text-slate-500">Search a street address, business, park, or landmark. SnapMap will place the coordinates for you.</p>
          <div className="mt-1 flex gap-2">
            <input
              type="text"
              value={address}
              onChange={(e) => {
                setAddress(e.target.value);
                setAddressDirty(true);
                setAddressMatch('');
                setLocationError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  searchAddress();
                }
              }}
              placeholder="e.g. 1000 Riverside Ave, Jacksonville, FL"
              autoComplete="street-address"
              className="min-w-0 flex-1 rounded-2xl border border-white/10 bg-[var(--bg-input)] px-3 py-2.5 text-primary placeholder-slate-500 focus:border-accent-500 focus:outline-none focus:ring-1 focus:ring-accent-500"
            />
            <button
              type="button"
              onClick={searchAddress}
              disabled={addressSearching || !address.trim()}
              className="primary-button min-w-24 shrink-0 px-3 py-2.5 text-xs disabled:opacity-50"
            >
              <Search className={`h-4 w-4 ${addressSearching ? 'animate-pulse' : ''}`} />
              {addressSearching ? 'Finding…' : 'Search'}
            </button>
          </div>
          {addressMatch && (
            <p className="mt-2 flex items-start gap-1.5 text-xs text-emerald-400"><CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" /><span className="line-clamp-2">Found: {addressMatch}</span></p>
          )}
        </div>
        {fromMap && (
          <p className="rounded-lg bg-accent-500/10 px-3 py-2 text-xs text-accent-400">
            Location set from map pin — add a name and save.
          </p>
        )}
        <div className="surface-card rounded-[1.5rem] p-5">
          <p className="eyebrow mb-1">Location</p>
          <p className="mb-3 text-xs text-slate-500">Search the address above or use your current location. Coordinates are filled automatically.</p>
          <button
            type="button"
            onClick={useMyLocation}
            disabled={locationLoading}
            className="primary-button mb-3 w-full py-3.5 text-sm disabled:opacity-60"
          >
            <MapPin className="h-5 w-5 shrink-0" />
            {locationLoading ? 'Getting location…' : 'Use my location'}
          </button>
          {locationError && (
            <p className="mb-3 text-xs text-amber-400">{locationError}</p>
          )}
          {lat && lng && !locationError && (
            <p className="mb-3 flex items-center gap-1.5 rounded-xl bg-emerald-400/10 px-3 py-2 text-xs font-semibold text-emerald-400"><CheckCircle2 className="h-4 w-4" />Location set · {Number(lat).toFixed(5)}, {Number(lng).toFixed(5)}</p>
          )}
          <details open={fieldErrors.latitude || fieldErrors.longitude ? true : undefined}>
            <summary className="cursor-pointer py-2 text-xs font-bold text-secondary">Edit coordinates manually</summary>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-500">Latitude <span className="font-normal">(advanced)</span></label>
              <input
                type="text"
                value={lat}
                onChange={(e) => {
                  setLat(e.target.value);
                  setAddressDirty(false);
                  setAddressMatch('');
                  if (fieldErrors.latitude) setFieldErrors((prev) => ({ ...prev, latitude: '' }));
                }}
                placeholder="Auto-filled"
                className={`mt-1 w-full rounded-2xl border bg-[var(--bg-input)] px-3 py-2.5 text-primary placeholder-slate-500 focus:outline-none focus:ring-1 ${
                  fieldErrors.latitude ? 'border-amber-500 focus:border-amber-500 focus:ring-amber-500' : 'border-white/10 focus:border-accent-500 focus:ring-accent-500'
                }`}
              />
              {fieldErrors.latitude && (
                <p className="mt-1 text-xs text-amber-400">{fieldErrors.latitude}</p>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500">Longitude <span className="font-normal">(advanced)</span></label>
              <input
                type="text"
                value={lng}
                onChange={(e) => {
                  setLng(e.target.value);
                  setAddressDirty(false);
                  setAddressMatch('');
                  if (fieldErrors.longitude) setFieldErrors((prev) => ({ ...prev, longitude: '' }));
                }}
                placeholder="Auto-filled"
                className={`mt-1 w-full rounded-2xl border bg-[var(--bg-input)] px-3 py-2.5 text-primary placeholder-slate-500 focus:outline-none focus:ring-1 ${
                  fieldErrors.longitude ? 'border-amber-500 focus:border-amber-500 focus:ring-amber-500' : 'border-white/10 focus:border-accent-500 focus:ring-accent-500'
                }`}
              />
              {fieldErrors.longitude && (
                <p className="mt-1 text-xs text-amber-400">{fieldErrors.longitude}</p>
              )}
            </div>
          </div>
          </details>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500">Photos {editSpot ? '(optional)' : '*'}</label>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {editSpot
              ? 'Add one or more shots; you can return and add more later.'
              : 'Add at least one photo of the spot. You can add more later.'}
          </p>
          <SpotPhotoEditor images={images} setImages={setImages}
            uploaderName={(currentUserProfile?.display_name || currentUserProfile?.displayName || '').trim() || 'SnapMap user'}
            onError={setPhotoError} onBusyChange={setPhotoLoading} disabled={submitting} />
          {photoError && <p role="alert" className="mt-2 text-xs text-red-400">{photoError}</p>}
          {!editSpot && images.length > 0 && (
            <p className="mt-2 rounded-xl bg-amber-400/10 px-3 py-2 text-xs font-semibold text-amber-300">
              Heads up: the autosaved draft keeps your text only — photos are not saved in the draft. If you leave before publishing, you'll need to re-add them.
            </p>
          )}
        </div>
        <button type="button" onClick={() => setShowDetails((open) => !open)} aria-expanded={showDetails} className="surface-card flex w-full items-center justify-between rounded-[1.35rem] px-4 py-3.5 text-left">
          <span>
            <span className="block text-sm font-extrabold text-primary">Step 3 — Access + light notes</span>
            <span className="mt-0.5 block text-xs text-slate-500">Parking, access, best time, crowds, tags, and links</span>
          </span>
          <ChevronDown className={`h-5 w-5 text-accent-400 transition ${showDetails ? 'rotate-180' : ''}`} />
        </button>
        {showDetails && <>
        <div>
          <label className="block text-xs font-medium text-slate-500">Parking (optional)</label>
          <input
            type="text"
            value={parking}
            onChange={(e) => setParking(e.target.value)}
            placeholder="e.g. Street, free · Lot nearby"
            className="mt-1 w-full rounded-2xl border border-white/10 bg-[var(--bg-input)] px-3 py-2.5 text-primary placeholder-slate-500 focus:border-accent-500 focus:outline-none focus:ring-1 focus:ring-accent-500"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500">How to access (optional)</label>
          <p className="mt-0.5 text-[11px] text-slate-500">Dirt road, 4WD, gate code, etc.</p>
          <input
            type="text"
            value={howToAccess}
            onChange={(e) => setHowToAccess(e.target.value)}
            placeholder="e.g. Dirt road 2 mi from Hwy 1; 4WD recommended"
            className="mt-1 w-full rounded-2xl border border-white/10 bg-[var(--bg-input)] px-3 py-2.5 text-primary placeholder-slate-500 focus:border-accent-500 focus:outline-none focus:ring-1 focus:ring-accent-500"
          />
        </div>
        <div className="surface-card rounded-[1.5rem] p-4">
          <p className="eyebrow">Access intel</p>
          <p className="mt-1 text-[11px] text-slate-500">Gate hours and surface save the next photographer a wasted drive. All optional.</p>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <label className="block"><span className="block text-xs font-medium text-slate-500">Gate opens</span>
              <input type="time" value={gateOpens} onChange={(e) => setGateOpens(e.target.value)} className="mt-1 w-full rounded-2xl border border-white/10 bg-[var(--bg-input)] px-3 py-2.5 text-sm text-primary focus:border-accent-500 focus:outline-none" /></label>
            <label className="block"><span className="block text-xs font-medium text-slate-500">Gate closes</span>
              <input type="time" value={gateCloses} onChange={(e) => setGateCloses(e.target.value)} className="mt-1 w-full rounded-2xl border border-white/10 bg-[var(--bg-input)] px-3 py-2.5 text-sm text-primary focus:border-accent-500 focus:outline-none" /></label>
            <IntelSelect label="Parking type" value={parkingType} onChange={setParkingType} options={PARKING_TYPES} />
            <IntelSelect label="Surface" value={surface} onChange={setSurface} options={SURFACE_TYPES} />
            <label className="block col-span-2"><span className="block text-xs font-medium text-slate-500">Access last verified</span>
              <input type="date" value={accessVerifiedAt} onChange={(e) => setAccessVerifiedAt(e.target.value)} className="mt-1 w-full rounded-2xl border border-white/10 bg-[var(--bg-input)] px-3 py-2.5 text-sm text-primary focus:border-accent-500 focus:outline-none" /></label>
          </div>
          <p className="eyebrow mt-5">Car fit</p>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <IntelSelect label="Rollers" value={rollerSuitability} onChange={setRollerSuitability} options={ROLLER_OPTIONS} />
            <IntelSelect label="Backdrop" value={backdropType} onChange={setBackdropType} options={BACKDROP_TYPES} />
            <IntelSelect label="Turnaround" value={turnaround} onChange={setTurnaround} options={TURNAROUND_OPTIONS} />
            <IntelSelect label="Night lighting" value={nightLighting} onChange={setNightLighting} options={NIGHT_LIGHTING_OPTIONS} />
          </div>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500">Added by</label>
          {currentUserProfile?.username ? (
            <>
              <p className="mt-0.5 text-[11px] text-slate-500">This spot will show as added by your profile.</p>
              <div className="mt-1 flex items-center gap-3 rounded-2xl border border-white/10 bg-[var(--bg-input)] px-3 py-2">
                <div className="h-8 w-8 shrink-0 overflow-hidden rounded-full bg-accent-500/20">
                  {currentUserProfile?.avatar_url ? (
                    <img src={currentUserProfile.avatar_url} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-accent-400"><User className="h-4 w-4" /></div>
                  )}
                </div>
                <span className="text-sm font-medium text-primary">
                  {(currentUserProfile.display_name || currentUserProfile.displayName || '').trim() || 'SnapMap user'}
                </span>
              </div>
            </>
          ) : (
            <p className="mt-1 rounded-2xl border border-white/10 bg-[var(--bg-input)] px-3 py-2.5 text-xs text-slate-500">
              Sign in to publish this spot under your display name. Signed-out spots are not published.
            </p>
          )}
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500">Best time (optional)</label>
          <p className="mt-0.5 text-[11px] text-slate-500">Exact sunrise/golden/blue hour shown on spot page.</p>
          <input
            type="text"
            value={bestTime}
            onChange={(e) => setBestTime(e.target.value)}
            placeholder="e.g. Morning & evening, Sunset"
            className="mt-1 w-full rounded-2xl border border-white/10 bg-[var(--bg-input)] px-3 py-2.5 text-primary placeholder-slate-500 focus:border-accent-500 focus:outline-none focus:ring-1 focus:ring-accent-500"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500">Crowd level (optional)</label>
          <div className="mt-1 flex gap-2">
            {['quiet', 'moderate', 'busy'].map((level) => (
              <button
                key={level}
                type="button"
                onClick={() => setCrowdLevel(crowdLevel === level ? '' : level)}
                className={`flex-1 rounded-2xl border py-2 text-xs font-medium capitalize transition ${
                  crowdLevel === level
                    ? 'border-accent-500 bg-accent-500/20 text-accent-400'
                    : 'border-white/10 bg-[var(--bg-input)] text-slate-400 hover:bg-white/5'
                }`}
              >
                {level}
              </button>
            ))}
          </div>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500">Tags (comma-separated)</label>
          <input
            type="text"
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            placeholder="automotive, urban, sunset"
            className="mt-1 w-full rounded-2xl border border-white/10 bg-[var(--bg-input)] px-3 py-2.5 text-primary placeholder-slate-500 focus:border-accent-500 focus:outline-none focus:ring-1 focus:ring-accent-500"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500">Link (optional)</label>
          <p className="mt-0.5 text-[11px] text-slate-500">Webcam, permit page, blog, etc.</p>
          <input
            type="url"
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            placeholder="https://…"
            className="mt-1 w-full rounded-2xl border border-white/10 bg-[var(--bg-input)] px-3 py-2.5 text-primary placeholder-slate-500 focus:border-accent-500 focus:outline-none focus:ring-1 focus:ring-accent-500"
          />
          <input
            type="text"
            value={linkLabel}
            onChange={(e) => setLinkLabel(e.target.value)}
            placeholder="Link label (e.g. Webcam, More info)"
            className="mt-1.5 w-full rounded-2xl border border-white/10 bg-[var(--bg-input)] px-3 py-2.5 text-sm text-primary placeholder-slate-500 focus:border-accent-500 focus:outline-none focus:ring-1 focus:ring-accent-500"
          />
        </div>
        </>}
        <button
          type="submit"
          disabled={submitting || addressSearching || photoLoading}
          className="primary-button w-full py-4 text-sm disabled:pointer-events-none disabled:opacity-60"
        >
          {submitting ? (editSpot ? 'Saving…' : 'Adding…') : photoLoading ? 'Preparing photos…' : addressSearching ? 'Finding address…' : editSpot ? 'Save changes' : 'Add spot'}
        </button>
        {editSpot && saveFeedback === 'success' && (
          <p className="mt-2 text-center text-sm text-accent-400" role="status">
            Successfully saved.
          </p>
        )}
        {saveFeedback === 'error' && (
          <p className="mt-2 text-center text-sm text-amber-400" role="alert">
            {saveError || 'Failed to save. Check connection and try again.'}
          </p>
        )}
      </form>
    </div>
  );
}
