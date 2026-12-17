"use client";

// The viewer's own library, kept in this browser: what they're watching (Continue
// Watching, with the position the player saved) and their saved titles (My List).

import { useSyncExternalStore } from "react";

export type MediaKind = "vod" | "series";

export interface LibraryItem {
  kind: MediaKind;
  id: string;
  name: string;
  poster?: string;
  year?: string;
  rating?: string;
  /** Provider category, used for "Because you watched" and "Picks for you" */
  categoryId?: string;
}

export interface HistoryEntry extends LibraryItem {
  /** The player's resume key ("vod:123", "ep:<season>:<episode>") */
  key: string;
  /** Where "continue" goes: the title's page, set to play the right movie or episode */
  href: string;
  /** "S2 E6" for an episode */
  label?: string;
  position: number;
  duration: number;
  updatedAt: number;
}

const HISTORY_KEY = "bs-cinema-history";
const LIST_KEY = "bs-cinema-list";
const MAX_HISTORY = 40;
const MAX_LIST = 200;

// ---- a localStorage-backed list that components can subscribe to ----

function createStore<T>(storageKey: string) {
  const EMPTY: T[] = [];
  const listeners = new Set<() => void>();
  let cachedRaw: string | null = null;
  let cached: T[] = EMPTY;

  function read(): T[] {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(storageKey);
    } catch {
      return EMPTY;
    }
    if (raw !== cachedRaw) {
      cachedRaw = raw;
      try {
        const parsed = raw ? JSON.parse(raw) : [];
        cached = Array.isArray(parsed) ? parsed : EMPTY;
      } catch {
        cached = EMPTY;
      }
    }
    return cached;
  }

  function write(items: T[]) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(items));
    } catch {
      // storage full or unavailable (private mode): the library just isn't kept
    }
    listeners.forEach((l) => l());
  }

  function subscribe(listener: () => void) {
    listeners.add(listener);
    // Other tabs
    const onStorage = (e: StorageEvent) => e.key === storageKey && listener();
    window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(listener);
      window.removeEventListener("storage", onStorage);
    };
  }

  const useItems = () => useSyncExternalStore(subscribe, read, () => EMPTY);
  return { read, write, useItems };
}

const history = createStore<HistoryEntry>(HISTORY_KEY);
const myList = createStore<LibraryItem>(LIST_KEY);

const sameTitle = (a: { kind: string; id: string }, b: { kind: string; id: string }) => a.kind === b.kind && String(a.id) === String(b.id);

// ---- Continue Watching ----

/** Called when playback starts: one entry per title (a series keeps its latest episode). */
export function startWatching(entry: Omit<HistoryEntry, "position" | "duration" | "updatedAt">) {
  const items = history.read();
  const previous = items.find((e) => sameTitle(e, entry));
  const keepPosition = previous?.key === entry.key;
  const next: HistoryEntry = {
    ...entry,
    position: keepPosition ? previous.position : 0,
    duration: keepPosition ? previous.duration : 0,
    updatedAt: Date.now(),
  };
  history.write([next, ...items.filter((e) => !sameTitle(e, entry))].slice(0, MAX_HISTORY));
}

/** Called by the player as it saves the position; 0 = finished (drops out of Continue Watching). */
export function recordProgress(key: string, position: number, duration: number) {
  const items = history.read();
  const entry = items.find((e) => e.key === key);
  if (!entry) return;
  if (position <= 0) {
    history.write(items.filter((e) => e !== entry));
    return;
  }
  const updated = { ...entry, position, duration: duration > 0 ? duration : entry.duration, updatedAt: Date.now() };
  history.write([updated, ...items.filter((e) => e !== entry)]);
}

export function forgetWatching(item: { kind: MediaKind; id: string }) {
  history.write(history.read().filter((e) => !sameTitle(e, item)));
}

/** Everything watched, most recent first. */
export const useWatchHistory = history.useItems;

// ---- My List ----

export function toggleMyList(item: LibraryItem) {
  const items = myList.read();
  myList.write(items.some((i) => sameTitle(i, item)) ? items.filter((i) => !sameTitle(i, item)) : [item, ...items].slice(0, MAX_LIST));
}

export const useMyList = myList.useItems;

export function useInMyList(item: { kind: MediaKind; id: string } | null) {
  const items = useMyList();
  return item ? items.some((i) => sameTitle(i, item)) : false;
}
