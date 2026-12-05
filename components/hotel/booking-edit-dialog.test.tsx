import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BookingEditDialog } from "./booking-edit-dialog";
import type {
  HotelAvailability,
  HotelBooking,
  HotelStay,
} from "@/lib/hotel/types";

const mocks = vi.hoisted(() => ({
  user: { role: "admin", restaurant_id: 1 } as Record<string, unknown>,
  get: vi.fn(),
  updateBooking: vi.fn(),
  reviseBooking: vi.fn(),
  reviseStayRate: vi.fn(),
  getAvailability: vi.fn(),
  onSaved: vi.fn(),
  onOpenChange: vi.fn(),
}));
vi.mock("@/hooks/use-auth", () => ({
  useAuth: (selector: (state: unknown) => unknown) =>
    selector({ user: mocks.user }),
}));
vi.mock("@/lib/api-client", () => ({ default: { get: mocks.get } }));
vi.mock("@/lib/hotel/api", async (original) => ({
  ...(await original<typeof import("@/lib/hotel/api")>()),
  hotelPmsApi: mocks,
}));
const booking = {
  id: 2,
  restaurant_id: 1,
  version: 5,
  status: "confirmed",
  confirmation_code: "HTL-EDIT",
  primary_guest_name: "Asha",
  primary_guest_phone: "111",
  primary_guest_email: null,
  customer_id: 1,
  source: "direct",
  currency: "NPR",
  arrival_date: "2026-12-05",
  departure_date: "2026-12-07",
  guests: [],
  notes: null,
  special_requests: null,
  rooms: [
    {
      id: 7,
      room_type_id: 1,
      rate_plan_id: 9,
      early_departure_policy: "retain_full",
      early_departure_value: 0,
      assigned_room_id: 10,
      adults: 1,
      children: 0,
      room_charge_total: 185,
      room_type: { id: 1, name: "Villa" },
      assigned_room: { id: 10, number: "101" },
      rate_plan: { id: 9, name: "Flexible" },
      nights: [
        {
          id: 1,
          stay_date: "2026-12-05",
          unit_rate: 90,
          status: "scheduled",
          posted_at: null,
        },
        {
          id: 2,
          stay_date: "2026-12-06",
          unit_rate: 95,
          status: "scheduled",
          posted_at: null,
        },
      ],
    },
  ],
} as unknown as HotelBooking;
const availability = {
  arrival_date: "2026-12-05",
  departure_date: "2026-12-07",
  nights: 2,
  room_types: [
    {
      room_type: { id: 1, name: "Villa", max_adults: 4, max_children: 2 },
      available_inventory: 2,
      available_rooms: [
        { id: 10, number: "101" },
        { id: 11, number: "102" },
      ],
      rate_options: [
        {
          rate_plan: {
            id: 9,
            name: "Flexible",
            early_departure_policy: "refund_unused",
          },
          nightly_rates: [100, 200],
          stay_total: 300,
        },
      ],
    },
  ],
} as HotelAvailability;
function show(active = false) {
  const current = active ? { ...booking, status: "checked_in" } : booking;
  return render(
    <BookingEditDialog
      open
      booking={current}
      stay={
        active ? ({ id: 4, version: 3, booking: current } as HotelStay) : null
      }
      onOpenChange={mocks.onOpenChange}
      onSaved={mocks.onSaved}
    />,
  );
}
async function roomsTab() {
  await userEvent.click(screen.getByRole("tab", { name: "Rooms & dates" }));
  await screen.findByText(/Current room total:/);
}
function reason() {
  fireEvent.change(screen.getByLabelText("Reason for change"), {
    target: { value: "Guest requested correction" },
  });
}

describe("editing existing bookings", () => {
  beforeEach(() => {
    vi.setSystemTime(new Date("2026-12-05T06:00:00Z"));
    mocks.user = { role: "admin", restaurant_id: 1 };
    mocks.get.mockResolvedValue({
      data: {
        data: {
          customers: [
            { id: 1, name: "Asha", phone: "111" },
            { id: 2, name: "Mina", phone: "222", email: "mina@example.com" },
          ],
        },
      },
    });
    mocks.getAvailability.mockResolvedValue(availability);
    mocks.updateBooking.mockResolvedValue(booking);
    mocks.reviseBooking.mockResolvedValue(booking);
    mocks.reviseStayRate.mockResolvedValue({});
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("protects unsaved guest edits when switching sections", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    show();
    fireEvent.change(screen.getByLabelText("Primary guest"), {
      target: { value: "Unsaved name" },
    });
    await userEvent.click(screen.getByRole("tab", { name: "Rooms & dates" }));
    expect(screen.getByRole("tab", { name: "Guest details" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByLabelText("Primary guest")).toHaveValue("Unsaved name");
    confirm.mockReturnValue(true);
    await userEvent.click(screen.getByRole("tab", { name: "Rooms & dates" }));
    expect(screen.getByRole("tab", { name: "Rooms & dates" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("explains invalid dates and waits for valid availability before saving", async () => {
    show(); await roomsTab();
    fireEvent.change(screen.getByLabelText("Departure"),{target:{value:"2026-12-05"}});
    expect(await screen.findByRole("alert")).toHaveTextContent("departure date after arrival");
    expect(screen.getByRole("button",{name:"Save changes"})).toBeDisabled();
    expect(screen.queryByText("Checking availability…")).not.toBeInTheDocument();
    expect(mocks.reviseBooking).not.toHaveBeenCalled();
  });

  it("edits booking contact details and linked customer without changing the customer's profile", async () => {
    show();
    await screen.findByRole("option", { name: /Mina/ });
    fireEvent.change(screen.getByLabelText("Linked customer"), {
      target: { value: "2" },
    });
    fireEvent.change(screen.getByLabelText("Primary guest"), {
      target: { value: "Mina's guest" },
    });
    reason();
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(mocks.updateBooking).toHaveBeenCalledWith(
        2,
        expect.objectContaining({
          version: 5,
          customer_id: 2,
          primary_guest_name: "Mina's guest",
          primary_guest_phone: "222",
          primary_guest_email: "mina@example.com",
        }),
      ),
    );
    expect(mocks.onSaved).toHaveBeenCalledOnce();
  });

  it("keeps previously agreed room rates by default and excludes the current booking from availability", async () => {
    show();
    await roomsTab();
    expect(mocks.getAvailability).toHaveBeenCalledWith(
      1,
      "2026-12-05",
      "2026-12-07",
      { exclude_booking_id: 2 },
    );
    expect(
      screen.queryByRole("button", { name: "Add room" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Add occupant" }),
    ).not.toBeInTheDocument();
    reason();
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(mocks.reviseBooking).toHaveBeenCalledWith(
        2,
        expect.objectContaining({
          version: 5,
          rooms: [
            expect.objectContaining({
              id: 7,
              assigned_room_id: 10,
              keep_booked_rates: true,
              expected_nightly_rates: [90, 95],
            }),
          ],
        }),
      ),
    );
  });

  it("allows an explicit reset to standard prices with a reviewed total", async () => {
    show();
    await roomsTab();
    fireEvent.click(screen.getByRole("checkbox"));
    expect(screen.getByText(/Revised room total:/)).toHaveTextContent("300.00");
    reason();
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(mocks.reviseBooking).toHaveBeenCalledWith(
        2,
        expect.objectContaining({
          rooms: [
            expect.objectContaining({
              keep_booked_rates: false,
              expected_nightly_rates: [100, 200],
            }),
          ],
        }),
      ),
    );
  });

  it("refreshes availability after date edits and preserves overlapping agreed nights", async () => {
    show();
    await roomsTab();
    mocks.getAvailability.mockResolvedValue({
      ...availability,
      departure_date: "2026-12-08",
      nights: 3,
      room_types: [
        {
          ...availability.room_types[0],
          rate_options: [
            {
              ...availability.room_types[0].rate_options[0],
              nightly_rates: [100, 200, 300],
            },
          ],
        },
      ],
    });
    fireEvent.change(screen.getByLabelText("Departure"), {
      target: { value: "2026-12-08" },
    });
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Save changes" }),
      ).toBeEnabled(),
    );
    reason();
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(mocks.reviseBooking).toHaveBeenCalledWith(
        2,
        expect.objectContaining({
          departure_date: "2026-12-08",
          rooms: [
            expect.objectContaining({ expected_nightly_rates: [90, 95, 300] }),
          ],
        }),
      ),
    );
  });

  it("changes an active stay's remaining rate with both versions and a baseline", async () => {
    show(true);
    await userEvent.click(screen.getByRole("tab", { name: "Room rates" }));
    fireEvent.change(screen.getByLabelText("Apply from night of"), {
      target: { value: "2026-12-06" },
    });
    fireEvent.change(screen.getByLabelText("Rate change"), {
      target: { value: "custom" },
    });
    fireEvent.change(screen.getByLabelText("New nightly rate"), {
      target: { value: "80" },
    });
    reason();
    expect(screen.getByText(/Revised room total:/)).toHaveTextContent("170.00");
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(mocks.reviseStayRate).toHaveBeenCalledWith(4, {
        booking_version: 5,
        stay_version: 3,
        booking_room_id: 7,
        effective_date: "2026-12-06",
        adjustment: {
          mode: "custom",
          value: 80,
          reason: "Guest requested correction",
          expected_nightly_rates: [95],
        },
      }),
    );
  });

  it("shows server conflicts inline and keeps the editor open", async () => {
    mocks.updateBooking.mockRejectedValueOnce({
      response: { data: { detail: "Booking changed. Refresh and retry." } },
    });
    show();
    reason();
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Booking changed. Refresh and retry.",
    );
    expect(mocks.onOpenChange).not.toHaveBeenCalled();
  });

  it("limits active-stay editing for staff without rate or bill permissions", async () => {
    mocks.user = {
      role: "staff",
      restaurant_id: 1,
      permissions: ["hotel.bookings.manage"],
    };
    show(true);
    expect(screen.getByRole("tab", { name: "Room rates" })).toBeDisabled();
    expect(screen.queryByLabelText("Linked customer")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Primary guest")).toBeEnabled();
  });
});
