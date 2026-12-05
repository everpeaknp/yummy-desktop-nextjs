import { describe, expect, it } from "vitest";
import { bookedRoomDraft, revisionRateOption } from "./booking-edit";
import type { HotelAvailabilityRateOption, HotelBookingRoom } from "./types";

const room = {
  id: 7,
  room_type_id: 1,
  rate_plan_id: 9,
  early_departure_policy: "retain_full",
  early_departure_value: 0,
  adults: 1,
  children: 0,
  nights: [
    { stay_date: "2026-12-05", unit_rate: 90 },
    { stay_date: "2026-12-06", unit_rate: 95 },
  ],
} as HotelBookingRoom;
const option = {
  rate_plan: { id: 9 },
  nightly_rates: [100, 200, 300],
  stay_total: 600,
} as HotelAvailabilityRateOption;
describe("existing booking prices", () => {
  it("displays the booked early-checkout terms while the booking option is unchanged", () => {
    const currentOption = {...option, rate_plan:{...option.rate_plan,early_departure_policy:"refund_unused" as const,early_departure_value:0}};
    expect(revisionRateOption(bookedRoomDraft(room),room,currentOption,"2026-12-05",false).rate_plan.early_departure_policy).toBe("retain_full");
    expect(revisionRateOption({...bookedRoomDraft(room),ratePlanId:"10"},room,currentOption,"2026-12-05",true).rate_plan.early_departure_policy).toBe("refund_unused");
  });
  it("preserves overlapping dates and prices new nights from availability", () => {
    expect(
      revisionRateOption(
        bookedRoomDraft(room),
        room,
        option,
        "2026-12-05",
        true,
      ).nightly_rates,
    ).toEqual([90, 95, 300]);
  });
  it("uses the new room type or booking option's rates when the contract changes", () => {
    expect(
      revisionRateOption(
        { ...bookedRoomDraft(room), roomTypeId: "2" },
        room,
        option,
        "2026-12-05",
        true,
      ).nightly_rates,
    ).toEqual([100, 200, 300]);
  });
  it("allows an explicit standard-rate reset", () => {
    expect(
      revisionRateOption(
        bookedRoomDraft(room),
        room,
        option,
        "2026-12-05",
        false,
      ).nightly_rates,
    ).toEqual([100, 200, 300]);
  });
});
