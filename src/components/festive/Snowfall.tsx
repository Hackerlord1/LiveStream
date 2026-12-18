"use client";

import { usePathname } from "next/navigation";
import { useChristmas } from "./season";
import "./festive.css";

const FLAKES = 40;

// Varied flakes from a fixed hash (the same on every visit), spread evenly over the width
const flakes = Array.from({ length: FLAKES }, (_, i) => {
  const r = (n: number) => {
    const x = Math.sin(i * 12.9898 + n * 78.233) * 43758.5453;
    return x - Math.floor(x);
  };
  return {
    left: `${(((i + r(1)) / FLAKES) * 100).toFixed(2)}%`,
    size: 2 + Math.round(r(2) * 4),
    duration: 10 + r(3) * 14,
    delay: -r(4) * 24,
    opacity: 0.35 + r(5) * 0.5,
  };
});

/** Gentle snowfall over the page in the Christmas season; never over a video player. */
export default function Snowfall() {
  const christmas = useChristmas();
  const pathname = usePathname() ?? "";
  if (!christmas || /\/(watch|match)\//.test(pathname)) return null;
  return (
    <div aria-hidden className="festive-snow">
      {flakes.map((f, i) => (
        <span
          key={i}
          style={{
            left: f.left,
            width: f.size,
            height: f.size,
            opacity: f.opacity,
            animationDuration: `${f.duration}s`,
            animationDelay: `${f.delay}s`,
          }}
        />
      ))}
    </div>
  );
}
