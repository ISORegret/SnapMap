import React, { useState, useEffect, useCallback, lazy, Suspense } from 'react';
import { Routes, Route, NavLink, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { Map as MapIcon, Compass, Plus, Heart, User, WifiOff, Lock } from 'lucide-react';
import {
  loadUserSpots,
  saveUserSpots,
  loadFavorites,
  saveFavorites,
  loadCollections,
  saveCollections,
  loadSyncCode,
  saveSyncCode,
  addSpotToCollection,
  removeSpotFromCollection,
  createCollection as createCollectionInStore,
  deleteCollection as deleteCollectionInStore,
  reorderCollectionSpots as reorderCollectionSpotsInStore,
} from './data/spotStore';
import { fetchCommunitySpots, insertCommunitySpot, updateCommunitySpot, deleteCommunitySpot, getLastSpotUpdateError, getLastSpotUploadedImages } from './api/spots';
import { fetchFavorites as fetchFavoritesApi, addFavorite as addFavoriteApi, removeFavorite as removeFavoriteApi } from './api/favorites';
import { getProfileById, createProfile } from './api/profiles';
import { supabase, hasSupabase } from './api/supabase';
import { getCurrentPosition } from './utils/geo';
import MapPage from './pages/Map';
const Explore = lazy(() => import('./pages/Explore'));
const Add = lazy(() => import('./pages/Add'));
const Saved = lazy(() => import('./pages/Saved'));
const SpotDetail = lazy(() => import('./pages/SpotDetail'));
const Profile = lazy(() => import('./pages/Profile'));
const About = lazy(() => import('./pages/About'));
const Privacy = lazy(() => import('./pages/Privacy'));
const SignIn = lazy(() => import('./pages/SignIn'));
const ChangePassword = lazy(() => import('./pages/ChangePassword'));
const Settings = lazy(() => import('./pages/Settings'));
const Notifications = lazy(() => import('./pages/Notifications'));
const Admin = lazy(() => import('./pages/Admin'));
const EventDetail = lazy(() => import('./pages/EventDetail'));
const RoutePlanner = lazy(() => import('./pages/RoutePlanner'));
const Messages = lazy(() => import('./pages/Messages'));
const MySubmissions = lazy(() => import('./pages/MySubmissions'));
const PhotoChallenge = lazy(() => import('./pages/PhotoChallenge'));
import InstallPrompt from './components/InstallPrompt';
import Tutorial from './components/Tutorial';
import ToastHost from './components/ToastHost';
import DiagnosticsTracker from './components/DiagnosticsTracker';
import { hapticLight } from './utils/haptics';
import { checkUpdateAvailable } from './utils/version';
import { getUnreadNotificationCount, subscribeToNotifications } from './api/notifications';
import { claimDueEventReminders, showBrowserEventReminder } from './api/eventReminders';
import { getUnreadMessageCount, subscribeToMessages } from './api/messages';

function RouteScrollReset() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [pathname]);
  return null;
}

// /profile used to be a separate Account page that only redirected. Inlined here
// so the route goes straight to the profile / sign-in logic.
function ProfileRoute({ currentUser, currentUserProfile }) {
  const navigate = useNavigate();

  useEffect(() => {
    if (currentUser && currentUserProfile?.username) {
      navigate(`/user/${currentUserProfile.username}`, { replace: true });
    }
  }, [currentUser, currentUserProfile?.username, navigate]);

  if (currentUser && !currentUserProfile?.username) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center px-4">
        <p className="text-slate-500">Loading profile…</p>
      </div>
    );
  }

  if (!currentUser) {
    return <SignIn currentUser={currentUser} />;
  }

  return null;
}

export default function App() {
  const [userSpots, setUserSpots] = useState([]);
  const [communitySpots, setCommunitySpots] = useState([]);
  const [communitySpotsLoading, setCommunitySpotsLoading] = useState(true);
  const [favoriteIds, setFavoriteIds] = useState([]);
  const [collections, setCollections] = useState([]);
  const [syncCode, setSyncCodeState] = useState('');
  const [currentUser, setCurrentUser] = useState(null);
  const [currentUserProfile, setCurrentUserProfile] = useState(null);
  const [authReady, setAuthReady] = useState(!hasSupabase);
  const [ready, setReady] = useState(false);
  // Set once the first paint is done so non-map work can be deferred off startup.
  const [deferredReady, setDeferredReady] = useState(false);
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  // Dark-only (Phase 1): the light theme was a partial skin. Any stored
  // 'light' preference is ignored and cleared below.
  const theme = 'dark';
  const [units, setUnitsState] = useState(() =>
    typeof localStorage !== 'undefined' ? (localStorage.getItem('snapmap_units') || 'mi') : 'mi'
  );
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [userPosition, setUserPosition] = useState(null);
  const [toast, setToast] = useState(null);
  const [syncStatus, setSyncStatus] = useState(isOnline ? 'saved' : 'offline');
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [tutorialDone, setTutorialDone] = useState(() => {
    try {
      return localStorage.getItem('snapmap_tutorial_done') === '1';
    } catch {
      return true;
    }
  });
  const [unreadMessages, setUnreadMessages] = useState(0);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const appVersion = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.0';
  const showToast = useCallback((message, options = {}) => {
    setToast({ id: Date.now(), message, ...options });
  }, []);
  const dismissToast = useCallback(() => setToast(null), []);
  const refreshUnreadMessages = useCallback(() => getUnreadMessageCount().then(setUnreadMessages), []);

  const requestPosition = useCallback(async () => {
    const pos = await getCurrentPosition();
    if (pos) setUserPosition(pos);
    return pos;
  }, []);

  const setTheme = useCallback(() => {
    if (typeof localStorage !== 'undefined') localStorage.removeItem('snapmap_theme');
    document.documentElement.setAttribute('data-theme', 'dark');
  }, []);

  useEffect(() => { setTheme(); }, [setTheme]);

  const setUnits = useCallback((next) => {
    const value = next === 'km' ? 'km' : 'mi';
    setUnitsState(value);
    if (typeof localStorage !== 'undefined') localStorage.setItem('snapmap_units', value);
  }, []);

  useEffect(() => {
    const onOnline = () => { setIsOnline(true); setSyncStatus('saved'); };
    const onOffline = () => { setIsOnline(false); setSyncStatus('offline'); };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    setUserSpots(loadUserSpots());
    setFavoriteIds(loadFavorites());
    setCollections(loadCollections());
    setSyncCodeState(loadSyncCode());
    setReady(true);
  }, []);

  // Defer non-critical subscriptions until after first paint (idle callback,
  // or 2s at the latest) so startup stays focused on the map + spots.
  useEffect(() => {
    let done = false;
    const markReady = () => { if (!done) { done = true; setDeferredReady(true); } };
    let idleId;
    let timeoutId;
    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
      idleId = window.requestIdleCallback(markReady, { timeout: 2000 });
    }
    timeoutId = setTimeout(markReady, 2000);
    return () => {
      done = true;
      if (idleId != null && typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(idleId);
      clearTimeout(timeoutId);
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    const splash = document.getElementById('splash');
    if (!splash) return;
    let removeId;
    const hideId = setTimeout(() => {
      splash.classList.add('hidden');
      removeId = setTimeout(() => splash.remove(), 450);
    }, 500);
    return () => {
      clearTimeout(hideId);
      clearTimeout(removeId);
    };
  }, [ready]);

  useEffect(() => {
    if (!hasSupabase || !supabase) return;
    supabase.auth.getSession().then(({ data: { session } }) => {
      setCurrentUser(session?.user ?? null);
    }).finally(() => setAuthReady(true));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      setCurrentUser(session?.user ?? null);
      setAuthReady(true);
      if (event === 'PASSWORD_RECOVERY') navigate('/signin?recovery=1', { replace: true });
    });
    return () => subscription.unsubscribe();
  }, [navigate]);

  // Web auth callbacks are handled once by supabase-js (detectSessionInUrl). The
  // native custom scheme still needs to hand its tokens into the web client.
  // Native app: when opened via magic link (snapmap://auth/callback#access_token=...), exchange for session
  useEffect(() => {
    if (!hasSupabase || !supabase) return;
    const setSessionFromUrl = (url) => {
      if (!url || !url.includes('access_token')) return;
      const hashStart = url.indexOf('#');
      const fragment = hashStart >= 0 ? url.slice(hashStart + 1) : '';
      const qIndex = fragment.indexOf('?');
      const search = qIndex >= 0 ? fragment.slice(qIndex + 1) : fragment;
      const params = new URLSearchParams(search);
      const access_token = params.get('access_token');
      const refresh_token = params.get('refresh_token');
      const type = params.get('type');
      if (!access_token) return;
      supabase.auth
        .setSession({ access_token, refresh_token: refresh_token || '' })
        .then(() => navigate(type === 'recovery' ? '/signin?recovery=1' : '/', { replace: true }))
        .catch((error) => console.warn('SnapMap: native auth callback failed', error));
    };
    let listener;
    (async () => {
      try {
        const { Capacitor } = await import('@capacitor/core');
        if (!Capacitor.isNativePlatform()) return;
        const { App } = await import('@capacitor/app');
        const { url } = await App.getLaunchUrl();
        if (url) setSessionFromUrl(url);
        listener = await App.addListener('appUrlOpen', (e) => setSessionFromUrl(e.url));
      } catch (_) {}
    })();
    return () => {
      listener?.remove?.();
    };
  }, [hasSupabase, supabase, navigate]);

  useEffect(() => {
    if (!currentUser?.id || !hasSupabase) return;
    let cancelled = false;
    (async () => {
      const existing = await getProfileById(currentUser.id);
      if (cancelled) return;
      if (existing) {
        setCurrentUserProfile(existing);
        return;
      }
      const preferredUsername = (currentUser.email || '').split('@')[0]
        .toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 32) || 'user';
      const result = await createProfile({
        id: currentUser.id,
        username: preferredUsername,
        displayName: preferredUsername,
      });
      if (cancelled) return;
      if (result.ok && result.profile) setCurrentUserProfile(result.profile);
      else {
        setCurrentUserProfile(null);
        console.warn('SnapMap: profile provisioning failed', result.error);
      }
    })();
    return () => { cancelled = true; };
  }, [currentUser?.id, currentUser?.email]);

  useEffect(() => {
    if (!currentUser?.id) setCurrentUserProfile(null);
  }, [currentUser?.id]);

  useEffect(() => {
    if (!deferredReady) return;
    if (!currentUser?.id || !hasSupabase) {
      setUnreadMessages(0);
      return;
    }
    let cancelled = false;
    const refresh = () => getUnreadMessageCount().then((count) => { if (!cancelled) setUnreadMessages(count); });
    refresh();
    const unsubscribe = subscribeToMessages(refresh);
    return () => { cancelled = true; unsubscribe(); };
  }, [currentUser?.id, deferredReady]);

  useEffect(() => {
    if (!deferredReady) return;
    if (!currentUser?.id || !hasSupabase) {
      setUnreadNotifications(0);
      return;
    }
    let cancelled = false;
    const refresh = () => getUnreadNotificationCount().then((count) => {
      if (!cancelled) setUnreadNotifications(count);
    });
    refresh();
    const unsubscribe = subscribeToNotifications(currentUser.id, refresh);
    return () => { cancelled = true; unsubscribe(); };
  }, [currentUser?.id, deferredReady]);

  useEffect(() => {
    if (!deferredReady) return;
    if (!currentUser?.id || !hasSupabase || !isOnline) return;
    let cancelled = false;
    let intervalId;
    const checkReminders = async () => {
      const reminders = await claimDueEventReminders();
      if (cancelled || reminders.length === 0) return;
      reminders.forEach((reminder) => showBrowserEventReminder(reminder));
      const first = reminders[0];
      const when = new Date(first.startsAt).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
      showToast(`${first.title} starts ${when}.`, { duration: 9000, actionLabel: 'View', onAction: () => navigate(`/event/${first.eventId}`) });
      getUnreadNotificationCount().then((count) => { if (!cancelled) setUnreadNotifications(count); });
    };
    const onVisible = () => { if (document.visibilityState === 'visible') checkReminders(); };
    checkReminders();
    intervalId = setInterval(checkReminders, 5 * 60 * 1000);
    document.addEventListener('visibilitychange', onVisible);
    return () => { cancelled = true; clearInterval(intervalId); document.removeEventListener('visibilitychange', onVisible); };
  }, [currentUser?.id, isOnline, navigate, showToast, deferredReady]);

  useEffect(() => {
    if (!ready) return;
    setCommunitySpotsLoading(true);
    fetchCommunitySpots()
      .then(setCommunitySpots)
      .finally(() => setCommunitySpotsLoading(false));
  }, [ready]);

  const refetchCommunitySpots = useCallback(() => {
    if (!isOnline) return Promise.resolve();
    setSyncStatus('syncing');
    setCommunitySpotsLoading(true);
    return fetchCommunitySpots()
      .then((spots) => { setCommunitySpots(spots); setSyncStatus('saved'); })
      .catch((error) => { setSyncStatus('failed'); throw error; })
      .finally(() => setCommunitySpotsLoading(false));
  }, [isOnline]);

  // Refetch community spots when the tab becomes visible again, but only if
  // it was hidden for a while — a quick app switch shouldn't re-download
  // the whole list. 5 minutes is the stale threshold.
  const spotsHiddenAtRef = React.useRef(0);
  useEffect(() => {
    if (!isOnline) return;
    const onVisibilityChange = () => {
      if (typeof document === 'undefined') return;
      if (document.visibilityState === 'hidden') {
        spotsHiddenAtRef.current = Date.now();
      } else if (document.visibilityState === 'visible') {
        const hiddenForMs = Date.now() - (spotsHiddenAtRef.current || 0);
        if (spotsHiddenAtRef.current === 0 || hiddenForMs > 5 * 60 * 1000) refetchCommunitySpots();
        spotsHiddenAtRef.current = 0;
      }
    };
    if (typeof document !== 'undefined' && document.addEventListener) {
      document.addEventListener('visibilitychange', onVisibilityChange);
      return () => document.removeEventListener('visibilitychange', onVisibilityChange);
    }
  }, [isOnline, refetchCommunitySpots]);

  // Supabase Realtime: refetch community spots as soon as any spot is inserted/updated/deleted (sync across devices)
  useEffect(() => {
    if (!isOnline || !ready || !hasSupabase || !supabase) return;
    let debounceTimer = null;
    const channel = supabase
      .channel('spots-changes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'spots' },
        () => {
          // Debounce: a bulk edit fires one event per row, so wait briefly
          // and refetch once instead of once per row.
          if (debounceTimer) clearTimeout(debounceTimer);
          debounceTimer = setTimeout(() => {
            fetchCommunitySpots().then(setCommunitySpots);
          }, 1500);
        }
      )
      .subscribe();
    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      supabase.removeChannel(channel);
    };
  }, [isOnline, ready]);

  useEffect(() => {
    if (!isOnline) return;
    checkUpdateAvailable(appVersion).then(setUpdateAvailable);
  }, [isOnline, appVersion]);

  // When signed in, favorites are tied to account (user_<id>); otherwise use manual sync code
  const effectiveSyncCode = currentUser ? `user_${currentUser.id}` : syncCode;
  const effectiveSyncCodeRef = React.useRef(effectiveSyncCode);
  effectiveSyncCodeRef.current = effectiveSyncCode;

  // When sync code (or user) is set and online, load favorites from Supabase and refetch on visibility
  useEffect(() => {
    if (!ready || !isOnline || !hasSupabase || !effectiveSyncCode) return;
    let cancelled = false;
    // Read local favorites before we overwrite them (for migration)
    const localFavs = currentUser ? loadFavorites() : [];
    const manualCode = syncCode && !String(syncCode).startsWith('user_') ? String(syncCode).trim() : '';
    fetchFavoritesApi(effectiveSyncCode).then(async (ids) => {
      if (cancelled) return;
      // First-time sign-in: migrate local + manual sync code favorites into account if cloud is empty
      if (currentUser && ids.length === 0 && (localFavs.length > 0 || manualCode)) {
        const toMigrate = new Set(localFavs.filter((id) => id && !String(id).startsWith('user-')));
        if (manualCode) {
          const fromCode = await fetchFavoritesApi(manualCode);
          fromCode.forEach((id) => id && toMigrate.add(id));
        }
        for (const spotId of toMigrate) {
          if (cancelled) break;
          await addFavoriteApi(effectiveSyncCode, spotId);
        }
        if (!cancelled) {
          const next = await fetchFavoritesApi(effectiveSyncCode);
          setFavoriteIds(next);
          saveFavorites(next);
          return;
        }
      }
      if (!cancelled) {
        setFavoriteIds(ids);
        saveFavorites(ids);
      }
    });
    return () => { cancelled = true; };
  }, [ready, isOnline, effectiveSyncCode, currentUser?.id, syncCode]);

  const refetchFavorites = useCallback((overrideCode) => {
    const code = overrideCode ?? effectiveSyncCodeRef.current;
    if (!hasSupabase || !code) return Promise.resolve();
    return fetchFavoritesApi(code).then((ids) => {
      setFavoriteIds(ids);
      saveFavorites(ids);
    });
  }, []);

  useEffect(() => {
    if (!isOnline || !effectiveSyncCode || !hasSupabase) return;
    const onVisible = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') refetchFavorites();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [isOnline, effectiveSyncCode, refetchFavorites]);

  const setSyncCode = useCallback((code) => {
    const trimmed = code ? String(code).trim() : '';
    setSyncCodeState(trimmed);
    saveSyncCode(trimmed);
  }, []);

  const pushFavoritesToSync = useCallback(async (code, ids) => {
    if (!hasSupabase || !code || !ids?.length) return;
    for (const spotId of ids) {
      if (spotId && !String(spotId).startsWith('user-')) await addFavoriteApi(code, spotId);
    }
  }, []);

  /** Copy favorites from a manual sync code into the current account (user_<id>). Use when switching from code to sign-in or from another device. */
  const importFavoritesFromSyncCode = useCallback(
    async (manualCode) => {
      const code = manualCode && String(manualCode).trim();
      if (!hasSupabase || !currentUser || !code || code.startsWith('user_')) return;
      const ids = await fetchFavoritesApi(code);
      const accountCode = `user_${currentUser.id}`;
      for (const spotId of ids) {
        if (spotId && !String(spotId).startsWith('user-')) await addFavoriteApi(accountCode, spotId);
      }
      const next = await fetchFavoritesApi(accountCode);
      setFavoriteIds(next);
      saveFavorites(next);
    },
    [hasSupabase, currentUser?.id]
  );

  // Prefer userSpots over communitySpots when same id (so local edits persist after reopen)
  const allSpotsRaw = [
    ...communitySpots.filter((c) => !userSpots.some((u) => u.id === c.id)),
    ...userSpots,
  ];

  // Dedupe by name+address so same place doesn't show twice with different coordinates (and different distances)
  const spotKey = (s) => `${(s.name || '').trim().toLowerCase()}|${(s.address || '').trim().toLowerCase()}`;
  const keepByKey = new Map();
  for (const spot of allSpotsRaw) {
    const key = spotKey(spot);
    if (!key || key === '|') continue;
    const prev = keepByKey.get(key);
    const inUser = userSpots.some((u) => u.id === spot.id);
    const prevInUser = prev && userSpots.some((u) => u.id === prev.id);
    const keep =
      !prev
        ? spot
        : inUser && !prevInUser
          ? spot
          : prevInUser && !inUser
            ? prev
            : (new Date(spot.createdAt || 0) > new Date(prev.createdAt || 0) ? spot : prev);
    keepByKey.set(key, keep);
  }
  const seenKeys = new Set();
  const allSpots = allSpotsRaw.filter((spot) => {
    const key = spotKey(spot);
    if (!key || key === '|') return true;
    const kept = keepByKey.get(key);
    if (kept?.id !== spot.id) return false;
    if (seenKeys.has(key)) return false;
    seenKeys.add(key);
    return true;
  });

  const addSpot = useCallback(
    async (spot) => {
      if (!currentUser) {
        showToast('Sign in to publish a spot.');
        navigate('/signin');
        return { ok: false, error: 'Sign in to publish a spot.' };
      }
      let payload = { ...spot };
      const profile = await getProfileById(currentUser.id);
      if (profile?.username) {
        payload = {
          ...payload,
          createdBy: profile.username,
          createdByDisplayName: (profile.display_name || profile.displayName || '').trim() || 'SnapMap user',
        };
      }
      const result = await insertCommunitySpot(payload);
      if (result.spot) {
        setUserSpots((prev) => {
          const next = [result.spot, ...prev];
          saveUserSpots(next);
          return next;
        });
        setCommunitySpots((prev) => [result.spot, ...prev]);
        hapticLight();
        setSyncStatus('saved');
        showToast('Spot published.');
        navigate('/');
        return { ok: true, error: null };
      }
      const id = `user-${Date.now()}`;
      const newSpot = { ...payload, id, uploadError: result.error || undefined };
      setUserSpots((prev) => {
        const next = [newSpot, ...prev];
        saveUserSpots(next);
        return next;
      });
      hapticLight();
      setSyncStatus(isOnline ? 'failed' : 'offline');
      const error = result.error || 'Cloud sync failed.';
      showToast(`Not published: ${error} A copy is saved on this device.`);
      // Stay on the form so the failure is visible and retryable; the
      // caller keeps the draft instead of clearing it.
      return { ok: false, error };
    },
    [currentUser, navigate, isOnline, showToast]
  );

  const updateSpot = useCallback(
    async (spotId, updates) => {
      const inUser = userSpots.find((s) => s.id === spotId);
      const isCloudId = spotId && !String(spotId).startsWith('user-');
      const editorDisplayName = (currentUserProfile?.display_name || currentUserProfile?.displayName || '').trim();
      const payload = currentUserProfile
        ? { ...updates, lastEditedBy: editorDisplayName || 'SnapMap user' }
        : updates;

      if (inUser) {
        const updated = { ...inUser, ...payload };
        setUserSpots((prev) => {
          const next = prev.map((s) => (s.id === spotId ? updated : s));
          saveUserSpots(next);
          return next;
        });
        if (isCloudId) {
          const ok = await updateCommunitySpot(spotId, payload);
          if (ok) {
            const stored = getLastSpotUploadedImages()
              ? { ...payload, images: getLastSpotUploadedImages() }
              : payload;
            setUserSpots((prev) => {
              const next = prev.map((s) => (s.id === spotId ? { ...s, ...stored } : s));
              saveUserSpots(next);
              return next;
            });
            setCommunitySpots((prev) => prev.map((s) => (s.id === spotId ? { ...s, ...stored } : s)));
            return true;
          }
          showToast(getLastSpotUpdateError() || 'Edit did not sync. Check your connection and try again.');
          setUserSpots((prev) => {
            const next = prev.map((s) =>
              s.id === spotId ? { ...s, ...payload, syncError: true } : s
            );
            saveUserSpots(next);
            return next;
          });
          return false;
        }
        return true; // local-only spot, local save succeeded
      }
      if (isCloudId) {
        const ok = await updateCommunitySpot(spotId, payload);
        if (ok) {
          const stored = getLastSpotUploadedImages()
            ? { ...payload, images: getLastSpotUploadedImages() }
            : payload;
          setCommunitySpots((prev) => prev.map((s) => (s.id === spotId ? { ...s, ...stored } : s)));
          return true;
        }
        showToast(getLastSpotUpdateError() || 'Edit did not sync. Check your connection and try again.');
        return false;
      }
      return true; // no cloud id, nothing to sync
    },
    [userSpots, currentUserProfile, showToast]
  );

  const deleteSpot = useCallback(async (spotId) => {
    const isCloudId = spotId && !String(spotId).startsWith('user-');
    if (isCloudId) {
      setSyncStatus('syncing');
      const deleted = await deleteCommunitySpot(spotId);
      if (!deleted) {
        setSyncStatus('failed');
        showToast('Could not delete this spot. Check your connection or permissions.');
        return false;
      }
    }
    const nextSpots = userSpots.filter((s) => s.id !== spotId);
    setUserSpots(nextSpots);
    saveUserSpots(nextSpots);
    setCommunitySpots((prev) => prev.filter((s) => s.id !== spotId));
    const nextFavs = favoriteIds.filter((id) => id !== spotId);
    setFavoriteIds(nextFavs);
    saveFavorites(nextFavs);
    const nextColls = collections.map((c) => ({
      ...c,
      spotIds: c.spotIds.filter((id) => id !== spotId),
    }));
    setCollections(nextColls);
    saveCollections(nextColls);
    setSyncStatus(isOnline ? 'saved' : 'offline');
    showToast('Spot deleted.');
    navigate('/');
    return true;
  }, [userSpots, favoriteIds, collections, navigate, isOnline, showToast]);

  const toggleFavorite = useCallback(
    async (spotId) => {
      const isAdding = !favoriteIds.includes(spotId);
      const next = isAdding
        ? [...favoriteIds, spotId]
        : favoriteIds.filter((id) => id !== spotId);
      setFavoriteIds(next);
      saveFavorites(next);
      if (isAdding) hapticLight();
      showToast(isAdding ? 'Spot saved.' : 'Removed from saved.', {
        actionLabel: 'Undo',
        onAction: () => {
          setFavoriteIds(favoriteIds);
          saveFavorites(favoriteIds);
          if (effectiveSyncCode && hasSupabase) {
            if (isAdding) removeFavoriteApi(effectiveSyncCode, spotId);
            else addFavoriteApi(effectiveSyncCode, spotId);
          }
        },
      });
      if (effectiveSyncCode && hasSupabase) {
        setSyncStatus('syncing');
        if (isAdding) {
          const ok = await addFavoriteApi(effectiveSyncCode, spotId);
          if (!ok) {
            setFavoriteIds(favoriteIds);
            saveFavorites(favoriteIds);
            setSyncStatus('failed');
            showToast('Could not sync saved spot.');
          } else {
            setSyncStatus('saved');
          }
        } else {
          const ok = await removeFavoriteApi(effectiveSyncCode, spotId);
          if (!ok) {
            setFavoriteIds(favoriteIds);
            saveFavorites(favoriteIds);
            setSyncStatus('failed');
            showToast('Could not sync removed spot.');
          } else {
            setSyncStatus('saved');
          }
        }
      }
    },
    [favoriteIds, effectiveSyncCode, showToast]
  );

  const getSpotById = (id) => allSpots.find((s) => s.id === id);
  const isUserSpot = (spotId) => {
    const spot = allSpots.find((s) => s.id === spotId);
    if (!spot) return false;
    if (String(spot.id).startsWith('user-')) return userSpots.some((s) => s.id === spotId);
    if (!currentUser?.id) return false;
    if (spot.ownerId) return spot.ownerId === currentUser.id;
    return Boolean(currentUserProfile?.username)
      && (spot.createdBy || '').trim() === (currentUserProfile.username || '').trim();
  };
  const isFavorite = (spotId) => favoriteIds.includes(spotId);

  const addToCollection = useCallback((collectionId, spotId) => {
    setCollections(addSpotToCollection(collectionId, spotId));
  }, []);
  const removeFromCollection = useCallback((collectionId, spotId) => {
    setCollections(removeSpotFromCollection(collectionId, spotId));
  }, []);
  const createCollection = useCallback((name) => {
    setCollections(createCollectionInStore(name));
  }, []);
  const deleteCollection = useCallback((id) => {
    setCollections(deleteCollectionInStore(id));
  }, []);
  const reorderCollectionSpots = useCallback((collectionId, spotIds) => {
    setCollections(reorderCollectionSpotsInStore(collectionId, spotIds));
  }, []);

  if (!ready || !authReady) {
    return (
      <div
        className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-6 animate-fade-in"
        role="status"
        aria-label="Loading"
      >
        {/* Background gradient + radial glow */}
        <div className="absolute inset-0 bg-gradient-to-b from-[#051009] via-[#080c0a] to-[#050a08]" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_80%_50%_at_50%_20%,rgba(232,167,53,0.15),transparent_50%)]" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_60%_40%_at_50%_80%,rgba(232,167,53,0.08),transparent_50%)]" />
        {/* Subtle grid pattern */}
        <div
          className="absolute inset-0 opacity-[0.03]"
          style={{
            backgroundImage: `linear-gradient(rgba(255,255,255,0.1) 1px, transparent 1px),
              linear-gradient(90deg, rgba(255,255,255,0.1) 1px, transparent 1px)`,
            backgroundSize: '32px 32px',
          }}
        />
        <div className="relative z-10 flex flex-col items-center">
          {/* Logo container with glow and pulse */}
          <div className="animate-splash-pulse flex flex-col items-center gap-8">
            <div className="relative">
              <div className="absolute -inset-4 rounded-full bg-accent-500/20 blur-2xl" />
              <div className="relative flex h-28 w-28 items-center justify-center rounded-3xl border border-accent-500/30 bg-[var(--bg-page)] shadow-[0_0_40px_-8px_rgba(232,167,53,0.4)]">
                <img src={`${import.meta.env.BASE_URL}snapmap-icon.svg`} alt="" loading="lazy" decoding="async" className="h-20 w-20 object-contain" aria-hidden />
              </div>
            </div>
            <div className="text-center">
              <h1 className="text-4xl font-bold tracking-tight text-gradient drop-shadow-sm md:text-5xl">
                SnapMap
              </h1>
              <p className="mt-3 text-base text-slate-400 md:text-lg">
                The best places for photography and cars
              </p>
              <p className="mt-1 text-sm text-slate-500">
                Exact geo · Best times · Plan less, travel more
              </p>
            </div>
          </div>
          {/* Loading indicator */}
          <div className="mt-14 flex flex-col items-center gap-4">
            <div className="flex gap-1.5">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="h-2 w-2 rounded-full bg-accent-500/60 animate-bounce"
                  style={{ animationDelay: `${i * 150}ms`, animationDuration: '0.6s' }}
                />
              ))}
            </div>
            <p className="text-sm font-medium text-slate-500">Loading…</p>
            <div className="h-1 w-32 overflow-hidden rounded-full bg-white/10">
              <div className="h-full w-1/3 animate-splash-progress rounded-full bg-accent-500" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  const navLinkClass = ({ isActive }) =>
    `nav-item ${isActive ? 'nav-item-active' : ''}`;
  const hasFocusedLayout = /^\/(?:spot|event)\/[^/]+$/.test(pathname)
    || /^\/messages\/[^/]+$/.test(pathname)
    || pathname === '/signin'
    || pathname === '/change-password'
    || (pathname === '/profile' && !currentUser);

  return (
    <div className="flex min-h-screen flex-col app-shell animate-fade-in" style={{ backgroundColor: 'var(--bg-page)' }}>
      <RouteScrollReset />
      <DiagnosticsTracker currentUser={currentUser} />
      <InstallPrompt enabled={tutorialDone && !hasFocusedLayout} />
      <Tutorial onDone={() => setTutorialDone(true)} />
      <ToastHost toast={toast} onDismiss={dismissToast} />
      {!isOnline && (
        <div className="flex items-center justify-center gap-2 bg-amber-950/95 px-4 py-2 text-sm font-medium text-amber-200" role="status">
          <WifiOff className="h-4 w-4 shrink-0" />
          You&apos;re offline. Sync may fail until you&apos;re back online.
        </div>
      )}
      <main className="relative flex min-h-0 flex-1 flex-col overflow-hidden" style={{ paddingBottom: hasFocusedLayout ? 0 : 'calc(7rem + env(safe-area-inset-bottom, 0px))' }}>
        <div className="flex-1 min-h-0 flex flex-col relative">
          <Suspense fallback={<div className="flex flex-1 items-center justify-center p-12 text-sm text-slate-400" role="status">Loading page…</div>}>
          <Routes>
          <Route path="/" element={<MapPage allSpots={allSpots} favoriteIds={favoriteIds} toggleFavorite={toggleFavorite} theme={theme} setTheme={setTheme} units={units} setUnits={setUnits} userPosition={userPosition} requestPosition={requestPosition} onRefreshSpots={refetchCommunitySpots} spotsLoading={communitySpotsLoading} />} />
          <Route
            path="/explore"
            element={
              <Explore
                allSpots={allSpots}
                favoriteIds={favoriteIds}
                toggleFavorite={toggleFavorite}
                userPosition={userPosition}
                requestPosition={requestPosition}
                units={units}
                currentUser={currentUser}
                showToast={showToast}
              />
            }
          />
          <Route path="/map" element={<Navigate to="/" replace />} />
          <Route
            path="/add"
            element={currentUser
              ? <Add onAdd={addSpot} onUpdate={updateSpot} currentUser={currentUser} currentUserProfile={currentUserProfile} />
              : <Navigate to="/signin" replace state={{ from: '/add', authMessage: 'Sign in or create an account to publish a spot.' }} />}
          />
          <Route path="/profile" element={<ProfileRoute currentUser={currentUser} currentUserProfile={currentUserProfile} />} />
          <Route path="/about" element={<About allSpots={allSpots} />} />
          <Route path="/privacy" element={<Privacy />} />
          <Route path="/submissions" element={<MySubmissions currentUser={currentUser} />} />
          <Route path="/signin" element={<SignIn currentUser={currentUser} />} />
          <Route path="/change-password" element={<ChangePassword currentUser={currentUser} />} />
          <Route path="/settings" element={<Settings currentUser={currentUser} currentUserProfile={currentUserProfile} theme={theme} setTheme={setTheme} units={units} setUnits={setUnits} appVersion={appVersion} isOnline={isOnline} showToast={showToast} />} />
          <Route path="/user/:username" element={<Profile allSpots={allSpots} currentUser={currentUser} onProfileUpdated={setCurrentUserProfile} unreadNotifications={unreadNotifications} unreadMessages={unreadMessages} showToast={showToast} />} />
          <Route path="/notifications" element={<Notifications currentUser={currentUser} onUnreadChange={setUnreadNotifications} />} />
          <Route path="/messages" element={<Messages currentUser={currentUser} onRead={refreshUnreadMessages} showToast={showToast} />} />
          <Route path="/messages/:username" element={<Messages currentUser={currentUser} onRead={refreshUnreadMessages} showToast={showToast} />} />
          <Route path="/admin" element={<Admin currentUser={currentUser} showToast={showToast} />} />
          <Route path="/challenge/:id" element={<PhotoChallenge allSpots={allSpots} currentUser={currentUser} showToast={showToast} />} />
          <Route path="/event/:id" element={<EventDetail allSpots={allSpots} currentUser={currentUser} userPosition={userPosition} requestPosition={requestPosition} showToast={showToast} />} />
          <Route path="/route" element={<RoutePlanner allSpots={allSpots} favoriteIds={favoriteIds} collections={collections} userPosition={userPosition} requestPosition={requestPosition} units={units} />} />
          <Route
            path="/saved"
            element={
              <Saved
                allSpots={allSpots}
                favoriteIds={favoriteIds}
                toggleFavorite={toggleFavorite}
                collections={collections}
                createCollection={createCollection}
                deleteCollection={deleteCollection}
                removeFromCollection={removeFromCollection}
                reorderCollectionSpots={reorderCollectionSpots}
                onDismissSpotError={(spotId) => updateSpot(spotId, { uploadError: undefined, syncError: undefined })}
                syncCode={syncCode}
                effectiveSyncCode={effectiveSyncCode}
                currentUser={currentUser}
                setSyncCode={setSyncCode}
                refetchFavorites={refetchFavorites}
                pushFavoritesToSync={pushFavoritesToSync}
                importFavoritesFromSyncCode={importFavoritesFromSyncCode}
                hasSupabase={hasSupabase}
                theme={theme}
                setTheme={setTheme}
                units={units}
                setUnits={setUnits}
                userPosition={userPosition}
                requestPosition={requestPosition}
              />
            }
          />
          <Route
            path="/spot/:id"
            element={
              <SpotDetail
                getSpotById={getSpotById}
                isUserSpot={isUserSpot}
                isFavorite={isFavorite}
                toggleFavorite={toggleFavorite}
                updateSpot={updateSpot}
                onDeleteSpot={deleteSpot}
                onDismissSpotError={(spotId) => updateSpot(spotId, { uploadError: undefined, syncError: undefined })}
                collections={collections}
                addToCollection={addToCollection}
                removeFromCollection={removeFromCollection}
                userPosition={userPosition}
                units={units}
                currentUser={currentUser}
                currentUserProfile={currentUserProfile}
              />
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
          </Suspense>
        </div>
      </main>
      {/* Bottom navigation dock */}
      {!hasFocusedLayout && <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[1050] flex flex-col items-center px-3 pb-[calc(0.6rem+env(safe-area-inset-bottom))]">
        <nav
          className="nav-dock pointer-events-auto grid w-full max-w-lg grid-cols-5 items-center rounded-[1.65rem] px-1.5 py-1.5"
          aria-label="Main"
        >
          <NavLink to="/" className={navLinkClass}>
            <MapIcon className="h-[1.15rem] w-[1.15rem]" strokeWidth={2.1} />
            <span className="text-[9px] font-bold uppercase tracking-[0.14em]">Map</span>
          </NavLink>
          <NavLink to="/explore" className={navLinkClass}>
            <Compass className="h-[1.15rem] w-[1.15rem]" strokeWidth={2.1} />
            <span className="text-[9px] font-bold uppercase tracking-[0.14em]">Explore</span>
          </NavLink>
          <NavLink
            to="/add"
            className={({ isActive }) => `group -mt-6 flex flex-col items-center gap-1 text-[var(--text-muted)] ${isActive ? 'text-accent-400' : ''}`}
            aria-label={currentUser ? 'Add a new spot' : 'Sign in to add a spot'}
          >
            <span className="primary-button relative flex h-14 w-14 rounded-[1.2rem] border border-white/20">
              <Plus className="h-6 w-6" strokeWidth={2.7} />
              {!currentUser && <span className="absolute -right-1 -top-1 grid h-5 w-5 place-items-center rounded-full border-2 border-[var(--bg-nav)] bg-[var(--bg-card-solid)] text-muted"><Lock className="h-2.5 w-2.5" strokeWidth={2.5} /></span>}
            </span>
            <span className="text-[9px] font-bold uppercase tracking-[0.14em]">Add</span>
          </NavLink>
          <NavLink to="/saved" className={navLinkClass}>
            <Heart className="h-[1.15rem] w-[1.15rem]" strokeWidth={2.1} />
            <span className="text-[9px] font-bold uppercase tracking-[0.14em]">Saved</span>
          </NavLink>
          <NavLink to="/profile" className={navLinkClass}>
            <span className="relative">
              <User className="h-[1.15rem] w-[1.15rem]" strokeWidth={2.1} />
              {currentUser && (unreadNotifications + unreadMessages > 0 ? (
                <span className="absolute -right-2.5 -top-2 flex h-4 min-w-4 items-center justify-center rounded-full border border-[var(--bg-nav)] bg-accent-500 px-1 text-[8px] font-black text-[#211603]">{Math.min(unreadNotifications + unreadMessages, 9)}{unreadNotifications + unreadMessages > 9 ? '+' : ''}</span>
              ) : (
                <span className={`absolute -right-1 -top-1 h-2 w-2 rounded-full border border-[var(--bg-nav)] ${syncStatus === 'offline' ? 'bg-amber-400' : syncStatus === 'failed' ? 'bg-rose-400' : syncStatus === 'syncing' ? 'animate-pulse bg-sky-400' : 'bg-emerald-400'}`} title={`Sync: ${syncStatus}`} />
              ))}
            </span>
            <span className="text-[9px] font-bold uppercase tracking-[0.14em]">{currentUser ? 'Profile' : 'Sign in'}</span>
          </NavLink>
        </nav>
        {updateAvailable && (
          <p className="pointer-events-auto mt-1 rounded-full bg-accent-500/15 px-2.5 py-1 text-[9px] font-bold uppercase tracking-wider text-accent-400">
            v{appVersion} · Update available
          </p>
        )}
      </div>}
    </div>
  );
}
