import { supabase, hasSupabase } from './supabase';
import { uploadSpotImages, removeSpotImageFiles, spotImageStoragePaths } from './spotPhotos';

const DEFAULT_IMAGE_URI = 'https://images.unsplash.com/photo-1501594907352-04cda38ebc29?w=800&q=80';

// Keep this list explicit. In particular, do not fetch the legacy image_uri
// column: its first image is already present in images, and older records may
// contain a large base64 copy in both columns.
const LEGACY_SPOT_SELECT = `
  id, name, description, address, parking, how_to_access, latitude, longitude,
  best_time, crowd_level, score, tags, images, photo_by, link_url, link_label,
  created_at, created_by, created_by_display_name, last_edited_by, owner_id
`;
// Phase 3 structured access / car-fit columns. Until Ryan runs
// supabase/migrations/20261213045200_spot_access_carfit.sql these columns
// do not exist, so reads/writes fall back to the legacy shape instead of
// breaking (see isMissingAccessColumns).
const ACCESS_COLUMNS = 'gate_opens, gate_closes, parking_type, surface, access_verified_at, roller_suitability, backdrop_type, turnaround, night_lighting';
const COMMUNITY_SPOT_SELECT = `${LEGACY_SPOT_SELECT}, ${ACCESS_COLUMNS}`;

function isMissingAccessColumns(error) {
  const text = `${error?.code || ''} ${error?.message || ''}`;
  return /42703|PGRST204|gate_opens|gate_closes|parking_type|access_verified_at|roller_suitability|backdrop_type|turnaround|night_lighting|surface/.test(text)
    && /column|schema cache|does not exist/i.test(text);
}

// Map camelCase spot fields -> Phase 3 columns, only when set.
function accessRowFields(spot) {
  const out = {};
  const map = {
    gateOpens: 'gate_opens', gateCloses: 'gate_closes', parkingType: 'parking_type',
    surface: 'surface', accessVerifiedAt: 'access_verified_at',
    rollerSuitability: 'roller_suitability', backdropType: 'backdrop_type',
    turnaround: 'turnaround', nightLighting: 'night_lighting',
  };
  for (const [camel, col] of Object.entries(map)) {
    const v = spot?.[camel];
    if (v !== undefined) out[col] = v === '' ? null : v;
  }
  return out;
}

function parseArray(value) {
  if (Array.isArray(value)) return value;
  if (value == null || value === '') return [];
  if (typeof value !== 'string') return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    console.warn('SnapMap: ignored malformed legacy array field', error);
    return [];
  }
}

function normalizeImageList(row) {
  const uploader = String(row?.created_by_display_name || '').trim();
  const legacyPhotoBy = String(row?.photo_by || '').trim() || 'Unknown';
  const parsed = parseArray(row?.images)
    .map((image) => {
      if (typeof image === 'string') {
        const uri = image.trim();
        return uri ? { uri, photoBy: legacyPhotoBy, uploadedBy: uploader || undefined } : null;
      }
      if (!image || typeof image !== 'object') return null;
      const uri = String(image.uri || image.url || '').trim();
      if (!uri) return null;
      return {
        ...image,
        uri,
        photoBy: String(image.photoBy || image.photo_by || legacyPhotoBy).trim() || 'Unknown',
        ...(image.uploadedBy || uploader ? { uploadedBy: String(image.uploadedBy || uploader).trim() } : {}),
      };
    })
    .filter(Boolean);

  if (parsed.length) return parsed;

  const legacyUri = String(row?.image_uri || '').trim();
  if (!legacyUri) return [];
  return [{
    uri: legacyUri,
    photoBy: legacyPhotoBy,
    ...(uploader ? { uploadedBy: uploader } : {}),
  }];
}

function rowToSpot(row) {
  if (!row) return null;
  const images = normalizeImageList(row);
  return {
    id: row.id,
    name: row.name ?? '',
    description: row.description ?? '',
    address: row.address ?? '',
    parking: row.parking ?? '',
    howToAccess: row.how_to_access ?? '',
    latitude: row.latitude,
    longitude: row.longitude,
    bestTime: row.best_time ?? '',
    crowdLevel: row.crowd_level ?? '',
    score: row.score ?? 0,
    tags: parseArray(row.tags),
    images,
    // Keep legacy fields available because several UI helpers intentionally support
    // records created before the images JSON column existed.
    imageUri: String(row.image_uri || images[0]?.uri || '').trim(),
    photoBy: String(row.photo_by || images[0]?.photoBy || '').trim(),
    linkUrl: row.link_url ?? '',
    linkLabel: row.link_label ?? 'More info',
    createdAt: row.created_at,
    createdBy: row.created_by ?? '',
    createdByDisplayName: row.created_by_display_name ?? '',
    lastEditedBy: row.last_edited_by ?? '',
    ownerId: row.owner_id ?? null,
    gateOpens: row.gate_opens ?? '',
    gateCloses: row.gate_closes ?? '',
    parkingType: row.parking_type ?? '',
    surface: row.surface ?? '',
    accessVerifiedAt: row.access_verified_at ?? '',
    rollerSuitability: row.roller_suitability ?? '',
    backdropType: row.backdrop_type ?? '',
    turnaround: row.turnaround ?? '',
    nightLighting: row.night_lighting ?? '',
  };
}

export const COMMUNITY_SPOTS_PAGE_SIZE = 100;

export async function fetchCommunitySpots(options = {}) {
  if (!hasSupabase) return [];
  const { limit = COMMUNITY_SPOTS_PAGE_SIZE, offset = 0, bounds = null } = options;
  const buildQuery = (select) => {
    let q = supabase.from('spots').select(select).order('created_at', { ascending: false });
  // Viewport-bounded query for the map: only spots inside the visible area.
    if (bounds) {
      const { minLat, maxLat, minLng, maxLng } = bounds;
      if ([minLat, maxLat, minLng, maxLng].every((v) => Number.isFinite(Number(v)))) {
        q = q
          .gte('latitude', Number(minLat))
          .lte('latitude', Number(maxLat))
          .gte('longitude', Number(minLng))
          .lte('longitude', Number(maxLng));
      }
    }
    return q;
  };
  // Bound the payload: never fetch the whole table in one go. Callers page
  // with .range() via offset/limit when they need more than one page.
  const pageSize = Math.max(1, Math.min(Number(limit) || COMMUNITY_SPOTS_PAGE_SIZE, 1000));
  const start = Math.max(0, Number(offset) || 0);
  let { data, error } = await buildQuery(COMMUNITY_SPOT_SELECT).range(start, start + pageSize - 1);
  if (error && isMissingAccessColumns(error)) {
    // Phase 3 migration not run yet — legacy columns only.
    ({ data, error } = await buildQuery(LEGACY_SPOT_SELECT).range(start, start + pageSize - 1));
  }
  if (error) {
    console.warn('SnapMap: fetch community spots failed', error);
    return [];
  }
  return (data || []).map(rowToSpot).filter(Boolean);
}

export async function insertCommunitySpot(spot) {
  if (!hasSupabase) return { spot: null, error: 'Supabase not configured (missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY)' };
  let uploadedPaths = [];
  let imageList;
  try {
    ({ images: imageList, uploadedPaths } = await uploadSpotImages(spot.images));
  } catch (error) {
    console.warn('SnapMap: spot photo upload failed', error);
    return { spot: null, error: error.message || 'Spot photos could not be uploaded.' };
  }
  const firstImage = imageList.length ? imageList[0] : null;
  const rawUri = typeof firstImage === 'string' ? firstImage : (firstImage?.uri ?? firstImage?.url ?? '');
  const firstUri = typeof rawUri === 'string' ? rawUri.trim() : '';
  const imageUriValue = firstUri.length > 0 ? firstUri : DEFAULT_IMAGE_URI;
  const photoBy = typeof firstImage === 'object' && firstImage?.photoBy ? String(firstImage.photoBy).trim() : 'Unknown';
  const row = {
    name: spot.name,
    description: spot.description ?? '',
    address: spot.address ?? '',
    parking: spot.parking ?? '',
    how_to_access: spot.howToAccess ?? '',
    latitude: spot.latitude,
    longitude: spot.longitude,
    best_time: spot.bestTime ?? '',
    crowd_level: spot.crowdLevel ?? '',
    score: spot.score ?? 0,
    tags: Array.isArray(spot.tags) ? spot.tags : [],
    images: imageList,
    photo_by: photoBy || 'Unknown',
    link_url: spot.linkUrl ?? '',
    link_label: spot.linkLabel ?? 'More info',
    created_by: ((spot.createdBy ?? '').trim().slice(0, 100)) || '',
    created_by_display_name: ((spot.createdByDisplayName ?? '').trim().slice(0, 200)) || '',
  };
  row.image_uri = String(imageUriValue || DEFAULT_IMAGE_URI);
  const accessFields = accessRowFields(spot);
  let { data, error } = await supabase.from('spots').insert({ ...row, ...accessFields }).select().single();
  let warning = null;
  if (error && Object.keys(accessFields).length && isMissingAccessColumns(error)) {
    // Migration not run: publish the spot, warn that access intel was dropped.
    ({ data, error } = await supabase.from('spots').insert(row).select().single());
    if (!error) warning = 'Spot published, but access/car-fit details were not saved — the Phase 3 database update has not been run yet.';
  }
  if (error) {
    console.warn('SnapMap: insert spot failed', error);
    await removeSpotImageFiles(uploadedPaths);
    return { spot: null, error: error.message || String(error) };
  }
  return { spot: rowToSpot(data), error: null, warning };
}

// Minimal UUID check: spot id from Supabase is uuid; local-only spots use 'user-*'
function isLikelyUuid(id) {
  if (id == null || typeof id !== 'string') return false;
  if (String(id).startsWith('user-')) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(id).trim());
}

let lastUpdateError = '';
let lastUploadedImages = null;
export function getLastSpotUpdateError() { return lastUpdateError; }
// Image records as actually stored (Storage URLs) after the last update,
// so callers can replace inline data URLs in local state.
export function getLastSpotUploadedImages() { return lastUploadedImages; }

export async function updateCommunitySpot(id, updates) {
  lastUpdateError = '';
  lastUploadedImages = null;
  if (!hasSupabase) return false;
  const spotId = id != null ? String(id).trim() : '';
  if (!spotId || !isLikelyUuid(spotId)) {
    console.warn('SnapMap: update spot skipped — id is not a cloud UUID', { id: spotId || id });
    return false;
  }
  const payload = {};
  // Immutable (enforced by DB trigger): created_by, created_at only.
  if (updates.name != null) payload.name = updates.name;
  if (updates.description != null) payload.description = updates.description;
  if (updates.address != null) payload.address = updates.address;
  if (updates.latitude != null && Number.isFinite(Number(updates.latitude))) payload.latitude = Number(updates.latitude);
  if (updates.longitude != null && Number.isFinite(Number(updates.longitude))) payload.longitude = Number(updates.longitude);
  if (updates.parking != null) payload.parking = updates.parking;
  if (updates.howToAccess != null) payload.how_to_access = updates.howToAccess;
  if (updates.bestTime != null) payload.best_time = updates.bestTime;
  if (updates.crowdLevel != null) payload.crowd_level = updates.crowdLevel;
  if (updates.score != null) payload.score = updates.score;
  if (updates.tags != null) payload.tags = Array.isArray(updates.tags) ? updates.tags : [];
  let uploadedPaths = [];
  if (updates.images != null) {
    let images;
    try {
      ({ images, uploadedPaths } = await uploadSpotImages(updates.images));
      lastUploadedImages = images;
    } catch (error) {
      console.warn('SnapMap: spot photo upload failed', error);
      lastUpdateError = error.message || 'Spot photos could not be uploaded.';
      return false;
    }
    payload.images = images;
    const first = images[0];
    const firstUri = String(typeof first === 'string' ? first : (first?.uri || first?.url || '')).trim();
    const firstPhotoBy = String(typeof first === 'object' ? (first?.photoBy || first?.photo_by || '') : '').trim();
    // Keep the old columns synchronized so older clients and legacy fallback logic
    // continue to show the current primary photo.
    payload.image_uri = firstUri || DEFAULT_IMAGE_URI;
    payload.photo_by = firstPhotoBy || 'Unknown';
  }
  Object.assign(payload, accessRowFields(updates));
  if (updates.linkUrl != null) payload.link_url = updates.linkUrl;
  if (updates.linkLabel != null) payload.link_label = updates.linkLabel;
  if (updates.lastEditedBy !== undefined) payload.last_edited_by = (updates.lastEditedBy ?? '').toString().trim().slice(0, 100);
  if (Object.keys(payload).length === 0) return true;
  let { data, error } = await supabase
    .from('spots')
    .update(payload)
    .eq('id', spotId)
    .select('id')
    .single();
  if (error && isMissingAccessColumns(error)) {
    const legacyPayload = { ...payload };
    for (const col of ACCESS_COLUMNS.split(', ')) delete legacyPayload[col];
    if (Object.keys(legacyPayload).length) {
      ({ data, error } = await supabase.from('spots').update(legacyPayload).eq('id', spotId).select('id').single());
      if (!error) lastUpdateError = 'Saved, but access/car-fit details were not stored — the Phase 3 database update has not been run yet.';
    } else {
      // Only access fields changed and columns don't exist yet.
      lastUpdateError = 'Access/car-fit details were not stored — the Phase 3 database update has not been run yet.';
      await removeSpotImageFiles(uploadedPaths);
      return false;
    }
  }
  if (error) {
    console.warn('SnapMap: update spot failed', { id: spotId, error: error.message, code: error.code });
    lastUpdateError = error.message || 'Could not save this spot.';
    await removeSpotImageFiles(uploadedPaths);
    return false;
  }
  if (!data) {
    console.warn('SnapMap: update spot — no row updated', { id: spotId });
    lastUpdateError = 'This spot could not be found to update. It may have been deleted.';
    await removeSpotImageFiles(uploadedPaths);
    return false;
  }
  return true;
}

export async function deleteCommunitySpot(id) {
  if (!hasSupabase || !isLikelyUuid(String(id || ''))) return false;
  const { data: existing } = await supabase.from('spots').select('images').eq('id', id).maybeSingle();
  const paths = spotImageStoragePaths(parseArray(existing?.images));
  const { error } = await supabase.from('spots').delete().eq('id', id);
  if (error) {
    console.warn('SnapMap: delete spot failed', error);
    return false;
  }
  await removeSpotImageFiles(paths);
  return true;
}

export async function insertSpotReport(spotId, reportType = 'wrong_location', note = '') {
  if (!hasSupabase) return { ok: false, error: 'Supabase not configured' };
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Sign in to report a location' };
  const { error } = await supabase.from('spot_reports').insert({
    spot_id: spotId,
    reporter_id: user.id,
    report_type: reportType,
    note: (note || '').trim().slice(0, 500),
  });
  if (error) {
    console.warn('SnapMap: insert spot report failed', error);
    return { ok: false, error: error.message };
  }
  return { ok: true };
}

export async function fetchSpotNotes(spotId) {
  if (!hasSupabase) return [];
  const { data, error } = await supabase
    .from('spot_notes')
    .select('id, body, created_at, user_id, parent_id, profile:profiles!spot_notes_user_id_fkey(id, username, display_name, avatar_url)')
    .eq('spot_id', spotId)
    .order('created_at', { ascending: true });
  if (error) {
    console.warn('SnapMap: fetch spot notes failed', error);
    return [];
  }
  return (data || []).map((row) => ({
    id: row.id,
    body: row.body ?? '',
    createdAt: row.created_at,
    userId: row.user_id ?? null,
    parentId: row.parent_id ?? null,
    profile: row.profile ?? null,
  }));
}

export async function insertSpotNote(spotId, body, parentId = null) {
  if (!hasSupabase) return { note: null, error: 'Supabase not configured' };
  const trimmed = (body || '').trim().slice(0, 1000);
  if (!trimmed) return { note: null, error: 'Empty note' };
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { note: null, error: 'Sign in to comment' };
  const { data, error } = await supabase
    .from('spot_notes')
    .insert({ spot_id: spotId, body: trimmed, user_id: user.id, parent_id: parentId || null })
    .select('id, body, created_at, user_id, parent_id, profile:profiles!spot_notes_user_id_fkey(id, username, display_name, avatar_url)')
    .single();
  if (error) {
    console.warn('SnapMap: insert spot note failed', error);
    return { note: null, error: error.message };
  }
  return {
    note: { id: data.id, body: data.body, createdAt: data.created_at, userId: data.user_id, parentId: data.parent_id, profile: data.profile ?? null },
    error: null,
  };
}

export async function deleteSpotNote(noteId) {
  if (!hasSupabase || !noteId) return false;
  const { error } = await supabase.from('spot_notes').delete().eq('id', noteId);
  if (error) console.warn('SnapMap: delete spot comment failed', error);
  return !error;
}
