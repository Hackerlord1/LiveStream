"use client";

import { useChristmas } from "@/components/festive/season";

/**
 * Soft blurred glows behind the page that drift and fade into one another, so the
 * background slowly changes colour. Christmas colours in the season.
 */
export default function Ambient() {
  const christmas = useChristmas();
  return (
    <div aria-hidden className={`cine-ambient${christmas ? " is-christmas" : ""}`}>
      <span />
      <span />
      <span />
      <span />
    </div>
  );
}
