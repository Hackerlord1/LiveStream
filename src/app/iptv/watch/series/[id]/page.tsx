"use client";

import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { Play } from "lucide-react";
import { fetchIptv } from "@/lib/iptv-client";
import { startWatching } from "@/lib/library";
import { imageSrc } from "@/lib/image-src";
import VodPlayer from "@/components/iptv/VodPlayer";
import Nav from "@/components/cinema/Nav";
import Footer from "@/components/cinema/Footer";
import TitleView, { libraryItemFor, MyListToggle, PlayButton, TitleMissing, TitleSkeleton, type TitleData } from "@/components/cinema/TitleView";

/** The portal returns one entry per season, with its episode numbers in `series`. */
interface Season {
  id: string;
  name?: string;
  series?: number[];
}

export default function SeriesDetailPage() {
  const params = useParams();
  // Series ids look like "47441:47441"
  const seriesId = decodeURIComponent(String(params.id));
  // ?season=<id>&episode=<n> (Continue Watching) opens and plays that episode
  const search = useSearchParams();
  const wantedSeason = search.get("season");
  const wantedEpisode = Number(search.get("episode")) || null;

  const [series, setSeries] = useState<TitleData | null>(null);
  const [seasons, setSeasons] = useState<Season[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [openSeason, setOpenSeason] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [nowPlaying, setNowPlaying] = useState<{ season: Season; episode: number } | null>(null);

  function play(season: Season, episode: number) {
    setNowPlaying({ season, episode });
    setOpenSeason(season.id);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // The episode playing goes into Continue Watching (one entry per series, its latest episode)
  const playingKey = nowPlaying ? `ep:${nowPlaying.season.id}:${nowPlaying.episode}` : null;
  useEffect(() => {
    if (!nowPlaying || !series) return;
    const { season, episode } = nowPlaying;
    const qs = new URLSearchParams({ season: season.id, episode: String(episode) });
    startWatching({
      ...libraryItemFor(series, "series", seriesId),
      key: `ep:${season.id}:${episode}`,
      href: `/iptv/watch/series/${encodeURIComponent(seriesId)}?${qs}`,
      label: `S${seasonNumber(season)} E${episode}`,
    });
    // Once per episode
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playingKey, Boolean(series)]);

  useEffect(() => {
    let cancelled = false;
    const id = encodeURIComponent(seriesId);
    Promise.all([
      fetchIptv<{ series: TitleData }>(`/api/series/${id}`),
      fetchIptv<{ episodes: Season[] }>(`/api/series/${id}/episodes`).catch(() => ({ episodes: [] as Season[] })),
    ])
      .then(([info, list]) => {
        if (cancelled) return;
        const sorted = [...list.episodes].sort((a, b) => seasonNumber(a) - seasonNumber(b));
        setSeries(info.series);
        setSeasons(sorted);
        const wanted = sorted.find((s) => s.id === wantedSeason);
        if (wanted && wantedEpisode && wanted.series?.includes(wantedEpisode)) {
          setNowPlaying({ season: wanted, episode: wantedEpisode });
          setOpenSeason(wanted.id);
        } else {
          setOpenSeason(sorted[0]?.id ?? null);
        }
        setFailed(false);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
    // The wanted episode only matters on the first load
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seriesId, attempt]);

  const first = seasons?.find((s) => s.series?.length);
  const season = seasons?.find((s) => s.id === openSeason) ?? null;

  let body;
  if (failed) {
    body = <TitleMissing kind="series" onRetry={() => setAttempt((a) => a + 1)} />;
  } else if (!series) {
    body = <TitleSkeleton />;
  } else {
    const libraryItem = libraryItemFor(series, "series", seriesId);
    body = (
      <TitleView
        item={series}
        kind="series"
        player={
          nowPlaying && (
            <div>
              <VodPlayer
                sourcePath={`/api/series/${encodeURIComponent(seriesId)}/source?${new URLSearchParams({ season: nowPlaying.season.id, episode: String(nowPlaying.episode) })}`}
                resumeId={`ep:${nowPlaying.season.id}:${nowPlaying.episode}`}
                title={`${libraryItem.name} S${seasonNumber(nowPlaying.season)} E${nowPlaying.episode}`}
              />
              <p className="mt-4 flex items-center gap-3 text-sm font-semibold text-white/85!">
                <span className="rounded bg-[var(--cine-gold)] px-2 py-0.5 text-xs font-bold uppercase tracking-wider text-black">Now playing</span>
                {nowPlaying.season.name || `Season ${seasonNumber(nowPlaying.season)}`} · Episode {nowPlaying.episode}
              </p>
            </div>
          )
        }
        actions={
          <>
            {!nowPlaying && first && (
              <PlayButton label={`Play S${seasonNumber(first)} E${first.series![0]}`} onClick={() => play(first, first.series![0])} />
            )}
            <MyListToggle item={libraryItem} />
          </>
        }
      >
        {seasons && seasons.length > 0 && (
          <Episodes
            seasons={seasons}
            season={season}
            poster={series.screenshot_uri}
            nowPlaying={nowPlaying}
            onSeason={setOpenSeason}
            onPlay={play}
          />
        )}
      </TitleView>
    );
  }

  return (
    <>
      <Nav tab="shows" query="" />
      <main className="min-h-[100dvh] pb-20">{body}</main>
      <Footer />
    </>
  );
}

/** Season picker and the chosen season's episodes. */
function Episodes({
  seasons,
  season,
  poster,
  nowPlaying,
  onSeason,
  onPlay,
}: {
  seasons: Season[];
  season: Season | null;
  poster?: string;
  nowPlaying: { season: Season; episode: number } | null;
  onSeason: (id: string) => void;
  onPlay: (season: Season, episode: number) => void;
}) {
  const episodes = season?.series ?? [];
  return (
    <section className="px-4 sm:px-10 lg:px-14">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <h2 className="flex items-center gap-3">
          <span aria-hidden className="h-6 w-1 rounded-full bg-[var(--cine-gold)]" />
          <span className="cine-display text-[2.2rem]">Episodes</span>
        </h2>
        <p className="text-sm text-[var(--cine-muted)]!">
          {seasons.length} {seasons.length === 1 ? "season" : "seasons"}
        </p>
      </div>

      {seasons.length > 1 && (
        <div className="cine-scroller -mx-4 mb-6 flex gap-2 overflow-x-auto px-4 sm:-mx-10 sm:px-10 lg:-mx-14 lg:px-14">
          {seasons.map((s) => {
            const active = s.id === season?.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => onSeason(s.id)}
                aria-pressed={active}
                className={`flex-shrink-0 whitespace-nowrap rounded-full px-4 py-2 text-sm font-semibold transition-colors ${
                  active ? "bg-[var(--cine-gold)] text-black" : "bg-white/8 text-white/75 ring-1 ring-white/10 hover:bg-white/15 hover:text-white"
                }`}
              >
                {s.name || `Season ${seasonNumber(s)}`}
              </button>
            );
          })}
        </div>
      )}

      {episodes.length === 0 ? (
        <p className="py-10 text-center text-[var(--cine-muted)]!">No episodes listed for this season.</p>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5">
          {episodes.map((ep) => {
            const current = nowPlaying?.season.id === season?.id && nowPlaying?.episode === ep;
            const started = !current && season ? hasProgress(`ep:${season.id}:${ep}`) : false;
            return (
              <button
                key={ep}
                type="button"
                onClick={() => season && onPlay(season, ep)}
                aria-current={current || undefined}
                className={`group relative aspect-video overflow-hidden rounded-xl bg-[var(--cine-surface)] text-left ring-1 transition duration-300 hover:-translate-y-0.5 ${
                  current ? "ring-2 ring-[var(--cine-gold)]" : "ring-white/10 hover:ring-[var(--cine-gold)]/60"
                }`}
              >
                {poster && (
                  <div aria-hidden className="absolute inset-0 scale-125 bg-cover bg-center opacity-35 blur-lg transition-opacity group-hover:opacity-50" style={{ backgroundImage: `url("${imageSrc(poster)}")` }} />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent" />
                <span className="cine-display absolute right-3 top-1 text-5xl text-white/25 transition-colors group-hover:text-[var(--cine-gold)]/70">
                  {String(ep).padStart(2, "0")}
                </span>
                <span className="absolute inset-0 flex items-center justify-center opacity-0 transition-opacity group-hover:opacity-100">
                  <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white/95 text-black shadow-lg">
                    <Play className="ml-0.5 h-5 w-5 fill-current" />
                  </span>
                </span>
                <span className="absolute bottom-2.5 left-3 right-3">
                  <span className="block text-sm font-semibold text-white">Episode {ep}</span>
                  {current ? (
                    <span className="text-xs font-bold uppercase tracking-wider text-[var(--cine-gold-hi)]">Now playing</span>
                  ) : started ? (
                    <span className="text-xs text-white/60">Started · resume</span>
                  ) : null}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

/** The player saved a position for this episode (see VodPlayer). */
function hasProgress(resumeKey: string) {
  try {
    return Number(localStorage.getItem(`iptv-resume:${resumeKey}`)) > 0;
  } catch {
    return false;
  }
}

function seasonNumber(season: Season): number {
  return Number(String(season.id).split(":")[1]) || Number(season.name?.match(/\d+/)?.[0]) || 0;
}
