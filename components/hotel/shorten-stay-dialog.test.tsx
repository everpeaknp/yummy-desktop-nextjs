import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ShortenStayDialog } from "./shorten-stay-dialog";
import {
  minimumCorrectedDeparture,
  quoteShortenedStay,
} from "@/lib/hotel/shorten-stay";
import type { HotelBooking, HotelStay } from "@/lib/hotel/types";

const mocks = vi.hoisted(() => ({
  shortenStay: vi.fn(),
  onSaved: vi.fn(),
  onOpenChange: vi.fn(),
}));
vi.mock("@/lib/hotel/api", async (original) => ({
  ...(await original<typeof import("@/lib/hotel/api")>()),
  hotelPmsApi: { shortenStay: mocks.shortenStay },
}));
const booking = {
  id: 2,
  version: 5,
  primary_guest_name: "Asha",
  currency: "NPR",
  arrival_date: "2026-12-05",
  departure_date: "2026-12-09",
  original_departure_date: "2026-12-07",
  rooms: [
    {
      id: 7,
      original_departure_date: "2026-12-07",
      room_charge_total: 390,
      nights: [90, 95, 100, 105].map((rate, index) => ({
        id: index + 1,
        stay_date: `2026-12-0${5 + index}`,
        unit_rate: rate,
        tax_amount: 0,
        service_charge: 0,
        status: "scheduled",
        posted_at: null,
      })),
    },
  ],
} as unknown as HotelBooking;
const stay = { id: 4, version: 3 } as HotelStay;
const show = (value = booking) =>
  render(
    <ShortenStayDialog
      open
      onOpenChange={mocks.onOpenChange}
      booking={value}
      stay={stay}
      onSaved={mocks.onSaved}
    />,
  );
beforeEach(() => {
  vi.setSystemTime(new Date("2026-12-05T06:00:00Z"));
  mocks.shortenStay.mockResolvedValue(stay);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe("extension correction", () => {
  it("previews and removes the full accidental extension with both versions and a reason", async () => {
    show();
    expect(screen.getByLabelText("Corrected departure date")).toHaveValue(
      "2026-12-07",
    );
    expect(screen.getByText(/Room charges decrease/)).toHaveTextContent(
      "205.00",
    );
    fireEvent.change(screen.getByLabelText("Correction reason"), {
      target: { value: "Accidental extra days" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Remove extra nights" }),
    );
    await waitFor(() =>
      expect(mocks.shortenStay).toHaveBeenCalledWith(4, {
        stay_version: 3,
        booking_version: 5,
        new_departure_date: "2026-12-07",
        expected_removed_charges: 205,
        reason: "Accidental extra days",
      }),
    );
    expect(mocks.onSaved).toHaveBeenCalledOnce();
  });
  it("can remove just the last added day", () => {
    show();
    fireEvent.change(screen.getByLabelText("Corrected departure date"), {
      target: { value: "2026-12-08" },
    });
    expect(screen.getByText(/Room charges decrease/)).toHaveTextContent(
      "105.00",
    );
    expect(screen.getByText(/extra room night/)).toHaveTextContent("1 extra");
  });
  it("cannot remove original booked nights", () => {
    show();
    fireEvent.change(screen.getByLabelText("Corrected departure date"), {
      target: { value: "2026-12-06" },
    });
    expect(
      screen.getByRole("button", { name: "Remove extra nights" }),
    ).toBeDisabled();
    expect(mocks.shortenStay).not.toHaveBeenCalled();
  });
  it("blocks a processed night while allowing a later unused day", () => {
    const value = structuredClone(booking);
    value.rooms[0].nights[2].posted_at = "2026-12-07T00:00:00Z";
    show(value);
    expect(
      screen.getByRole("button", { name: "Remove extra nights" }),
    ).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Corrected departure date"), {
      target: { value: "2026-12-08" },
    });
    expect(
      screen.getByRole("button", { name: "Remove extra nights" }),
    ).toBeEnabled();
  });
  it("keeps a rejected correction open and displays the server reason", async () => {
    mocks.shortenStay.mockRejectedValueOnce({
      response: {
        data: { detail: "Extra nights were posted. Review the bill." },
      },
    });
    show();
    fireEvent.change(screen.getByLabelText("Correction reason"), {
      target: { value: "Accidental extension" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Remove extra nights" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Extra nights were posted. Review the bill.",
    );
    expect(mocks.onOpenChange).not.toHaveBeenCalled();
  });
  it("counts room nights and tax/service amounts in cents across rooms", () => {
    const value = structuredClone(booking);
    value.rooms.push({
      ...value.rooms[0],
      id: 8,
      nights: value.rooms[0].nights.map((night) => ({
        ...night,
        unit_rate: 0.1,
        tax_amount: 0.03,
        service_charge: 0.02,
      })),
    });
    expect(quoteShortenedStay(value, "2026-12-07", "2026-12-05")).toEqual({
      error: null,
      removedNights: 4,
      removedCharges: 205.3,
    });
    expect(minimumCorrectedDeparture(value, "2026-12-08")).toBe("2026-12-08");
  });
});
