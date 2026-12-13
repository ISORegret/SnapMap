import { supabase, hasSupabase } from './supabase';

export const SPOT_IMAGES_BUCKET = 'spot-images';
export const SPOT_IMAGES_MIGRATION = '20261212213000_spot_images_storage.sql';

function isDataUrl(value) {
  return typeof value === 'string' && value.startsWith('data:image/');
}

async function dataUrlToBlob(dataUrl) {
  const response = await fetch(dataUrl);
  if (!response.ok) throw new Error('A spot photo could not be prepared for upload.');
  return response.blob();
}

function extensionFor(blob) {
  if (blob.type === 'image/png') return 'png';
  if (blob.type === 'image/webp') return 'webp';
  return 'jpg';
}

async function uploadOne(userId, dataUrl, suffix, uploadedPaths) {
  const blob = await dataUrlToBlob(dataUrl);
  const path = `${userId}/${crypto.randomUUID()}-${suffix}.${extensionFor(blob)}`;
  const { error } = await supabase.storage.from(SPOT_IMAGES_BUCKET).upload(path, blob, {
    contentType: blob.type || 'image/jpeg',
    cacheControl: '31536000',
    upsert: false,
  });
  if (error) {
    const missingBucket = /bucket|not found/i.test(error.message || '');
    throw new Error(missingBucket
      ? `Spot photo storage is not set up yet. Run Supabase migration ${SPOT_IMAGES_MIGRATION}, then try again. Your spot was not published.`
      : (error.message || 'A spot photo could not be uploaded.'));
  }
  uploadedPaths.push(path);
  const { data: { publicUrl } } = supabase.storage.from(SPOT_IMAGES_BUCKET).getPublicUrl(path);
  return { publicUrl, path };
}

/**
 * Upload any inline (base64 data URL) spot photos to Supabase Storage and
 * return image records whose uri/thumbnail are public URLs. Records that
 * already point at http(s) URLs — including every legacy base64 record's
 * untouched neighbours and the default stock photo — pass through, except
 * legacy base64 records, which are migrated on this save. On failure every
 * file uploaded by this call is removed and an Error with a user-facing
 * message is thrown; callers must not fall back to storing base64.
 */
export async function uploadSpotImages(images) {
  const list = Array.isArray(images) ? images.filter(Boolean) : [];
  const needsUpload = list.some((img) => isDataUrl(img?.uri) || isDataUrl(img?.thumbnail));
  if (!needsUpload) return { images: list, uploadedPaths: [] };
  if (!hasSupabase) throw new Error('Supabase is not configured, so spot photos cannot be uploaded.');

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Sign in to upload spot photos.');

  const uploadedPaths = [];
  try {
    const next = [];
    for (const img of list) {
      const record = { ...img };
      if (isDataUrl(record.uri)) {
        const { publicUrl, path } = await uploadOne(user.id, record.uri, 'full', uploadedPaths);
        record.uri = publicUrl;
        record.storagePath = path;
      }
      if (isDataUrl(record.thumbnail)) {
        const { publicUrl, path } = await uploadOne(user.id, record.thumbnail, 'thumb', uploadedPaths);
        record.thumbnail = publicUrl;
        record.thumbnailPath = path;
      }
      next.push(record);
    }
    return { images: next, uploadedPaths };
  } catch (error) {
    if (uploadedPaths.length) {
      await supabase.storage.from(SPOT_IMAGES_BUCKET).remove(uploadedPaths).catch(() => {});
    }
    throw error;
  }
}

export async function removeSpotImageFiles(paths) {
  const clean = [...new Set((paths || []).filter((p) => typeof p === 'string' && p.trim()))];
  if (!hasSupabase || !clean.length) return;
  await supabase.storage.from(SPOT_IMAGES_BUCKET).remove(clean).catch(() => {});
}

export function spotImageStoragePaths(images) {
  return (Array.isArray(images) ? images : [])
    .flatMap((img) => [img?.storagePath, img?.thumbnailPath])
    .filter(Boolean);
}
