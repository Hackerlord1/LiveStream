"use client";

import Link from "next/link";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Bookmark, ChevronRight, RefreshCw, WifiOff } from "lucide-react";
import { fetchIptv } from "@/lib/iptv-client";
import { formatCount } from "@/lib/iptv-format";
import { useMyList, useWatchHistory, type HistoryEntry, type MediaKind } from "@/lib/library";
import Nav from "@/components/cinema/Nav";
import Hero, { HeroSkeleton } from "@/components/cinema/Hero";
import { Row, RowSkeleton } from "@/components/cinema/Row";
import { ContinueCard, PosterCard, RankCard } from "@/components/cinema/cards";
import CategoryTiles from "@/components/cinema/CategoryTiles";
import Footer from "@/components/cinema/Footer";
import { GridHeading, PagedGrid, PosterGrid } from "@/components/cinema/Grid";
import { moviesHref, ratingOf, type BrowseData, type BrowseItem, type CategoryTile, type Tab } from "@/components/cinema/types";

// While the server is still building its lists (first start), check back this often
const NOT_READY_RETRY_MS = 20000;

export default function MoviesPage() {
  // useSearchParams needs a Suspense boundary for the page to prerender
  return (
    <Suspense fallback={<HeroSkeleton />}>
      <MoviesApp />
    </Suspense>
  );
}

function parseTab(value: string | null): Tab {
  return value === "movies" || value === "shows" || value === "list" ? value : "home";
}

function useBrowse() {
  const [data, setData] = useState<BrowseData | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetchIptv<BrowseData>("/api/browse")
      .then((result) => {
        if (cancelled) return;
        setData(result);
        setError(false);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  // First start of the server: the lists fill in over a few minutes
  useEffect(() => {
    if (!data || data.ready) return;
    const timer = setTimeout(() => setAttempt((a) => a + 1), NOT_READY_RETRY_MS);
    return () => clearTimeout(timer);
  }, [data]);

  return { data, error, retry: () => setAttempt((a) => a + 1) };
}

function MoviesApp() {
  const params = useSearchParams();
  const tab = parseTab(params.get("tab"));
  const category = params.get("cat");
  const query = (params.get("q") || "").trim();
  const { data, error, retry } = useBrowse();

  let view;
  if (query) view = <SearchView query={query} />;
  else if (tab === "list") view = <MyListView />;
  else if (tab === "movies" || tab === "shows") view = <KindView kind={tab === "movies" ? "vod" : "series"} tab={tab} category={category} data={data} />;
  else view = <HomeView data={data} error={error} retry={retry} />;

  return (
    <>
      <Nav tab={tab} query={query} />
      <main className="min-h-[100dvh]">{view}</main>
      <Footer />
    </>
  );
}

// ============================================================
// HOME
// ============================================================

function HomeView({ data, error, retry }: { data: BrowseData | null; error: boolean; retry: () => void }) {
  const history = useWatchHistory();
  const myList = useMyList();
  const continuing = history.filter((e) => e.position > 0);

  if (!data && error) return <ServerDown onRetry={retry} />;

  return (
    <>
      {data ? <Hero slides={data.hero} /> : <HeroSkeleton />}
      <div className="relative z-10 -mt-24 space-y-10 pb-20 sm:-mt-28 sm:space-y-14">
        {continuing.length > 0 && (
          <Row title="Continue Watching">
            {continuing.map((entry) => (
              <ContinueCard key={`${entry.kind}:${entry.id}`} entry={entry} />
            ))}
          </Row>
        )}

        {!data ? (
          <>
            <RowSkeleton />
            <RowSkeleton />
          </>
        ) : (
          <>
            <CategoryTiles tiles={data.tiles} />

            {data.top10.length > 0 && (
              <Row title="Top 10 New Releases" gap="gap-2 sm:gap-6">
                {data.top10.map((item, i) => (
                  <RankCard key={`${item.kind}:${item.id}`} item={item} rank={i + 1} />
                ))}
              </Row>
            )}

            <PersonalRows history={history} />

            {myList.length > 0 && (
              <Row title="My List" href={moviesHref({ tab: "list" })}>
                {myList.map((item) => (
                  <PosterCard key={`${item.kind}:${item.id}`} item={{ ...item, screenshot_uri: item.poster, rating_imdb: item.rating }} showKind />
                ))}
              </Row>
            )}

            {data.rows.map((row) => (
              <Row
                key={row.key}
                title={row.title}
                href={row.categoryId ? moviesHref({ tab: row.kind === "vod" ? "movies" : "shows", cat: row.categoryId }) : undefined}
              >
                {row.items.map((item) => (
                  <PosterCard key={item.id} item={item} fallbackKind={row.kind} />
                ))}
              </Row>
            ))}

            {!data.ready && (
              <p className="flex items-center justify-center gap-2 text-sm text-[var(--cine-muted)]!">
                <RefreshCw className="h-4 w-4 animate-spin" /> More titles are still arriving…
              </p>
            )}
          </>
        )}
      </div>
    </>
  );
}

/**
 * "Because you watched X" (newest from the same category) and "Picks for you" (best rated
 * from the categories watched most), built from this browser's watch history.
 */
function PersonalRows({ history }: { history: HistoryEntry[] }) {
  const latest = history.find((e) => e.categoryId);
  const favourites = useMemo(() => {
    const counts = new Map<string, { kind: MediaKind; categoryId: string; n: number }>();
    for (const e of history) {
      if (!e.categoryId) continue;
      const key = `${e.kind}:${e.categoryId}`;
      const entry = counts.get(key) ?? { kind: e.kind, categoryId: e.categoryId, n: 0 };
      entry.n++;
      counts.set(key, entry);
    }
    return [...counts.values()].sort((a, b) => b.n - a.n).slice(0, 2);
  }, [history]);

  const sources = useMemo(() => {
    const list = [...favourites];
    if (latest?.categoryId && !list.some((f) => f.kind === latest.kind && f.categoryId === latest.categoryId)) {
      list.push({ kind: latest.kind, categoryId: latest.categoryId, n: 0 });
    }
    return list;
  }, [favourites, latest]);
  const sourceKey = sources.map((s) => `${s.kind}:${s.categoryId}`).join(",");

  const [lists, setLists] = useState<Record<string, BrowseItem[]>>({});
  useEffect(() => {
    let cancelled = false;
    for (const s of sources) {
      const key = `${s.kind}:${s.categoryId}`;
      fetchIptv<{ items: BrowseItem[] }>(`/api/app/${s.kind}?category=${encodeURIComponent(s.categoryId)}&size=80&safe=1`)
        .then(({ items }) => {
          if (!cancelled) setLists((prev) => ({ ...prev, [key]: items.map((i) => ({ ...i, kind: s.kind })) }));
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
    // sourceKey stands for `sources`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceKey]);

  const watched = useMemo(() => new Set(history.map((e) => `${e.kind}:${e.id}`)), [history]);
  const unseen = (item: BrowseItem) => item.screenshot_uri && !watched.has(`${item.kind}:${item.id}`);

  const because = latest?.categoryId ? (lists[`${latest.kind}:${latest.categoryId}`] ?? []).filter(unseen).slice(0, 20) : [];
  const shown = new Set(because.map((i) => `${i.kind}:${i.id}`));
  const picks = favourites
    .flatMap((f) => lists[`${f.kind}:${f.categoryId}`] ?? [])
    .filter((i) => unseen(i) && !shown.has(`${i.kind}:${i.id}`))
    .sort((a, b) => Number(ratingOf(b) ?? 0) - Number(ratingOf(a) ?? 0))
    .slice(0, 20);

  return (
    <>
      {picks.length > 0 && (
        <Row title="Picks for You">
          {picks.map((item) => (
            <PosterCard key={`${item.kind}:${item.id}`} item={item} showKind />
          ))}
        </Row>
      )}
      {latest && because.length > 0 && (
        <Row
          title={
            <>
              Because you watched{" "}
              <span className="text-[var(--cine-gold-hi)] underline decoration-[var(--cine-gold)]/50 decoration-2 underline-offset-4">{latest.name}</span>
            </>
          }
          href={moviesHref({ tab: latest.kind === "vod" ? "movies" : "shows", cat: latest.categoryId })}
        >
          {because.map((item) => (
            <PosterCard key={`${item.kind}:${item.id}`} item={item} />
          ))}
        </Row>
      )}
    </>
  );
}

// ============================================================
// MOVIES / SHOWS TABS
// ============================================================

function KindView({ kind, tab, category, data }: { kind: MediaKind; tab: Tab; category: string | null; data: BrowseData | null }) {
  const noun = kind === "vod" ? "Movies" : "TV Shows";
  const tiles = (data?.tiles ?? []).filter((t) => t.kind === kind);
  const current = tiles.find((t) => t.id === category);
  const rows = (data?.rows ?? []).filter((r) => r.kind === kind);
  const [total, setTotal] = useState<number | null>(null);

  const title = current ? (current.lang && current.lang !== "EN" ? `${current.title} · ${current.lang}` : current.title) : noun;

  return (
    <div className="pb-20 pt-28 sm:pt-32">
      <GridHeading
        title={title}
        subtitle={total !== null ? `${formatCount(total)} titles · newest first` : undefined}
      >
        <CategoryChips tiles={tiles} tab={tab} active={category} />
      </GridHeading>

      {/* The tab's own front page: its themed rows, then everything */}
      {!category && rows.length > 0 && (
        <div className="mb-12 space-y-10 sm:space-y-14">
          {rows.map((row) => (
            <Row key={row.key} title={row.title} href={row.categoryId ? moviesHref({ tab, cat: row.categoryId }) : undefined}>
              {row.items.map((item) => (
                <PosterCard key={item.id} item={item} fallbackKind={kind} />
              ))}
            </Row>
          ))}
          <h2 className="flex items-center gap-3 px-4 sm:px-10 lg:px-14">
            <span aria-hidden className="h-6 w-1 rounded-full bg-[var(--cine-gold)]" />
            <span className="cine-display text-[2.2rem]">All {noun}</span>
          </h2>
        </div>
      )}

      <PagedGrid kind={kind} category={category} onTotal={setTotal} />
    </div>
  );
}

function CategoryChips({ tiles, tab, active }: { tiles: CategoryTile[]; tab: Tab; active: string | null }) {
  if (tiles.length === 0) return null;
  const chip = (selected: boolean) =>
    `flex-shrink-0 whitespace-nowrap rounded-full px-4 py-2 text-sm font-semibold transition-colors ${
      selected ? "bg-[var(--cine-gold)] text-black!" : "bg-white/8 text-white/75! ring-1 ring-white/10 hover:bg-white/15 hover:text-white!"
    }`;
  return (
    <div className="cine-scroller -mx-4 flex gap-2 overflow-x-auto px-4 sm:-mx-10 sm:px-10 lg:-mx-14 lg:px-14">
      <Link href={moviesHref({ tab })} className={chip(!active)}>
        All
      </Link>
      {tiles.map((t) => (
        <Link key={t.id} href={moviesHref({ tab, cat: t.id })} className={chip(t.id === active)}>
          {t.title}
          {t.lang && t.lang !== "EN" && <span className="ml-1.5 text-xs opacity-60">{t.lang}</span>}
        </Link>
      ))}
    </div>
  );
}

// ============================================================
// MY LIST
// ============================================================

function MyListView() {
  const items = useMyList();
  return (
    <div className="pb-20 pt-28 sm:pt-32">
      <GridHeading title="My List" subtitle={items.length ? `${items.length} saved` : undefined} />
      {items.length === 0 ? (
        <div className="flex flex-col items-center px-6 py-20 text-center">
          <Bookmark className="mb-4 h-10 w-10 text-[var(--cine-gold)]" />
          <p className="cine-display text-3xl">Nothing saved yet</p>
          <p className="mt-2 max-w-sm text-[var(--cine-muted)]!">Press + on a movie or show to keep it here for later.</p>
          <Link href={moviesHref({})} className="mt-6 inline-flex items-center gap-1 rounded-full bg-[var(--cine-gold)] px-6 py-3 font-bold text-black! hover:bg-[var(--cine-gold-hi)]">
            Browse titles <ChevronRight className="h-4 w-4" />
          </Link>
        </div>
      ) : (
        <PosterGrid items={items.map((i) => ({ ...i, screenshot_uri: i.poster, rating_imdb: i.rating }))} showKind />
      )}
    </div>
  );
}

// ============================================================
// SEARCH
// ============================================================

function SearchView({ query }: { query: string }) {
  const [totals, setTotals] = useState<Record<MediaKind, number | null>>({ vod: null, series: null });
  const [chosen, setChosen] = useState<MediaKind | null>(null);

  useEffect(() => {
    let cancelled = false;
    for (const kind of ["vod", "series"] as const) {
      fetchIptv<{ total: number }>(`/api/app/${kind}?size=1&safe=1&q=${encodeURIComponent(query)}`)
        .then(({ total }) => {
          if (!cancelled) setTotals((prev) => ({ ...prev, [kind]: total }));
        })
        .catch(() => {
          if (!cancelled) setTotals((prev) => ({ ...prev, [kind]: 0 }));
        });
    }
    return () => {
      cancelled = true;
    };
  }, [query]);

  // Show movies unless there are only shows (or the viewer picked)
  const kind: MediaKind = chosen ?? (totals.vod === 0 && (totals.series ?? 0) > 0 ? "series" : "vod");
  const tabs: { kind: MediaKind; label: string }[] = [
    { kind: "vod", label: "Movies" },
    { kind: "series", label: "TV Shows" },
  ];

  return (
    <div className="pb-20 pt-28 sm:pt-32">
      <GridHeading title={<>Results for <span className="text-[var(--cine-gold-hi)]">“{query}”</span></>}>
        <div className="flex gap-2">
          {tabs.map((t) => (
            <button
              key={t.kind}
              type="button"
              onClick={() => setChosen(t.kind)}
              className={`rounded-full px-4 py-2 text-sm font-semibold transition-colors ${
                t.kind === kind ? "bg-[var(--cine-gold)] text-black" : "bg-white/8 text-white/75 ring-1 ring-white/10 hover:bg-white/15"
              }`}
            >
              {t.label}
              {totals[t.kind] !== null && <span className="ml-1.5 opacity-70">{formatCount(totals[t.kind]!)}</span>}
            </button>
          ))}
        </div>
      </GridHeading>
      <PagedGrid kind={kind} query={query} />
    </div>
  );
}

// ============================================================
// SHARED
// ============================================================

function ServerDown({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center px-6 text-center">
      <WifiOff className="mb-4 h-10 w-10 text-[var(--cine-gold)]" />
      <p className="cine-display text-4xl">The projector&apos;s off</p>
      <p className="mt-2 max-w-sm text-[var(--cine-muted)]!">We can&apos;t reach the movie server right now. Please try again in a moment.</p>
      <button type="button" onClick={onRetry} className="mt-6 inline-flex items-center gap-2 rounded-full bg-[var(--cine-gold)] px-6 py-3 font-bold text-black hover:bg-[var(--cine-gold-hi)]">
        <RefreshCw className="h-4 w-4" /> Try again
      </button>
    </div>
  );
}
