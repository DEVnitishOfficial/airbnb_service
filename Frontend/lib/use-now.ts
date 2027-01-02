"use client";

import { useSyncExternalStore } from "react";

// The current time in whole seconds, ticking once a second, for countdowns.
// null on the server and during hydration, so no time is baked into the HTML.

function subscribe(onTick: () => void) {
  const timer = setInterval(onTick, 1000);
  return () => clearInterval(timer);
}
const nowSeconds = () => Math.floor(Date.now() / 1000);

export function useNowSeconds(): number | null {
  return useSyncExternalStore(subscribe, nowSeconds, () => null);
}
