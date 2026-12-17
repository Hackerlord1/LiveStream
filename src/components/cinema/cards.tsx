"use client";

import Link from "next/link";
import { useState } from "react";
import { Play, Star, X } from "lucide-react";
import { cleanTitle, formatYear } from "@/lib/iptv-format";
import { forgetWatching, type HistoryEntry, type MediaKind } from "@/lib/library";
import { imageSrc } from "@/lib/image-src";
import { kindOf, ratingOf, titleHref, type BrowseItem } from "./types";

/** Poster image, or the title set in poster lettering when there's none (or it fails). */
export function PosterImage({ src, title, className = "" }: { src?: string; title: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <div
        className={`flex h-full w-full items-end bg-gradient-to-br from-[#2a2117] via-[#16130f] to-[#0b0a08] p-3 ${className}`}
        aria-hidden
      >
        <span className="cine-display line-clamp-4 text-2xl text-[var(--cine-gold)]/80">{title}</span>
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- posters come from the provider's own hosts
    <img src={imageSrc(src)} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} className={`h-full w-full object-cover ${className}`} />
  );
}

/** Portrait poster: lifts and shows a play button, year and rating on hover. */
export function PosterCard({
  item,
  fallbackKind,
  showKind = false,
  className = "w-[38vw] max-w-[200px] sm:w-[180px] lg:w-[200px]",
}: {
  item: BrowseItem;
  fallbackKind?: MediaKind;
  /** Label series as such (rows that mix movies and shows) */
  showKind?: boolean;
  className?: string;
}) {
  const kind = kindOf(item, fallbackKind);
  const title = cleanTitle(item.name);
  const year = formatYear(item.year);
  const rating = ratingOf(item);

  return (
    <Link
      href={titleHref(kind, item.id)}
      className={`group relative block flex-shrink-0 outline-none ${className}`}
      title={title}
    >
      <div className="relative aspect-[2/3] overflow-hidden rounded-xl bg-[var(--cine-surface)] shadow-[0_10px_30px_-12px_rgba(0,0,0,0.9)] ring-1 ring-white/5 transition duration-300 ease-out group-hover:-translate-y-1 group-hover:scale-[1.03] group-hover:shadow-[0_18px_40px_-14px_rgba(226,174,79,0.35)] group-hover:ring-[var(--cine-gold)]/60 group-focus-visible:ring-2 group-focus-visible:ring-[var(--cine-gold)]">
        <PosterImage src={item.screenshot_uri} title={title} />
        {showKind && kind === "series" && (
          <span className="absolute left-2 top-2 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[var(--cine-gold)] backdrop-blur">
            Series
          </span>
        )}
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-gradient-to-t from-black/90 via-black/40 to-black/10 p-3 text-center opacity-0 transition-opacity duration-300 group-hover:opacity-100 group-focus-visible:opacity-100">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white/95 text-black shadow-lg">
            <Play className="ml-0.5 h-5 w-5 fill-current" />
          </span>
          <span className="line-clamp-2 text-sm font-semibold">{title}</span>
          {(year || rating) && (
            <span className="flex items-center gap-1.5 text-xs text-white/80">
              {year}
              {rating && (
                <span className="flex items-center gap-0.5 text-[var(--cine-gold-hi)]">
                  <Star className="h-3 w-3 fill-current" /> {rating}
                </span>
              )}
            </span>
          )}
        </div>
      </div>
    </Link>
  );
}

/** Top 10: a huge outlined rank with the poster overlapping it. */
export function RankCard({ item, rank }: { item: BrowseItem; rank: number }) {
  return (
    <div className="relative flex w-[66vw] max-w-[300px] flex-shrink-0 items-end sm:w-[300px]">
      <span aria-hidden className="cine-rank pointer-events-none absolute bottom-0 left-0 select-none text-[11rem] sm:text-[13rem]">
        {rank}
      </span>
      <PosterCard item={item} showKind className="relative ml-[34%] w-[66%]" />
    </div>
  );
}

function timeLeft(entry: HistoryEntry) {
  if (!entry.duration || entry.position >= entry.duration) return null;
  const minutes = Math.max(1, Math.round((entry.duration - entry.position) / 60));
  return minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m left` : `${minutes}m left`;
}

/** Continue Watching: a wide card with the saved progress. */
export function ContinueCard({ entry }: { entry: HistoryEntry }) {
  const percent = entry.duration ? Math.min(100, (entry.position / entry.duration) * 100) : 0;
  const detail = [entry.label, timeLeft(entry)].filter(Boolean).join(" · ");
  return (
    <div className="group relative w-[78vw] max-w-[360px] flex-shrink-0 sm:w-[340px]">
      <Link href={entry.href} className="block outline-none" title={`Continue ${entry.name}`}>
        <div className="relative aspect-video overflow-hidden rounded-xl bg-[var(--cine-surface)] ring-1 ring-white/5 transition duration-300 group-hover:ring-[var(--cine-gold)]/60 group-focus-visible:ring-2 group-focus-visible:ring-[var(--cine-gold)]">
          {/* The poster, blurred to fill the frame, with the sharp poster on the left */}
          {entry.poster && (
            <div aria-hidden className="absolute inset-0 scale-125 bg-cover bg-center opacity-60 blur-xl" style={{ backgroundImage: `url("${imageSrc(entry.poster)}")` }} />
          )}
          <div className="absolute inset-0 bg-gradient-to-r from-black/80 via-black/40 to-transparent" />
          <div className="absolute inset-y-3 left-3 aspect-[2/3] overflow-hidden rounded-md shadow-xl ring-1 ring-white/10">
            <PosterImage src={entry.poster} title={entry.name} />
          </div>
          <div className="absolute inset-0 flex items-center justify-center opacity-0 transition-opacity group-hover:opacity-100">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white/95 text-black shadow-lg">
              <Play className="ml-0.5 h-5 w-5 fill-current" />
            </span>
          </div>
          <span className="cine-display absolute bottom-4 right-4 max-w-[45%] text-right text-2xl leading-none text-white drop-shadow-lg">
            {entry.name}
          </span>
          <div className="absolute inset-x-0 bottom-0 h-1 bg-white/15">
            <div className="h-full bg-[var(--cine-gold)]" style={{ width: `${percent}%` }} />
          </div>
        </div>
        <p className="mt-2.5 truncate text-[15px] font-semibold text-[var(--cine-text)]!">{entry.name}</p>
        {detail && <p className="text-sm text-[var(--cine-muted)]!">{detail}</p>}
      </Link>
      <button
        type="button"
        onClick={() => forgetWatching(entry)}
        aria-label={`Remove ${entry.name} from Continue Watching`}
        className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/70 text-white/80 opacity-0 backdrop-blur transition hover:text-white focus-visible:opacity-100 group-hover:opacity-100"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
