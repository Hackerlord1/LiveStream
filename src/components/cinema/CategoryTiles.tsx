"use client";

import Link from "next/link";
import {
  Baby,
  BookOpen,
  Clapperboard,
  Drama,
  Dumbbell,
  Film,
  Flag,
  Mic,
  Music,
  Snowflake,
  Sparkles,
  Swords,
  Theater,
  Trophy,
  Tv,
  type LucideIcon,
} from "lucide-react";
import { formatCount } from "@/lib/iptv-format";
import { moviesHref, type CategoryTile } from "./types";
import { Row } from "./Row";
import { PosterImage } from "./cards";

const ICONS: [RegExp, LucideIcon][] = [
  [/christmas/i, Snowflake],
  [/kid|kinder|cartoon/i, Baby],
  [/anime/i, Sparkles],
  [/documentar/i, BookOpen],
  [/stand-?up|comedy/i, Mic],
  [/concert|songs|spectacle/i, Music],
  [/boxing|ufc/i, Swords],
  [/sport|formul/i, Trophy],
  [/fitness/i, Dumbbell],
  [/islamic/i, Theater],
  [/old|classic/i, Drama],
  [/tv shows/i, Tv],
  [/latest/i, Clapperboard],
];

// Deep, warm cinema tones; each category always gets the same one
const TONES = [
  "from-[#7a1f23] to-[#2a0b0c]",
  "from-[#8a5a17] to-[#2b1c07]",
  "from-[#1f4a5a] to-[#0a1a20]",
  "from-[#4b2a6b] to-[#160b22]",
  "from-[#2d5a3a] to-[#0b1d12]",
  "from-[#6b3a1f] to-[#20110a]",
  "from-[#3a3f6b] to-[#10122a]",
];

function toneFor(text: string) {
  let hash = 0;
  for (const ch of text) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
  return TONES[Math.abs(hash) % TONES.length];
}

function iconFor(tile: CategoryTile): LucideIcon {
  const match = ICONS.find(([re]) => re.test(tile.title));
  if (match) return match[1];
  return tile.lang && tile.lang !== "EN" ? Flag : tile.kind === "series" ? Tv : Film;
}

// Where each poster in the fanned stack sits: back left, back right, then front
const FAN = [
  "left-[8%] top-[14%] -rotate-[9deg] group-hover:-rotate-[14deg] group-hover:-translate-x-1.5",
  "right-[8%] top-[14%] rotate-[9deg] group-hover:rotate-[14deg] group-hover:translate-x-1.5",
  "left-1/2 top-[8%] -translate-x-1/2 group-hover:-translate-y-1",
];

/** The category's posters fanned out, front one best; the icon when it has none. */
function PosterFan({ tile, Icon }: { tile: CategoryTile; Icon: LucideIcon }) {
  // Each picture once (older servers could send the same poster twice)
  const posters = [...new Set(tile.posters ?? [])];
  if (posters.length === 0) {
    return <Icon className="h-10 w-10 text-white/90 drop-shadow transition-transform duration-300 group-hover:scale-110" strokeWidth={1.6} />;
  }
  // Best poster goes last so it's drawn in front
  const order = posters.length === 1 ? [posters[0]] : [...posters.slice(1), posters[0]];
  const slots = FAN.slice(FAN.length - order.length);
  return (
    <>
      {order.map((src, i) => (
        <div
          key={src}
          className={`absolute aspect-[2/3] w-[46%] overflow-hidden rounded-md shadow-[0_8px_20px_rgba(0,0,0,0.6)] ring-1 ring-black/40 transition-transform duration-300 ${slots[i]}`}
        >
          <PosterImage src={src} title={tile.title} />
        </div>
      ))}
      <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/85 to-transparent" aria-hidden />
      <Icon className="absolute bottom-2 left-2 h-4 w-4 text-[var(--cine-gold-hi)]" strokeWidth={2} aria-hidden />
    </>
  );
}

/** "Browse by category": tiles showing a fan of each category's own posters. */
export default function CategoryTiles({ tiles, title = "Browse by Category" }: { tiles: CategoryTile[]; title?: string }) {
  if (tiles.length === 0) return null;
  return (
    <Row title={title} gap="gap-3 sm:gap-5">
      {tiles.map((tile) => (
        <Link
          key={`${tile.kind}:${tile.id}`}
          href={moviesHref({ tab: tile.kind === "vod" ? "movies" : "shows", cat: tile.id })}
          className="group w-[128px] flex-shrink-0 text-center outline-none sm:w-[148px]"
        >
          <div
            className={`relative mx-auto flex aspect-[4/5] w-full items-center justify-center overflow-hidden rounded-2xl bg-gradient-to-br ${toneFor(tile.title + tile.kind)} ring-1 ring-white/10 transition duration-300 group-hover:-translate-y-1 group-hover:ring-[var(--cine-gold)]/70 group-focus-visible:ring-2 group-focus-visible:ring-[var(--cine-gold)]`}
          >
            <PosterFan tile={tile} Icon={iconFor(tile)} />
            {tile.lang && (
              <span className="absolute left-2 top-2 z-10 rounded bg-black/60 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-[var(--cine-gold-hi)]">
                {tile.lang}
              </span>
            )}
            <span className="absolute bottom-2 right-2 z-10 text-[10px] font-semibold uppercase tracking-wider text-white/70">
              {tile.kind === "vod" ? "Films" : "Series"}
            </span>
          </div>
          <p className="mt-2 line-clamp-2 text-[13px] font-semibold leading-tight text-[var(--cine-text)]/90! group-hover:text-[var(--cine-gold-hi)]!">
            {tile.title}
          </p>
          <p className="text-[11px] text-[var(--cine-muted)]!">{formatCount(tile.count)}</p>
        </Link>
      ))}
    </Row>
  );
}
