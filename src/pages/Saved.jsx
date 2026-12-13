import React, { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Heart, MapPin, ChevronRight, FolderPlus, Trash2, Search, Sun, Moon, Download, Copy, Link2, Milestone, X, Compass } from 'lucide-react';
import { getSpotThumbnailImage } from '../utils/spotImages';

function generateSyncCode() {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let s = '';
  for (let i = 0; i < 12; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

function matchesSearch(spot, q) {
  if (!q.trim()) return true;
  const lower = q.toLowerCase().trim();
  const name = (spot.name || '').toLowerCase();
  const address = (spot.address || '').toLowerCase();
  const desc = (spot.description || '').toLowerCase();
  return name.includes(lower) || address.includes(lower) || desc.includes(lower);
}

function SpotCard({ spot, onUnsave, onDismissSpotError, compact, showRemove = true }) {
  return (
    <div className="surface-card group flex gap-3 overflow-hidden rounded-[1.35rem] transition hover:-translate-y-0.5 hover:border-accent-500/25">
      <div className={`relative shrink-0 overflow-hidden rounded-lg bg-slate-800 ${compact ? 'h-14 w-16' : 'h-24 w-28'}`}>
        <Link to={`/spot/${spot.id}`} className="block h-full w-full" aria-label={`Open ${spot.name}`}>
          <img loading="lazy" decoding="async" src={getSpotThumbnailImage(spot)} alt="" className="h-full w-full object-cover transition group-hover:scale-105" />
        </Link>
        {(spot.uploadError || spot.syncError) && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 rounded-lg bg-amber-950/95 p-1.5 text-center backdrop-blur-sm">
            <p className="text-[10px] font-medium leading-tight text-amber-200 line-clamp-3">
              {spot.syncError ? "Edit didn't sync to cloud." : `Couldn't sync: ${spot.uploadError}`}
            </p>
            {onDismissSpotError && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onDismissSpotError(spot.id);
                }}
                className="rounded px-1.5 py-0.5 text-[10px] font-semibold text-amber-300 hover:bg-amber-500/30"
              >
                Dismiss
              </button>
            )}
          </div>
        )}
        {showRemove && <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onUnsave(spot.id);
          }}
          className="absolute right-1 top-1 rounded-full bg-black/50 p-1 text-white backdrop-blur-sm hover:bg-black/70"
          aria-label="Unsave"
        >
          <Heart className="h-3 w-3" fill="#f43f5e" stroke="#f43f5e" strokeWidth={2} />
        </button>}
      </div>
      <Link to={`/spot/${spot.id}`} className="flex min-w-0 flex-1" aria-label={`Open ${spot.name}`}>
        <div className="min-w-0 flex-1 py-2 pr-2">
          <h2 className="font-medium text-primary truncate group-hover:text-accent-400">{spot.name}</h2>
          <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-500 truncate">
            <MapPin className="h-3 w-3 shrink-0" />
            {(spot.address && spot.address !== 'Not specified')
              ? spot.address
              : (spot.latitude != null && spot.longitude != null
                ? `${Number(spot.latitude).toFixed(2)}, ${Number(spot.longitude).toFixed(2)}`
                : '—')}
          </p>
          {!compact && spot.bestTime && spot.bestTime !== 'Not specified' && <p className="mt-1 text-xs text-slate-500">{spot.bestTime}</p>}
        </div>
        <div className="flex items-center pr-2 text-slate-500 group-hover:text-accent-400"><ChevronRight className="h-5 w-5" /></div>
      </Link>
    </div>
  );
}

function exportCSV(spots) {
  const headers = ['name', 'address', 'latitude', 'longitude', 'best_time', 'description'];
  const row = (s) =>
    [
      (s.name || '').replace(/"/g, '""'),
      (s.address || '').replace(/"/g, '""'),
      s.latitude ?? '',
      s.longitude ?? '',
      (s.bestTime || '').replace(/"/g, '""'),
      (s.description || '').replace(/"/g, '""'),
    ].map((c) => `"${c}"`).join(',');
  return headers.join(',') + '\n' + spots.map(row).join('\n');
}

function exportJSON(spots) {
  return JSON.stringify(
    spots.map((s) => ({
      id: s.id,
      name: s.name,
      address: s.address,
      latitude: s.latitude,
      longitude: s.longitude,
      bestTime: s.bestTime,
      description: s.description,
      tags: s.tags,
    })),
    null,
    2
  );
}

export default function Saved({
  allSpots = [],
  favoriteIds = [],
  toggleFavorite,
  collections = [],
  createCollection,
  deleteCollection,
  removeFromCollection,
  onDismissSpotError,
  syncCode = '',
  effectiveSyncCode,
  currentUser = null,
  setSyncCode,
  refetchFavorites,
  pushFavoritesToSync,
  importFavoritesFromSyncCode,
  hasSupabase = false,
  theme = 'dark',
  setTheme,
} = {}) {
  const [searchParams] = useSearchParams();
  const idsParam = searchParams.get('ids');
  const [enterCodeValue, setEnterCodeValue] = useState('');
  const [codeCopied, setCodeCopied] = useState(false);
  const sharedIds = useMemo(
    () => (idsParam ? idsParam.split(',').map((id) => id.trim()).filter(Boolean) : null),
    [idsParam]
  );
  const [newListName, setNewListName] = useState('');
  const [listFormOpen, setListFormOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [exportCopied, setExportCopied] = useState(false);
  const [importCodeValue, setImportCodeValue] = useState('');
  const [importing, setImporting] = useState(false);
  const [importDone, setImportDone] = useState(false);
  const savedSpots = useMemo(() => {
    if (sharedIds?.length) {
      return allSpots.filter((s) => sharedIds.includes(s.id));
    }
    return allSpots.filter((s) => favoriteIds.includes(s.id));
  }, [allSpots, favoriteIds, sharedIds]);
  const savedSpotsFiltered = useMemo(
    () => savedSpots.filter((s) => matchesSearch(s, searchQuery)),
    [savedSpots, searchQuery]
  );
  const otherCollections = collections.filter((c) => c.id !== 'favorites');

  const handleCreateList = (e) => {
    e.preventDefault();
    const name = newListName.trim() || 'New list';
    createCollection(name);
    setNewListName('');
    setListFormOpen(false);
  };

  const totalInCollections = otherCollections.reduce((acc, c) => acc + c.spotIds.length, 0);
  const hasAny = savedSpots.length > 0 || totalInCollections > 0;
  const getSpotsForCollection = (coll) =>
    allSpots.filter((s) => coll.spotIds.includes(s.id)).filter((s) => matchesSearch(s, searchQuery));

  return (
    <div className="page-shell pb-24 animate-fade-in">
      <header className="page-header">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="eyebrow">Shoot lists</p>
            <h1 className="mt-1 text-3xl font-extrabold tracking-[-0.04em] text-primary">
              {sharedIds?.length ? 'Shared shoot list' : 'Shoot lists'}
            </h1>
            <p className="mt-2 max-w-xl text-sm font-medium text-muted">
              {sharedIds?.length
                ? `${savedSpots.length} spot${savedSpots.length !== 1 ? 's' : ''} in this list.`
                : 'Favorites + your lists — heart to save, or add spots to a list from the spot page.'}
            </p>
          </div>
          {setTheme && (
            <button
              type="button"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              className="icon-button h-11 w-11 shrink-0 rounded-2xl"
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {theme === 'dark' ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
            </button>
          )}
        </div>
      </header>

      {!sharedIds?.length && savedSpots.length > 0 && (
        <div className="px-4 pt-5">
          <Link to="/route" className="primary-button min-h-12 w-full text-sm"><Milestone className="h-4 w-4" />Plan a route</Link>
        </div>
      )}

      {!sharedIds?.length && (
        <>
          {/* Search */}
          {hasAny && <div className="px-4 pb-3 pt-5 md:px-6">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search saved spots…"
                className="surface-input w-full rounded-2xl py-3.5 pl-10 pr-3 text-sm font-semibold placeholder:text-[var(--text-muted)]"
              />
            </div>
          </div>}

          {/* New list */}
          <div className="border-b border-white/[0.06] px-4 py-3">
            {listFormOpen ? <form onSubmit={handleCreateList} className="flex gap-2">
              <input
                type="text"
                value={newListName}
                onChange={(e) => setNewListName(e.target.value)}
                placeholder="New list name"
                className="flex-1 rounded-2xl border border-white/10 bg-[var(--bg-card-solid)] px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-accent-500 focus:outline-none focus:ring-1 focus:ring-accent-500"
              />
              <button
                type="submit"
                className="primary-button px-4 py-2 text-sm"
              >
                <FolderPlus className="h-4 w-4" />
                Create
              </button>
              <button type="button" onClick={() => { setListFormOpen(false); setNewListName(''); }} className="icon-button h-10 w-10 shrink-0 rounded-xl" aria-label="Cancel new list"><X className="h-4 w-4" /></button>
            </form> : <button type="button" onClick={() => setListFormOpen(true)} className="flex items-center gap-2 text-sm font-extrabold text-accent-400"><FolderPlus className="h-4 w-4" />Create a list</button>}
          </div>

          <details className="border-b border-white/[0.06]">
            <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-slate-400 hover:text-primary">
              Import, export & sync
            </summary>
          {/* Sync favorites across devices (or "saved to account" when signed in) */}
          {hasSupabase && (
            <div className="border-b border-white/[0.06] px-4 py-3">
              <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <Link2 className="h-3.5 w-3.5" />
                {currentUser ? 'Favorites' : 'Sync favorites'}
              </p>
              {currentUser ? (
                <div className="space-y-3">
                  <p className="text-sm text-slate-400">
                    Favorites are saved to your account and sync across your devices when you sign in.
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={importCodeValue}
                      onChange={(e) => { setImportCodeValue(e.target.value); setImportDone(false); }}
                      placeholder="Sync code from phone or other device"
                      className="flex-1 rounded-2xl border border-white/10 bg-[var(--bg-card-solid)] px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-accent-500 focus:outline-none focus:ring-1 focus:ring-accent-500"
                    />
                    <button
                      type="button"
                      disabled={!importCodeValue.trim() || importing}
                      onClick={async () => {
                        const code = importCodeValue.trim();
                        if (!code || !importFavoritesFromSyncCode) return;
                        setImporting(true);
                        setImportDone(false);
                        try {
                          await importFavoritesFromSyncCode(code);
                          setImportDone(true);
                          setImportCodeValue('');
                        } finally {
                          setImporting(false);
                        }
                      }}
                      className="shrink-0 rounded-2xl bg-accent-500 px-4 py-2 text-sm font-medium text-white transition hover:bg-accent-600 disabled:opacity-50"
                    >
                      {importing ? 'Importing…' : 'Import'}
                    </button>
                  </div>
                  {importDone && (
                    <p className="text-xs text-accent-400">Favorites from that code have been added to your account.</p>
                  )}
                  <p className="text-xs text-slate-500">
                    If you used a sync code on your phone, enter it above to copy those favorites into your account.
                  </p>
                </div>
              ) : !syncCode ? (
                <div className="space-y-2">
                  <p className="text-sm text-slate-400">
                    Use the same code on each device to see the same favorites everywhere.
                  </p>
                  <button
                    type="button"
                    onClick={async () => {
                      const code = generateSyncCode();
                      setSyncCode(code);
                      await pushFavoritesToSync?.(code, favoriteIds);
                    }}
                    className="flex items-center gap-2 rounded-2xl bg-accent-500/20 px-3 py-2 text-sm font-medium text-accent-400 transition hover:bg-accent-500/30"
                  >
                    <Link2 className="h-4 w-4" />
                    Turn on sync
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center gap-2">
                    <code className="flex-1 rounded-lg border border-white/10 bg-[var(--bg-card-solid)] px-3 py-2 font-mono text-sm tracking-wider text-accent-400">
                      {syncCode}
                    </code>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(syncCode).then(() => {
                          setCodeCopied(true);
                          setTimeout(() => setCodeCopied(false), 2000);
                        });
                      }}
                      className="shrink-0 rounded-lg border border-white/10 bg-[var(--bg-card-solid)] p-2 text-slate-400 transition hover:bg-white/5 hover:text-white"
                      aria-label="Copy code"
                    >
                      <Copy className="h-4 w-4" />
                    </button>
                  </div>
                  {codeCopied && <p className="text-xs text-accent-400">Copied.</p>}
                  <p className="text-xs text-slate-500">
                    Enter this code on your other devices (Saved → Sync favorites → Enter code).
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={enterCodeValue}
                      onChange={(e) => setEnterCodeValue(e.target.value)}
                      placeholder="Code from another device"
                      className="flex-1 rounded-2xl border border-white/10 bg-[var(--bg-card-solid)] px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-accent-500 focus:outline-none focus:ring-1 focus:ring-accent-500"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const code = enterCodeValue.trim();
                        if (code) {
                          setSyncCode(code);
                          setEnterCodeValue('');
                          refetchFavorites?.(code);
                        }
                      }}
                      className="shrink-0 rounded-2xl bg-accent-500 px-4 py-2 text-sm font-medium text-white transition hover:bg-accent-600"
                    >
                      Use code
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Export My spots */}
          {savedSpots.length > 0 && (
            <div className="border-b border-white/[0.06] px-4 py-3">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">Export</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const blob = new Blob([exportCSV(savedSpots)], { type: 'text/csv' });
                    const a = document.createElement('a');
                    a.href = URL.createObjectURL(blob);
                    a.download = 'snapmap-saved-spots.csv';
                    a.click();
                    URL.revokeObjectURL(a.href);
                  }}
                  className="flex items-center gap-1.5 rounded-2xl border border-white/10 bg-[var(--bg-card-solid)] px-3 py-2 text-sm font-medium text-slate-300 transition hover:bg-white/5"
                >
                  <Download className="h-4 w-4" />
                  CSV
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const blob = new Blob([exportJSON(savedSpots)], { type: 'application/json' });
                    const a = document.createElement('a');
                    a.href = URL.createObjectURL(blob);
                    a.download = 'snapmap-saved-spots.json';
                    a.click();
                    URL.revokeObjectURL(a.href);
                  }}
                  className="flex items-center gap-1.5 rounded-2xl border border-white/10 bg-[var(--bg-card-solid)] px-3 py-2 text-sm font-medium text-slate-300 transition hover:bg-white/5"
                >
                  <Download className="h-4 w-4" />
                  JSON
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const hashBase = typeof window !== 'undefined' && window.location.hash ? window.location.hash.split('?')[0] : '#/saved';
                    const base = window.location.origin + (window.location.pathname || '') + hashBase;
                    const url = base + '?ids=' + favoriteIds.join(',');
                    navigator.clipboard.writeText(url).then(() => {
                      setExportCopied(true);
                      setTimeout(() => setExportCopied(false), 2000);
                    });
                  }}
                  className="flex items-center gap-1.5 rounded-2xl border border-white/10 bg-[var(--bg-card-solid)] px-3 py-2 text-sm font-medium text-slate-300 transition hover:bg-white/5"
                >
                  <Copy className="h-4 w-4" />
                  {exportCopied ? 'Copied!' : 'Copy link'}
                </button>
              </div>
            </div>
          )}
          </details>
        </>
      )}

      {sharedIds?.length ? (
        <div className="px-4 pt-4">
          {savedSpotsFiltered.length === 0 ? (
            <p className="text-sm text-slate-500">No spots in this shared list.</p>
          ) : (
            <ul className="space-y-3">
              {savedSpotsFiltered.map((spot) => (
                <li key={spot.id}>
                  <SpotCard spot={spot} onUnsave={() => {}} onDismissSpotError={onDismissSpotError} compact={false} showRemove={false} />
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : !hasAny ? (
        <div className="px-4 py-10 md:px-6">
          <div className="surface-card rounded-[1.75rem] px-6 py-12 text-center">
            <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-accent-500/10 text-accent-400"><Heart className="h-6 w-6" /></span>
            <h2 className="mt-4 text-lg font-extrabold text-primary">Build a shoot list</h2>
            <p className="mx-auto mt-1 max-w-sm text-sm leading-relaxed text-muted">Save spots for a shoot — golden hour run, downtown night, Mayport morning — then route the list.</p>
            <Link to="/explore?view=spots" className="primary-button mt-5 px-5 py-3 text-sm"><Compass className="h-4 w-4" />Browse spots</Link>
          </div>
        </div>
      ) : (
        <div className="px-4 pt-4 space-y-6">
          {/* Favorites */}
          <section>
            <div className="mb-2 flex items-center justify-between gap-3"><h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">All saved</h2>{savedSpotsFiltered.length > 0 && <Link to={`/route?ids=${savedSpotsFiltered.slice(0, 4).map((spot) => spot.id).join(',')}`} className="flex items-center gap-1 text-xs font-extrabold text-accent-400"><Milestone className="h-3.5 w-3.5" />Route these</Link>}</div>
            {savedSpotsFiltered.length === 0 ? (
              <p className="text-sm text-slate-600">
                {savedSpots.length === 0 ? 'No favorites yet — heart a spot to add it.' : 'No favorites match your search.'}
              </p>
            ) : (
              <ul className="space-y-3">
                {savedSpotsFiltered.map((spot) => (
                  <li key={spot.id}>
                    <SpotCard spot={spot} onUnsave={toggleFavorite} onDismissSpotError={onDismissSpotError} compact={false} />
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Other collections */}
          {otherCollections.map((coll) => {
            const spots = getSpotsForCollection(coll);
            return (
              <section key={coll.id}>
                <div className="mb-2 flex items-center justify-between">
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    {coll.name}
                  </h2>
                  <div className="flex items-center gap-2">{spots.length > 0 && <Link to={`/route?ids=${spots.slice(0, 4).map((spot) => spot.id).join(',')}`} className="flex items-center gap-1 text-xs font-extrabold text-accent-400"><Milestone className="h-3.5 w-3.5" />Route</Link>}<button type="button" onClick={() => { if (window.confirm(`Delete “${coll.name}”? The spots will stay in SnapMap.`)) deleteCollection(coll.id); }} className="rounded p-1 text-slate-500 hover:bg-white/5 hover:text-red-400" aria-label={`Delete ${coll.name}`}><Trash2 className="h-4 w-4" /></button></div>
                </div>
                {spots.length === 0 ? (
                  <p className="text-sm text-slate-600">
                    {coll.spotIds.length === 0 ? 'No spots — add from a spot page (Add to list).' : 'No spots in this list match your search.'}
                  </p>
                ) : (
                  <ul className="space-y-3">
                    {spots.map((spot) => (
                      <li key={spot.id}>
                        <SpotCard
                          spot={spot}
                          onUnsave={() => removeFromCollection(coll.id, spot.id)}
                          onDismissSpotError={onDismissSpotError}
                          compact
                        />
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
