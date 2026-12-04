import { useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BookingRoomsEditor } from "./booking-rooms-editor";
import { BookingFormDialog } from "./booking-form-dialog";
import { newHotelRoomDraft } from "@/lib/hotel/booking-draft";
import type { HotelAvailability } from "@/lib/hotel/types";

const mocks = vi.hoisted(() => ({
  getAvailability: vi.fn(), createBooking: vi.fn(), get: vi.fn(), post: vi.fn(),
  user: { role: "admin", restaurant_id: 1 } as Record<string, unknown>,
}));
vi.mock("@/hooks/use-auth", () => ({ useAuth: (selector: (state: unknown) => unknown) => selector({ user: mocks.user }) }));
vi.mock("@/lib/api-client", () => ({ default: { get: mocks.get, post: mocks.post } }));
vi.mock("@/lib/hotel/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/hotel/api")>();
  return { ...original, hotelPmsApi: { getAvailability: mocks.getAvailability, createBooking: mocks.createBooking } };
});

const availability: HotelAvailability = {
  arrival_date: "2026-12-04", departure_date: "2026-12-06", nights: 2,
  room_types: [{
    room_type: { id: 1, restaurant_id: 1, code: "VILLA", name: "Villa", description: null,
      base_occupancy: 1, max_adults: 2, max_children: 1, base_rate: 12500, amenities: [], is_active: true },
    total_inventory: 2, available_inventory: 2, available_rooms: [], nightly_rates: [12500, 14000], stay_total: 26500,
    rate_options: [{
      rate_plan: { id: 7, restaurant_id: 1, code: "FLEX", name: "Flexible", meal_plan: "room_only",
        refundable: true, cancellation_policy: null, early_departure_policy: "refund_unused",
        early_departure_value: 0, is_active: true },
      nightly_rates: [12500, 14000], stay_total: 26500,
    }],
  }],
};

function Editor({ canAdjustRate = true }: { canAdjustRate?: boolean }) {
  const [rooms, setRooms] = useState([newHotelRoomDraft("a", "1", "7"), newHotelRoomDraft("b", "1", "7")]);
  return <BookingRoomsEditor rooms={rooms} onChange={setRooms} availability={availability} canAdjustRate={canAdjustRate} />;
}

function chooseRateMode(name: string) {
  fireEvent.keyDown(screen.getByLabelText("Rate for this booking"), { key: "ArrowDown" });
  fireEvent.click(screen.getByRole("option", { name }));
}

describe("booking rate adjustments", () => {
  beforeEach(() => {
    mocks.user = { role: "admin", restaurant_id: 1 };
    mocks.getAvailability.mockResolvedValue(availability);
    mocks.get.mockResolvedValue({ data: { data: { customers: [] } } });
    mocks.post.mockResolvedValue({ data: { data: { id: 8, name: "Asha" } } });
    mocks.createBooking.mockResolvedValue({ id: 1 });
  });
  afterEach(() => { cleanup(); vi.clearAllMocks(); });

  it("previews one room's adjustment, custom rate, and return to standard", () => {
    render(<Editor />);
    fireEvent.click(screen.getByRole("button", { name: "Adjust rate for room 1" }));
    fireEvent.change(screen.getByLabelText("Discount (%)"), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText("Reason for adjustment"), { target: { value: "Returning guest" } });
    expect(screen.getByText(/Agreed stay price:/)).toHaveTextContent("23,850.00");
    expect(screen.getByText(/Savings:/)).toHaveTextContent("2,650.00");
    expect(screen.getByRole("button", { name: "Adjust rate for room 2" })).toBeEnabled();
    chooseRateMode("Custom nightly rate");
    fireEvent.change(screen.getByLabelText("Agreed nightly rate"), { target: { value: "10000" } });
    fireEvent.change(screen.getByLabelText("Reason for adjustment"), { target: { value: "Agreed rate" } });
    expect(screen.getByText(/Agreed stay price:/)).toHaveTextContent("20,000.00");
    expect(screen.getByText(/per night for 2 nights/)).toHaveTextContent("10,000.00");
    chooseRateMode("Standard rate");
    expect(screen.queryByLabelText("Reason for adjustment")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Adjust rate for room 1" })).toBeEnabled();
  });

  it("hides rate adjustments from staff without rate-management permission", () => {
    render(<Editor canAdjustRate={false} />);
    expect(screen.queryByRole("button", { name: /Adjust rate/ })).not.toBeInTheDocument();
  });

  it("validates before creating a customer and submits the reviewed adjustment", async () => {
    render(<BookingFormDialog open onOpenChange={vi.fn()} restaurantId={1} onCreated={vi.fn()}
      initialArrivalDate="2026-12-04" initialDepartureDate="2026-12-06" />);
    fireEvent.click(await screen.findByRole("button", { name: "Adjust rate for room 1" }));
    fireEvent.change(screen.getByLabelText("Primary guest"), { target: { value: "Asha" } });
    fireEvent.change(screen.getByLabelText("Discount (%)"), { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: "Create booking" }));
    await waitFor(() => expect(screen.getByLabelText("Reason for adjustment")).toHaveFocus());
    expect(mocks.post).not.toHaveBeenCalled();
    expect(mocks.createBooking).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Reason for adjustment"), { target: { value: "Returning guest" } });
    fireEvent.click(screen.getByRole("button", { name: "Create booking" }));
    await waitFor(() => expect(mocks.createBooking).toHaveBeenCalledOnce());
    expect(mocks.createBooking).toHaveBeenCalledWith(expect.objectContaining({
      rooms: [expect.objectContaining({ rate_plan_id: 7,
        rate_adjustment: { mode: "percent", value: 10, reason: "Returning guest", expected_nightly_rates: [12500, 14000] },
      })],
    }));
  });
});
