import { addDays, differenceInCalendarDays, format, parseISO } from "date-fns";
import type { HotelBooking } from "./types";

export function minimumCorrectedDeparture(
  booking: HotelBooking,
  today: string,
): string {
  return [
    booking.original_departure_date,
    ...booking.rooms.map((room) => room.original_departure_date),
    today,
    format(addDays(parseISO(booking.arrival_date), 1), "yyyy-MM-dd"),
  ]
    .sort()
    .at(-1)!;
}

export function quoteShortenedStay(
  booking: HotelBooking,
  departure: string,
  today: string,
) {
  const minimum = minimumCorrectedDeparture(booking, today);
  if (
    !departure ||
    departure < minimum ||
    departure >= booking.departure_date
  ) {
    return {
      error: `Choose a departure from ${minimum} before ${booking.departure_date}.`,
      removedNights: 0,
      removedCharges: null,
    };
  }
  let cents = 0;
  let removedNights = 0;
  const count = differenceInCalendarDays(
    parseISO(booking.departure_date),
    parseISO(departure),
  );
  for (const room of booking.rooms) {
    const nights = room.nights.filter(
      (night) =>
        night.stay_date >= departure &&
        night.stay_date < booking.departure_date,
    );
    if (nights.length !== count)
      return {
        error: "The extra-night schedule is unavailable. Refresh the booking.",
        removedNights: 0,
        removedCharges: null,
      };
    for (const night of nights) {
      if (night.status !== "scheduled" || night.posted_at)
        return {
          error:
            "Some extra nights already have processed charges. Use a bill correction or early checkout.",
          removedNights: 0,
          removedCharges: null,
        };
      for (const amount of [
        night.unit_rate,
        night.tax_amount,
        night.service_charge,
      ]) {
        if (
          amount === null ||
          amount === undefined ||
          !Number.isFinite(Number(amount)) ||
          Number(amount) < 0
        )
          return {
            error: "The extra-night price is unavailable. Refresh the booking.",
            removedNights: 0,
            removedCharges: null,
          };
        cents += Math.round(Number(amount) * 100);
      }
    }
    removedNights += nights.length;
  }
  return { error: null, removedNights, removedCharges: cents / 100 };
}
