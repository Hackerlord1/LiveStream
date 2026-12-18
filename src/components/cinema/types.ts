import { cleanTitle, formatRating, formatYear } from "@/lib/iptv-format";
import type { LibraryItem, MediaKind } from "@/lib/library";

/** A title as the browse endpoints send it. */
export interface BrowseItem {
  id: string | number;
  name: string;
  kind?: MediaKind;
  screenshot_uri?: string;
  rating_kinopoisk?: string;
  rating_imdb?: string;
  genres_str?: string;
  year?: string;
  hd?: number | string;
  category_id?: string;
  description?: string;
  /** Wide scene image (hero), when the provider has one */
  backdrop?: string;
}

export interface BrowseRow {
  key: string;
  title: string;
  kind: MediaKind;
  categoryId: string | null;
  items: BrowseItem[];
}

export interface CategoryTile {
  kind: MediaKind;
  id: string;
  lang: string | null;
  title: string;
  count: number;
  /** A few of the category's posters, best first (may be empty) */
  posters?: string[];
}

export interface BrowseData {
  hero: BrowseItem[];
  top10: BrowseItem[];
  rows: BrowseRow[];
  tiles: CategoryTile[];
  ready: boolean;
}

export type Tab = "home" | "movies" | "shows" | "list";

export const kindOf = (item: BrowseItem, fallback: MediaKind = "vod"): MediaKind => item.kind ?? fallback;

/** The title's own page (details, play, episodes). */
export function titleHref(kind: MediaKind, id: string | number) {
  return kind === "vod" ? `/iptv/watch/movie/${encodeURIComponent(String(id))}` : `/iptv/watch/series/${encodeURIComponent(String(id))}`;
}

export function ratingOf(item: { rating_imdb?: string; rating_kinopoisk?: string }) {
  return formatRating(item.rating_imdb) ?? formatRating(item.rating_kinopoisk);
}

export function toLibraryItem(item: BrowseItem, kind: MediaKind): LibraryItem {
  return {
    kind,
    id: String(item.id),
    name: cleanTitle(item.name),
    poster: item.screenshot_uri,
    year: formatYear(item.year) ?? undefined,
    rating: ratingOf(item) ?? undefined,
    categoryId: item.category_id,
  };
}

/** The movies-page URL for a tab, category or search. */
export function moviesHref({ tab = "home", cat, q }: { tab?: Tab; cat?: string | null; q?: string | null }) {
  const params = new URLSearchParams();
  if (tab !== "home") params.set("tab", tab);
  if (cat) params.set("cat", cat);
  if (q) params.set("q", q);
  const qs = params.toString();
  return `/iptv/movies${qs ? `?${qs}` : ""}`;
}

/**
 * Poster-lettering size for a big title: long names get smaller type, so a title like
 * "The Only Living Pickpocket in New York" doesn't grow so tall it pushes the hero's text
 * up under the menu. Tiers: 0 short, 1 medium, 2 long.
 */
export function titleTier(title: string): 0 | 1 | 2 {
  const length = title.trim().length;
  if (length <= 16) return 0;
  if (length <= 30) return 1;
  return 2;
}
