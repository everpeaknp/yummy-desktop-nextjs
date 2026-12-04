import { describe, expect, it } from "vitest";
import { buildHotelBookingRooms, newHotelRoomDraft, quoteHotelRoomRate } from "./booking-draft";
import type { HotelAvailability } from "./types";

const availability = {
  arrival_date: "2026-08-14",
  departure_date: "2026-08-15",
  nights: 1,
  room_types: [
    {
      room_type: { id: 1, name: "Deluxe", max_adults: 2, max_children: 1 },
      available_inventory: 2,
      rate_options: [
        {
          rate_plan: { id: 7, name: "Flexible" },
          nightly_rates: [2500],
          stay_total: 2500,
        },
      ],
    },
  ],
} as HotelAvailability;

describe("multi-room booking draft", () => {
  it("adjusts only the selected room and sends the reason without changing the standard rate", () => {
    const discounted = { ...newHotelRoomDraft("a", "1", "7"), rateMode: "percent" as const,
      rateValue: "10", rateReason: " Returning guest " };
    const standard = newHotelRoomDraft("b", "1", "7");
    const rooms = buildHotelBookingRooms([discounted, standard], availability, { name: "Asha Rai" });
    expect(rooms[0].rate_adjustment).toEqual({ mode: "percent", value: 10, reason: "Returning guest", expected_nightly_rates: [2500] });
    expect(rooms[1]).not.toHaveProperty("rate_adjustment");
    expect(quoteHotelRoomRate(discounted, availability.room_types[0].rate_options[0]).total).toBe(2250);
    expect(availability.room_types[0].rate_options[0].nightly_rates).toEqual([2500]);
  });

  it("rounds discounts per night and supports different standard prices across a stay", () => {
    const room = { ...newHotelRoomDraft("a", "1", "7"), rateMode: "percent" as const,
      rateValue: "50", rateReason: "Negotiated rate" };
    const option = { ...availability.room_types[0].rate_options[0], nightly_rates: [100.01, 200.03] };
    expect(quoteHotelRoomRate(room, option)).toMatchObject({
      standardTotal: 300.04, nightlyRates: [50.01, 100.02], total: 150.03, error: null,
    });
  });

  it.each(["0", "10000", "15000.25"])("allows a custom nightly price of %s", (value) => {
    const room = { ...newHotelRoomDraft("a", "1", "7"), rateMode: "custom" as const,
      rateValue: value, rateReason: "Agreed price" };
    const option = { ...availability.room_types[0].rate_options[0], nightly_rates: [12500, 14000] };
    expect(quoteHotelRoomRate(room, option)).toMatchObject({ nightlyRates: [Number(value), Number(value)], total: Number(value) * 2, error: null });
  });

  it.each(["", "-1", "101", "NaN", "Infinity", "1.234"])("rejects invalid discount %s", (value) => {
    const room = { ...newHotelRoomDraft("a", "1", "7"), rateMode: "percent" as const,
      rateValue: value, rateReason: "Returning guest" };
    expect(() => buildHotelBookingRooms([room], availability, { name: "Asha" })).toThrow("Enter a discount");
  });

  it("requires a reason and restores the standard price when adjustment is removed", () => {
    const room = { ...newHotelRoomDraft("a", "1", "7"), rateMode: "custom" as const,
      rateValue: "2000", rateReason: "  " };
    expect(() => buildHotelBookingRooms([room], availability, { name: "Asha" })).toThrow("Enter a reason");
    expect(quoteHotelRoomRate({ ...room, rateMode: "standard" }, availability.room_types[0].rate_options[0]))
      .toMatchObject({ total: 2500, error: null });
  });

  it("rejects a room total beyond the stored money limit", () => {
    const room = { ...newHotelRoomDraft("a", "1", "7"), rateMode: "custom" as const,
      rateValue: "9999999999.99", rateReason: "Agreed rate" };
    const option = { ...availability.room_types[0].rate_options[0], nightly_rates: [12500, 14000] };
    expect(quoteHotelRoomRate(room, option)).toMatchObject({ total: null, error: expect.stringContaining("room total exceeds") });
  });

  it("builds several rooms and maps the primary guest to the first room", () => {
    const first = {
      ...newHotelRoomDraft("a", "1", "7"),
      assignedRoomId: "11",
      adults: "2",
      children: "1",
      occupantNames: ["Bikash Rai", "Nima Rai"],
    };
    const second = {
      ...newHotelRoomDraft("b", "1", "7"),
      assignedRoomId: "12",
      occupantNames: ["Kiran Rai"],
    };

    const rooms = buildHotelBookingRooms([first, second], availability, {
      name: "Asha Rai",
      phone: "9800000000",
    });

    expect(rooms).toHaveLength(2);
    expect(rooms[0].rate_plan_id).toBe(7);
    expect(rooms[0].guests?.[0]).toMatchObject({ name: "Asha Rai", is_primary: true });
    expect(rooms[0].guests?.[2]).toMatchObject({ name: "Nima Rai", guest_type: "child" });
    expect(rooms[1].guests?.[0]).toMatchObject({ name: "Kiran Rai", is_primary: false });
  });

  it("rejects duplicate rooms", () => {
    const first = { ...newHotelRoomDraft("a", "1", "7"), assignedRoomId: "11" };
    const second = { ...newHotelRoomDraft("b", "1", "7"), assignedRoomId: "11" };

    expect(() =>
      buildHotelBookingRooms([first, second], availability, { name: "Asha Rai" }),
    ).toThrow("only be selected once");
  });

  it("rejects room-type quantities above live availability", () => {
    const drafts = ["a", "b", "c"].map((key) => newHotelRoomDraft(key, "1", "7"));

    expect(() => buildHotelBookingRooms(drafts, availability, { name: "Asha Rai" })).toThrow(
      "Only 2 Deluxe",
    );
  });

  it("rejects a room without an explicit rate contract", () => {
    expect(() =>
      buildHotelBookingRooms([newHotelRoomDraft("a", "1")], availability, { name: "Asha Rai" }),
    ).toThrow("Select a booking option");
  });
});
