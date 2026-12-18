"use client";

import { useChristmas } from "./season";

/**
 * A small Santa hat perched on the first letter of the wordmark, in the Christmas season.
 * Put it inside the wordmark's text element, which must be `relative`.
 */
export default function SantaHat() {
  if (!useChristmas()) return null;
  return (
    <svg
      aria-hidden
      viewBox="0 0 64 48"
      className="pointer-events-none absolute -left-[0.32em] -top-[0.62em] h-[0.95em] w-[1.27em] -rotate-[18deg] drop-shadow-[0_2px_3px_rgba(0,0,0,0.35)]"
    >
      {/* Hat, flopping over to the right */}
      <path d="M8 36 C14 18 26 6 40 6 C50 6 56 14 58 24 C52 18 46 17 42 20 C40 26 40 32 42 36 Z" fill="#d42a2f" />
      <path d="M40 6 C50 6 56 14 58 24 C54 20 50 18 46 18 C46 12 44 8 40 6 Z" fill="#a91d22" />
      {/* Fur brim and pom-pom */}
      <rect x="4" y="33" width="42" height="11" rx="5.5" fill="#fbfbf8" />
      <circle cx="58" cy="26" r="6" fill="#fbfbf8" />
    </svg>
  );
}
