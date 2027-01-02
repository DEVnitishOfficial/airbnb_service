import type { RoomCategory } from "@/lib/api/schemas";

// What each room type is called, on the hotel page, at checkout and in trips.
export const ROOM_LABELS: Record<RoomCategory["roomType"], { name: string; detail: string }> = {
  SINGLE: { name: "Single room", detail: "1 single bed" },
  DOUBLE: { name: "Double room", detail: "1 double bed" },
  FAMILY: { name: "Family room", detail: "Space for 4" },
  DELUXE: { name: "Deluxe room", detail: "1 king bed" },
  SUITE: { name: "Suite", detail: "Separate living area" },
};
