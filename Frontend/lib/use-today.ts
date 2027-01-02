"use client";

import { useSyncExternalStore } from "react";
import { today } from "./dates";

// The date has no change event worth subscribing to: a page left open past
// midnight picks up the new day on its next render.
const subscribe = () => () => {};

/**
 * Today in the visitor's time zone, once the page runs in the browser ("" on
 * the server render and during hydration). The server's clock and zone may
 * differ from the visitor's, so it is never baked into the HTML.
 */
export function useToday(): string {
  return useSyncExternalStore(subscribe, today, () => "");
}
