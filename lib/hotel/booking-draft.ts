import type { HotelAvailability, HotelAvailabilityRateOption, HotelBookingCreateInput } from "./types";

export const UNASSIGNED_HOTEL_ROOM = "unassigned";

export interface HotelRoomBookingDraft {
  key: string;
  roomTypeId: string;
  ratePlanId: string;
  assignedRoomId: string;
  adults: string;
  children: string;
  occupantNames: string[];
  rateMode: "standard" | "percent" | "custom";
  rateValue: string;
  rateReason: string;
}

export function newHotelRoomDraft(
  key: string,
  roomTypeId = "",
  ratePlanId = "",
  assignedRoomId = UNASSIGNED_HOTEL_ROOM,
): HotelRoomBookingDraft {
  return {
    key,
    roomTypeId,
    ratePlanId,
    assignedRoomId,
    adults: "1",
    children: "0",
    occupantNames: [],
    rateMode: "standard",
    rateValue: "",
    rateReason: "",
  };
}

export function quoteHotelRoomRate(
  draft: HotelRoomBookingDraft,
  option?: HotelAvailabilityRateOption,
) {
  const standardCents = option?.nightly_rates.map((rate) => Math.round(Number(rate) * 100)) ?? [];
  const standardTotal = standardCents.reduce((sum, cents) => sum + cents, 0) / 100;
  let nightlyCents = standardCents;
  let error: string | null = null;
  if (!standardCents.length || standardCents.some((cents) => !Number.isSafeInteger(cents) || cents < 0)) {
    error = "Select an available booking option.";
    nightlyCents = [];
  } else if (draft.rateMode !== "standard") {
    const value = Number(draft.rateValue);
    if (!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(draft.rateValue.trim())
      || !Number.isFinite(value) || value < 0
      || value > (draft.rateMode === "percent" ? 100 : 9999999999.99)) {
      error = draft.rateMode === "percent"
        ? "Enter a discount from 0 to 100, with at most 2 decimal places."
        : "Enter a nightly rate from 0 to 9,999,999,999.99, with at most 2 decimal places.";
      nightlyCents = [];
    } else {
      // Integer arithmetic keeps the preview aligned with the server's per-night half-up rounding.
      nightlyCents = standardCents.map((cents) => draft.rateMode === "custom"
        ? Math.round(value * 100)
        : Number((BigInt(cents) * BigInt(10000 - Math.round(value * 100)) + BigInt(5000)) / BigInt(10000)));
      if (draft.rateReason.trim().length < 3 || draft.rateReason.trim().length > 500) {
        error = "Enter a reason between 3 and 500 characters.";
      }
    }
  }
  let total = nightlyCents.length ? nightlyCents.reduce((sum, cents) => sum + cents, 0) / 100 : null;
  if (total !== null && total > 9999999999.99) {
    error = "The room total exceeds 9,999,999,999.99. Enter a lower rate.";
    total = null;
  }
  return { standardTotal, total, nightlyRates: nightlyCents.map((cents) => cents / 100), error };
}

export function roomTypeSelectionCount(
  drafts: HotelRoomBookingDraft[],
  roomTypeId: string,
  exceptKey?: string,
): number {
  return drafts.filter(
    (draft) => draft.key !== exceptKey && draft.roomTypeId === roomTypeId,
  ).length;
}

export function buildHotelBookingRooms(
  drafts: HotelRoomBookingDraft[],
  availability: HotelAvailability,
  primaryGuest: { name: string; phone?: string | null; email?: string | null },
): HotelBookingCreateInput["rooms"] {
  if (!drafts.length) throw new Error("Add at least one room.");
  const assigned = drafts
    .map((draft) => draft.assignedRoomId)
    .filter((roomId) => roomId !== UNASSIGNED_HOTEL_ROOM);
  if (new Set(assigned).size !== assigned.length) {
    throw new Error("A room can only be selected once.");
  }

  const selectedByType = new Map<string, number>();
  return drafts.map((draft, index) => {
    const row = availability.room_types.find(
      (candidate) => String(candidate.room_type.id) === draft.roomTypeId,
    );
    if (!row) throw new Error(`Select a room type for room ${index + 1}.`);
    const rateOption = row.rate_options.find(
      (candidate) => String(candidate.rate_plan.id) === draft.ratePlanId,
    );
    if (!rateOption) throw new Error(`Select a booking option for room ${index + 1}.`);
    const quote = quoteHotelRoomRate(draft, rateOption);
    if (quote.error) throw new Error(`Room ${index + 1}: ${quote.error}`);
    const selected = (selectedByType.get(draft.roomTypeId) ?? 0) + 1;
    selectedByType.set(draft.roomTypeId, selected);
    if (selected > row.available_inventory) {
      throw new Error(`Only ${row.available_inventory} ${row.room_type.name} room(s) are available.`);
    }

    const adults = Math.max(1, Number(draft.adults || 1));
    const children = Math.max(0, Number(draft.children || 0));
    if (adults > row.room_type.max_adults || children > row.room_type.max_children) {
      throw new Error(`Room ${index + 1} exceeds ${row.room_type.name} occupancy limits.`);
    }
    const namedOccupants = draft.occupantNames.map((name) => name.trim()).filter(Boolean);
    const primaryAdultSlots = index === 0 ? 1 : 0;
    const guests: NonNullable<HotelBookingCreateInput["rooms"][number]["guests"]> =
      namedOccupants.map((name, occupantIndex) => ({
        name,
        guest_type: occupantIndex < adults - primaryAdultSlots ? "adult" : "child",
        is_primary: false,
      }));
    if (index === 0) {
      guests.unshift({
        name: primaryGuest.name.trim(),
        phone: primaryGuest.phone || null,
        email: primaryGuest.email || null,
        guest_type: "adult",
        is_primary: true,
      });
    }
    if (guests.length > adults + children) {
      throw new Error(`Room ${index + 1} has more named occupants than its occupancy.`);
    }

    return {
      room_type_id: row.room_type.id,
      rate_plan_id: rateOption.rate_plan.id,
      ...(draft.rateMode !== "standard" ? {
        rate_adjustment: {
          mode: draft.rateMode,
          value: Number(draft.rateValue),
          reason: draft.rateReason.trim(),
          expected_nightly_rates: rateOption.nightly_rates.map(Number),
        },
      } : {}),
      assigned_room_id:
        draft.assignedRoomId === UNASSIGNED_HOTEL_ROOM
          ? null
          : Number(draft.assignedRoomId),
      adults,
      children,
      guests,
    };
  });
}
