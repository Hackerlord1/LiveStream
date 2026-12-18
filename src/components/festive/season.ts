"use client";

import { useSyncExternalStore } from "react";

/** Christmas decorations show from 1 December to 6 January (Epiphany), every year. */
export function isChristmasSeason(date: Date): boolean {
  const month = date.getMonth();
  return month === 11 || (month === 0 && date.getDate() <= 6);
}

const noSubscribe = () => () => {};

/**
 * Whether it's the Christmas season on the visitor's clock. False while server rendering and
 * hydrating (the server can't know the visitor's date), then the real value.
 */
export function useChristmas(): boolean {
  return useSyncExternalStore(noSubscribe, () => isChristmasSeason(new Date()), () => false);
}
