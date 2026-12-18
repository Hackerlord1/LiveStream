"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Calendar, Check, ChevronLeft, Play, Plus, Star } from "lucide-react";
import { cleanTitle, formatRating, formatYear, isHd } from "@/lib/iptv-format";
import { toggleMyList, useInMyList, type LibraryItem, type MediaKind } from "@/lib/library";
import { imageSrc } from "@/lib/image-src";
import { PosterImage } from "./cards";
import { moviesHref, titleTier } from "./types";

const TITLE_SIZE = [
  "text-[clamp(2.8rem,7vw,6rem)]",
  "text-[clamp(2.4rem,5.5vw,4.75rem)]",
  "text-[clamp(2rem,4.2vw,3.5rem)]",
] as const;

/** A movie or series as its page receives it. */
export interface TitleData {
  name?: string;
  screenshot_uri?: string;
  backdrop?: string;
  year?: string;
  rating_kinopoisk?: string;
  rating_imdb?: string;
  genres_str?: string;
  description?: string;
  descr?: string;
  director?: string;
  actors?: string;
  age?: string;
  hd?: number | string;
  category_id?: string;
}

/** The title as Continue Watching and My List keep it. */
export function libraryItemFor(item: TitleData, kind: MediaKind, id: string): LibraryItem {
  return {
    kind,
    id,
    name: cleanTitle(item.name),
    poster: item.screenshot_uri,
    year: formatYear(item.year) ?? undefined,
    rating: (formatRating(item.rating_imdb) ?? formatRating(item.rating_kinopoisk)) || undefined,
    categoryId: item.category_id,
  };
}

/**
 * A title's page: backdrop, poster and facts, with the player above them (like a screen)
 * while something plays. `children` go below (a series' seasons and episodes).
 */
export default function TitleView({
  item,
  kind,
  player,
  actions,
  children,
}: {
  item: TitleData;
  kind: MediaKind;
  player?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  const [backdropFailed, setBackdropFailed] = useState(false);
  const title = cleanTitle(item.name);
  const year = formatYear(item.year);
  const rating = formatRating(item.rating_imdb) ?? formatRating(item.rating_kinopoisk);
  const genres = (item.genres_str || "").split(",").map((g) => g.trim()).filter(Boolean);
  const description = item.description || item.descr;
  const backdrop = item.backdrop && !backdropFailed ? item.backdrop : null;
  const tab = kind === "vod" ? "movies" : "shows";

  return (
    <div className="relative">
      {/* Backdrop: the scene image, or the poster blurred into a wash of its colours */}
      <div aria-hidden className="absolute inset-x-0 top-0 h-[92vh] max-h-[1000px] overflow-hidden">
        {backdrop ? (
          // eslint-disable-next-line @next/next/no-img-element -- provider images on arbitrary hosts
          <img src={imageSrc(backdrop)} alt="" onError={() => setBackdropFailed(true)} className="cine-push h-full w-full object-cover object-[center_20%] opacity-70" />
        ) : (
          item.screenshot_uri && (
            <div className="cine-push absolute inset-[-10%] bg-cover bg-center opacity-55 blur-3xl saturate-150" style={{ backgroundImage: `url("${imageSrc(item.screenshot_uri)}")` }} />
          )
        )}
        <div className="absolute inset-0 bg-gradient-to-r from-[var(--cine-bg)] via-[var(--cine-bg)]/70 to-[var(--cine-bg)]/20" />
        <div className="absolute inset-0 bg-gradient-to-t from-[var(--cine-bg)] via-[var(--cine-bg)]/40 to-black/50" />
      </div>

      <div className="relative px-4 pt-24 sm:px-10 sm:pt-28 lg:px-14">
        {player && <div className="cine-fade mx-auto mb-10 max-w-6xl drop-shadow-[0_30px_60px_rgba(0,0,0,0.7)]">{player}</div>}

        <div className={`flex flex-col gap-8 md:flex-row md:items-end lg:gap-12 ${player ? "" : "md:min-h-[62vh]"}`}>
          <div className="cine-rise mx-auto w-48 flex-shrink-0 sm:w-56 md:mx-0 lg:w-72">
            <div className="aspect-[2/3] overflow-hidden rounded-2xl shadow-[0_30px_70px_-20px_rgba(0,0,0,0.95)] ring-1 ring-white/10">
              <PosterImage src={item.screenshot_uri} title={title} />
            </div>
          </div>

          <div className="min-w-0 flex-1 pb-2">
            <Link
              href={moviesHref({ tab })}
              className="cine-rise mb-4 inline-flex items-center gap-1 text-xs font-bold uppercase tracking-[0.3em] text-[var(--cine-gold)]! hover:text-[var(--cine-gold-hi)]!"
            >
              <ChevronLeft className="h-4 w-4" /> {kind === "vod" ? "Movies" : "TV Shows"}
            </Link>
            <h1 className={`cine-display cine-rise ${TITLE_SIZE[titleTier(title)]} drop-shadow-[0_6px_30px_rgba(0,0,0,0.6)] [animation-delay:80ms]`}>
              {title || "Untitled"}
            </h1>

            <div className="cine-rise mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-[15px] font-medium text-white/90 [animation-delay:160ms]">
              {rating && (
                <span className="flex items-center gap-1.5">
                  <Star className="h-4 w-4 fill-[var(--cine-gold-hi)] text-[var(--cine-gold-hi)]" /> {rating}
                </span>
              )}
              {year && (
                <span className="flex items-center gap-1.5">
                  <Calendar className="h-4 w-4" /> {year}
                </span>
              )}
              {item.age && <span className="rounded border border-white/40 px-1.5 text-xs font-bold">{item.age}</span>}
              {isHd(item.hd) && <span className="rounded bg-[var(--cine-gold)] px-1.5 text-xs font-bold text-black">HD</span>}
            </div>

            {genres.length > 0 && (
              <div className="cine-rise mt-4 flex flex-wrap gap-2 [animation-delay:200ms]">
                {genres.map((g) => (
                  <span key={g} className="rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-white/85 ring-1 ring-white/15 backdrop-blur">
                    {g}
                  </span>
                ))}
              </div>
            )}

            {description && (
              <p className="cine-rise mt-5 max-w-3xl text-base leading-relaxed text-white/80! [animation-delay:240ms] sm:text-lg">{description}</p>
            )}

            {(item.director || item.actors) && (
              <dl className="cine-rise mt-5 grid max-w-3xl gap-1.5 text-sm [animation-delay:280ms]">
                {item.director && <Fact label="Director" value={item.director} />}
                {item.actors && <Fact label="Cast" value={item.actors} />}
              </dl>
            )}

            {actions && <div className="cine-rise mt-7 flex flex-wrap items-center gap-3 [animation-delay:320ms]">{actions}</div>}
          </div>
        </div>
      </div>

      {children && <div className="relative mt-14 sm:mt-16">{children}</div>}
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-3">
      <dt className="w-16 flex-shrink-0 font-semibold text-[var(--cine-muted)]">{label}</dt>
      <dd className="line-clamp-2 text-white/80">{value}</dd>
    </div>
  );
}

/** The gold Play button. */
export function PlayButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-2.5 rounded-full bg-[var(--cine-gold)] px-7 py-3.5 text-base font-bold text-black shadow-[0_10px_30px_-8px_rgba(226,174,79,0.6)] transition hover:scale-[1.03] hover:bg-[var(--cine-gold-hi)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
    >
      <Play className="h-5 w-5 fill-current" /> {label}
    </button>
  );
}

/** Adds the title to My List, or takes it off. */
export function MyListToggle({ item }: { item: LibraryItem }) {
  const inList = useInMyList(item);
  return (
    <button
      type="button"
      onClick={() => toggleMyList(item)}
      aria-pressed={inList}
      className="inline-flex items-center gap-2 rounded-full bg-white/12 px-5 py-3.5 text-base font-semibold text-white ring-1 ring-white/20 backdrop-blur-md transition hover:bg-white/20"
    >
      {inList ? <Check className="h-5 w-5 text-[var(--cine-gold-hi)]" /> : <Plus className="h-5 w-5" />}
      {inList ? "In My List" : "My List"}
    </button>
  );
}

/** Loading placeholder in the same layout. */
export function TitleSkeleton() {
  return (
    <div className="flex flex-col gap-8 px-4 pt-28 sm:px-10 md:min-h-[70vh] md:flex-row md:items-end lg:px-14" aria-hidden>
      <div className="cine-skeleton mx-auto aspect-[2/3] w-48 rounded-2xl sm:w-56 md:mx-0 lg:w-72" />
      <div className="flex-1 space-y-4 pb-2">
        <div className="cine-skeleton h-4 w-28 rounded" />
        <div className="cine-skeleton h-20 w-3/4 rounded-lg" />
        <div className="cine-skeleton h-5 w-1/3 rounded" />
        <div className="cine-skeleton h-20 w-full max-w-3xl rounded" />
        <div className="cine-skeleton h-12 w-64 rounded-full" />
      </div>
    </div>
  );
}

/** "Not found" / error, in the cinema style. */
export function TitleMissing({ kind, onRetry }: { kind: MediaKind; onRetry: () => void }) {
  return (
    <div className="flex min-h-[80vh] flex-col items-center justify-center px-6 text-center">
      <p className="cine-display text-5xl">{kind === "vod" ? "Movie not found" : "Show not found"}</p>
      <p className="mt-2 max-w-sm text-[var(--cine-muted)]!">It may have been removed, or the catalogue is still loading.</p>
      <div className="mt-6 flex gap-3">
        <button type="button" onClick={onRetry} className="rounded-full bg-[var(--cine-gold)] px-6 py-3 font-bold text-black hover:bg-[var(--cine-gold-hi)]">
          Try again
        </button>
        <Link href={moviesHref({ tab: kind === "vod" ? "movies" : "shows" })} className="rounded-full bg-white/10 px-6 py-3 font-semibold text-white! ring-1 ring-white/15 hover:bg-white/15">
          Browse
        </Link>
      </div>
    </div>
  );
}
