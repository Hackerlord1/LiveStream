"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Loader2, SearchX } from "lucide-react";
import { fetchIptv } from "@/lib/iptv-client";
import { formatCount } from "@/lib/iptv-format";
import type { MediaKind } from "@/lib/library";
import { PosterCard } from "./cards";
import type { BrowseItem } from "./types";

const PAGE_SIZE = 48;

interface Page {
  items: BrowseItem[];
  total: number;
  hasMore: boolean;
}

export function GridHeading({ title, subtitle, children }: { title: ReactNode; subtitle?: ReactNode; children?: ReactNode }) {
  return (
    <div className="mb-6 px-4 sm:px-10 lg:px-14">
      <h1 className="cine-display text-5xl sm:text-6xl">{title}</h1>
      {subtitle && <p className="mt-1 text-sm text-[var(--cine-muted)]!">{subtitle}</p>}
      {children && <div className="mt-5">{children}</div>}
    </div>
  );
}

/** Responsive poster grid. */
export function PosterGrid({ items, fallbackKind, showKind }: { items: BrowseItem[]; fallbackKind?: MediaKind; showKind?: boolean }) {
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-6 px-4 sm:grid-cols-3 sm:gap-x-5 sm:px-10 md:grid-cols-4 lg:grid-cols-5 lg:px-14 xl:grid-cols-6 2xl:grid-cols-7">
      {items.map((item) => (
        <PosterCard key={`${item.kind ?? fallbackKind}:${item.id}`} item={item} fallbackKind={fallbackKind} showKind={showKind} className="w-full" />
      ))}
    </div>
  );
}

/**
 * Every title of one kind (optionally one category, or matching a search), newest first,
 * loaded a page at a time as the viewer scrolls.
 */
export function PagedGrid({
  kind,
  category,
  query,
  limit,
  onTotal,
}: {
  kind: MediaKind;
  category?: string | null;
  query?: string | null;
  /** Stop after this many (search previews) */
  limit?: number;
  onTotal?: (total: number) => void;
}) {
  const [pages, setPages] = useState<Page[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [pageIndex, setPageIndex] = useState(0);
  // Bumped by "Try again" to fetch the same page once more
  const [attempt, setAttempt] = useState(0);
  const sentinel = useRef<HTMLDivElement>(null);
  const filterKey = `${kind}|${category ?? ""}|${query ?? ""}`;

  // A new filter starts from the first page (adjusting state during render)
  const [prevKey, setPrevKey] = useState(filterKey);
  if (filterKey !== prevKey) {
    setPrevKey(filterKey);
    setPages([]);
    setPageIndex(0);
    setLoading(true);
    setFailed(false);
  }

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams({ page: String(pageIndex), size: String(limit ?? PAGE_SIZE), safe: "1" });
    if (category) params.set("category", category);
    if (query) params.set("q", query);
    fetchIptv<Page>(`/api/app/${kind}?${params}`)
      .then((page) => {
        if (cancelled) return;
        setPages((prev) => [...prev.slice(0, pageIndex), page]);
        setLoading(false);
        if (pageIndex === 0) onTotal?.(page.total);
      })
      .catch(() => {
        if (cancelled) return;
        setFailed(true);
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // onTotal is a notification only; re-running for a new callback identity isn't wanted
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, category, query, pageIndex, limit, attempt]);

  const last = pages[pages.length - 1];
  const canLoadMore = !limit && !loading && !failed && Boolean(last?.hasMore);

  // Load the next page as the end of the grid comes into view
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !canLoadMore) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setLoading(true);
          setPageIndex((i) => i + 1);
        }
      },
      { rootMargin: "800px 0px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [canLoadMore]);

  const items = pages.flatMap((p) => p.items);

  if (!loading && !failed && items.length === 0) {
    return (
      <div className="flex flex-col items-center px-6 py-16 text-center text-[var(--cine-muted)]">
        <SearchX className="mb-3 h-8 w-8" />
        <p>{query ? `Nothing matches “${query}”.` : "Nothing here yet."}</p>
      </div>
    );
  }

  return (
    <div>
      {items.length > 0 && <PosterGrid items={items} fallbackKind={kind} />}
      <div ref={sentinel} className="flex justify-center py-10" aria-live="polite">
        {loading && <Loader2 className="h-7 w-7 animate-spin text-[var(--cine-gold)]" aria-label="Loading" />}
        {failed && (
          <button
            type="button"
            onClick={() => {
              setFailed(false);
              setLoading(true);
              setAttempt((a) => a + 1);
            }}
            className="rounded-full bg-white/10 px-5 py-2 text-sm font-semibold ring-1 ring-white/15 hover:bg-white/15"
          >
            Couldn&apos;t load. Try again
          </button>
        )}
      </div>
    </div>
  );
}

export const countLabel = (n: number, noun: string) => `${formatCount(n)} ${noun}`;
