"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Calendar, Check, Info, Play, Plus, Star, Tag } from "lucide-react";
import { cleanTitle, formatYear } from "@/lib/iptv-format";
import { toggleMyList, useInMyList } from "@/lib/library";
import { imageSrc } from "@/lib/image-src";
import { kindOf, ratingOf, titleHref, titleTier, toLibraryItem, type BrowseItem } from "./types";

const HERO_TITLE_SIZE = [
  "text-[clamp(3.2rem,9vw,7.5rem)]",
  "text-[clamp(2.8rem,7vw,5.75rem)]",
  "text-[clamp(2.3rem,5.2vw,4.25rem)]",
] as const;

const SLIDE_MS = 9000;

/** The big rotating feature at the top of the page. */
export default function Hero({ slides }: { slides: BrowseItem[] }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const count = slides.length;

  useEffect(() => {
    if (paused || count < 2) return;
    const timer = setTimeout(() => setIndex((i) => (i + 1) % count), SLIDE_MS);
    return () => clearTimeout(timer);
  }, [index, paused, count]);

  if (count === 0) return <div className="h-28" />;
  const slide = slides[Math.min(index, count - 1)];

  return (
    <section
      // At least a screenful, and taller when the text needs it (a long title on a short screen)
      className="relative flex min-h-[max(560px,86svh)] sm:min-h-[max(560px,min(92vh,1000px))] w-full flex-col overflow-hidden"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      aria-roledescription="carousel"
      aria-label="Featured"
    >
      {/* Keyed by slide so the image and text animate in afresh */}
      <Slide key={`${slide.kind}:${slide.id}`} item={slide} />

      {count > 1 && (
        <div className="absolute bottom-28 right-4 z-20 flex items-center gap-2 sm:bottom-32 sm:right-10 lg:right-14">
          {slides.map((s, i) => (
            <button
              key={`${s.kind}:${s.id}`}
              type="button"
              onClick={() => setIndex(i)}
              aria-label={`Show ${cleanTitle(s.name)}`}
              aria-current={i === index || undefined}
              className={`h-2 rounded-full transition-all duration-500 ${i === index ? "w-8 bg-white" : "w-2 bg-white/45 hover:bg-white/80"}`}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function Slide({ item }: { item: BrowseItem }) {
  const kind = kindOf(item);
  const title = cleanTitle(item.name);
  const year = formatYear(item.year);
  const rating = ratingOf(item);
  const genre = item.genres_str?.split(",")[0]?.trim();
  const inList = useInMyList({ kind, id: String(item.id) });
  const href = titleHref(kind, item.id);
  const playHref = kind === "vod" ? `${href}?play=1` : href;
  const [backdropFailed, setBackdropFailed] = useState(false);
  const backdrop = item.backdrop && !backdropFailed ? item.backdrop : null;

  return (
    <>
      {/* Backdrop: the wide scene image when there is one, otherwise the poster enlarged
          and blurred, with the sharp poster displayed on the right like a one-sheet */}
      <div className="absolute inset-0">
        {backdrop ? (
          // eslint-disable-next-line @next/next/no-img-element -- provider images on arbitrary hosts
          <img src={imageSrc(backdrop)} alt="" onError={() => setBackdropFailed(true)} className="cine-push h-full w-full object-cover object-[center_20%]" />
        ) : (
          item.screenshot_uri && (
            <div
              aria-hidden
              className="cine-push absolute inset-[-10%] bg-cover bg-center opacity-70 blur-3xl saturate-150"
              style={{ backgroundImage: `url("${imageSrc(item.screenshot_uri)}")` }}
            />
          )
        )}
      </div>
      {!backdrop && item.screenshot_uri && (
        <div className="cine-fade absolute right-[8%] top-1/2 hidden w-[24vw] max-w-[360px] -translate-y-[55%] lg:block">
          <div className="aspect-[2/3] rotate-[2deg] overflow-hidden rounded-2xl shadow-[0_40px_80px_-20px_rgba(0,0,0,0.9)] ring-1 ring-white/15">
            {/* eslint-disable-next-line @next/next/no-img-element -- provider images on arbitrary hosts */}
            <img src={imageSrc(item.screenshot_uri)} alt="" className="h-full w-full object-cover" />
          </div>
        </div>
      )}

      {/* Shade: dark behind the text, fading into the page below */}
      <div className="absolute inset-0 bg-gradient-to-r from-[var(--cine-bg)] via-[var(--cine-bg)]/60 to-transparent" />
      <div className="absolute inset-0 bg-gradient-to-t from-[var(--cine-bg)] via-transparent to-black/50" />
      <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-[var(--cine-bg)] to-transparent" />

      <div className="relative z-10 flex max-w-3xl flex-1 flex-col justify-end px-4 pb-36 pt-24 sm:px-10 sm:pb-40 lg:px-14">
        <p className="cine-rise mb-3 flex items-center gap-3 text-xs font-bold uppercase tracking-[0.3em] text-[var(--cine-gold)]!">
          <span className="h-px w-8 bg-[var(--cine-gold)]" />
          {kind === "vod" ? "Featured film" : "Featured series"}
        </p>
        <h1 className={`cine-display cine-rise line-clamp-3 ${HERO_TITLE_SIZE[titleTier(title)]} text-white drop-shadow-[0_6px_30px_rgba(0,0,0,0.6)] [animation-delay:80ms]`}>
          {title}
        </h1>

        <div className="cine-rise mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-[15px] font-medium text-white/90 [animation-delay:160ms] sm:text-base">
          {rating && (
            <span className="flex items-center gap-1.5">
              <Star className="h-4 w-4 fill-[var(--cine-gold-hi)] text-[var(--cine-gold-hi)]" /> {rating}
            </span>
          )}
          {rating && (year || genre) && <span className="text-white/40">•</span>}
          {year && (
            <span className="flex items-center gap-1.5">
              <Calendar className="h-4 w-4" /> {year}
            </span>
          )}
          {year && genre && <span className="text-white/40">•</span>}
          {genre && (
            <span className="flex items-center gap-1.5">
              <Tag className="h-4 w-4" /> {genre}
            </span>
          )}
        </div>

        {item.description && (
          <p className="cine-rise mt-5 line-clamp-2 max-w-2xl sm:line-clamp-3 text-base leading-relaxed text-white/80! [animation-delay:240ms] sm:text-lg">
            {item.description}
          </p>
        )}

        <div className="cine-rise mt-7 flex items-center gap-3 [animation-delay:320ms]">
          <Link
            href={playHref}
            className="inline-flex items-center gap-2.5 rounded-full bg-[var(--cine-gold)] px-7 py-3.5 text-base font-bold text-black! shadow-[0_10px_30px_-8px_rgba(226,174,79,0.6)] transition hover:scale-[1.03] hover:bg-[var(--cine-gold-hi)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <Play className="h-5 w-5 fill-current" /> Play
          </Link>
          <div className="flex items-center rounded-full bg-white/15 ring-1 ring-white/20 backdrop-blur-md">
            <button
              type="button"
              onClick={() => toggleMyList(toLibraryItem(item, kind))}
              aria-label={inList ? "Remove from My List" : "Add to My List"}
              title={inList ? "In My List" : "Add to My List"}
              className="flex h-12 w-14 items-center justify-center rounded-l-full text-white transition hover:bg-white/15"
            >
              {inList ? <Check className="h-5 w-5 text-[var(--cine-gold-hi)]" /> : <Plus className="h-5 w-5" />}
            </button>
            <span className="h-6 w-px bg-white/25" />
            <Link
              href={href}
              aria-label="More info"
              title="More info"
              className="flex h-12 w-14 items-center justify-center rounded-r-full text-white! transition hover:bg-white/15"
            >
              <Info className="h-5 w-5" />
            </Link>
          </div>
        </div>
      </div>
    </>
  );
}

export function HeroSkeleton() {
  return (
    <div className="relative flex min-h-[max(560px,86svh)] sm:min-h-[max(560px,min(92vh,1000px))] flex-col" aria-hidden>
      <div className="absolute inset-0 bg-gradient-to-b from-[var(--cine-surface)] to-[var(--cine-bg)]" />
      <div className="relative flex max-w-3xl flex-1 flex-col justify-end gap-4 px-4 pb-40 sm:px-10 lg:px-14">
        <div className="cine-skeleton h-4 w-40 rounded" />
        <div className="cine-skeleton h-20 w-4/5 rounded-lg" />
        <div className="cine-skeleton h-5 w-1/2 rounded" />
        <div className="cine-skeleton h-16 w-full rounded" />
        <div className="cine-skeleton h-12 w-64 rounded-full" />
      </div>
    </div>
  );
}
