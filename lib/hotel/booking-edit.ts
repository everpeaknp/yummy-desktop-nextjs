import { addDays, format, parseISO } from "date-fns";
import {
  newHotelRoomDraft,
  quoteHotelRoomRate,
  UNASSIGNED_HOTEL_ROOM,
  type HotelRoomBookingDraft,
} from "./booking-draft";
import type {
  HotelAvailability,
  HotelAvailabilityRateOption,
  HotelBooking,
  HotelBookingRevisionInput,
  HotelBookingRoom,
} from "./types";

export function bookedRoomDraft(room: HotelBookingRoom): HotelRoomBookingDraft {
  return {
    ...newHotelRoomDraft(
      String(room.id),
      String(room.room_type_id),
      room.rate_plan_id ? String(room.rate_plan_id) : "",
      room.assigned_room_id ? String(room.assigned_room_id) : undefined,
    ),
    adults: String(room.adults),
    children: String(room.children),
  };
}

export function revisionRateOption(
  draft: HotelRoomBookingDraft,
  room: HotelBookingRoom,
  option: HotelAvailabilityRateOption,
  arrival: string,
  keep: boolean,
): HotelAvailabilityRateOption {
  const sameContract =
    String(room.room_type_id) === draft.roomTypeId &&
    String(room.rate_plan_id) === draft.ratePlanId;
  const booked = new Map(
    room.nights.map((night) => [night.stay_date, Number(night.unit_rate)]),
  );
  const rates = option.nightly_rates.map((rate, index) =>
    keep && sameContract
      ? (booked.get(format(addDays(parseISO(arrival), index), "yyyy-MM-dd")) ??
        Number(rate))
      : Number(rate),
  );
  return {
    ...option,
    rate_plan: String(room.rate_plan_id) === draft.ratePlanId ? {
      ...option.rate_plan,
      early_departure_policy: room.early_departure_policy,
      early_departure_value: room.early_departure_value,
    } : option.rate_plan,
    nightly_rates: rates,
    stay_total: rates.reduce((sum, rate) => sum + rate, 0),
  };
}

export function buildBookingRevision(
  booking: HotelBooking,
  drafts: HotelRoomBookingDraft[],
  availability: HotelAvailability | null,
  arrival: string,
  departure: string,
  keep: boolean,
  reason: string,
): HotelBookingRevisionInput {
  if (!arrival || departure <= arrival)
    throw new Error("Departure must be after arrival.");
  if (
    !availability ||
    availability.arrival_date !== arrival ||
    availability.departure_date !== departure
  )
    throw new Error("Wait for room availability to refresh.");
  if (reason.trim().length < 3 || reason.trim().length > 500)
    throw new Error("Enter a change reason between 3 and 500 characters.");
  const physical = drafts
    .map((room) => room.assignedRoomId)
    .filter((id) => id !== UNASSIGNED_HOTEL_ROOM);
  if (new Set(physical).size !== physical.length)
    throw new Error("A physical room can only be selected once.");
  const rooms = drafts.map((draft) => {
    const room = booking.rooms.find((room) => String(room.id) === draft.key);
    const row = availability.room_types.find(
      (row) => String(row.room_type.id) === draft.roomTypeId,
    );
    const rawOption = row?.rate_options.find(
      (option) => String(option.rate_plan.id) === draft.ratePlanId,
    );
    if (!room || !row || !rawOption)
      throw new Error(
        "Select an available room type and booking option for every room.",
      );
    if (
      drafts.filter((room) => room.roomTypeId === draft.roomTypeId).length >
      row.available_inventory
    )
      throw new Error(`Not enough ${row.room_type.name} rooms are available.`);
    if (
      draft.assignedRoomId !== UNASSIGNED_HOTEL_ROOM &&
      !row.available_rooms.some(
        (room) => String(room.id) === draft.assignedRoomId,
      )
    )
      throw new Error(
        "A selected physical room is unavailable. Choose another room.",
      );
    const adults = Number(draft.adults),
      children = Number(draft.children);
    if (
      !Number.isInteger(adults) ||
      !Number.isInteger(children) ||
      adults < 1 ||
      children < 0 ||
      adults > row.room_type.max_adults ||
      children > row.room_type.max_children
    )
      throw new Error("Check the room occupancy limits.");
    const option = revisionRateOption(draft, room, rawOption, arrival, keep);
    const quote = quoteHotelRoomRate(draft, option);
    if (quote.error) throw new Error(quote.error);
    return {
      id: room.id,
      room_type_id: row.room_type.id,
      rate_plan_id: rawOption.rate_plan.id,
      assigned_room_id:
        draft.assignedRoomId === UNASSIGNED_HOTEL_ROOM
          ? null
          : Number(draft.assignedRoomId),
      adults,
      children,
      keep_booked_rates: keep,
      expected_nightly_rates: option.nightly_rates.map(Number),
      ...(draft.rateMode !== "standard"
        ? {
            rate_adjustment: {
              mode: draft.rateMode,
              value: Number(draft.rateValue),
              reason: draft.rateReason.trim(),
              expected_nightly_rates: option.nightly_rates.map(Number),
            },
          }
        : {}),
    };
  });
  return {
    version: booking.version,
    arrival_date: arrival,
    departure_date: departure,
    reason: reason.trim(),
    rooms,
  };
}
