import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BookingDetailDialog } from "./booking-detail-dialog";
import type { HotelBooking, HotelStay } from "@/lib/hotel/types";

const mocks = vi.hoisted(() => ({
  getBooking: vi.fn(),
  getBookingStay: vi.fn(),
  listStayRoomOrders: vi.fn(),
  getFolioPaymentQuote: vi.fn(),
  getAvailability: vi.fn(),
  undoCheckIn: vi.fn(),
  prepareCheckout: vi.fn(),
  extendStay: vi.fn(),
  checkout: vi.fn(),
  push: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("@/lib/hotel/api", async (original) => ({
  ...(await original<typeof import("@/lib/hotel/api")>()),
  hotelPmsApi: mocks,
}));
vi.mock("./folio-payment-dialog", () => ({
  FolioPaymentDialog: ({ open }: { open: boolean }) =>
    open ? <p>Payment form opened</p> : null,
}));
vi.mock("./folio-refund-dialog", () => ({
  FolioRefundDialog: ({
    open,
    onRecorded,
  }: {
    open: boolean;
    onRecorded: () => void;
  }) =>
    open ? (
      <button onClick={() => onRecorded()}>Record test refund</button>
    ) : null,
}));
vi.mock("./booking-edit-dialog", () => ({
  BookingEditDialog: () => <p>Booking editor opened</p>,
}));
vi.mock("./shorten-stay-dialog", () => ({
  ShortenStayDialog: () => <p>Extension correction opened</p>,
}));
vi.mock("./early-departure-dialog", () => ({
  EarlyDepartureDialog: ({ open }: { open: boolean }) =>
    open ? <p>Early checkout review opened</p> : null,
}));

const room = {
  id: 10,
  number: "Villa",
  room_type_id: 1,
  room_type: { name: "Whole villa" },
};
const booking = {
  id: 2,
  restaurant_id: 1,
  version: 5,
  confirmation_code: "HTL-TEST",
  primary_guest_name: "Kriti Rana",
  primary_guest_phone: "9800000000",
  source: "direct",
  status: "checked_in",
  currency: "NPR",
  deposit_paid: 0,
  arrival_date: "2026-12-05",
  departure_date: "2099-12-08",
  guests: [],
  rooms: [
    {
      id: 7,
      room_type_id: 1,
      assigned_room_id: 10,
      assigned_room: room,
      room_type: room.room_type,
      adults: 1,
      children: 0,
      nights: [],
      room_charge_total: 85500,
    },
  ],
} as unknown as HotelBooking;
const folio = {
  id: 9,
  stay_id: 4,
  folio_number: "F-TEST",
  name: "Primary",
  status: "open",
  currency: "NPR",
  balance: 0,
  entries: [],
};
const stay = {
  id: 4,
  restaurant_id: 1,
  booking_id: 2,
  version: 3,
  status: "in_house",
  booking,
  folios: [folio],
  assignments: [
    {
      id: 8,
      booking_room_id: 7,
      room_id: 10,
      room,
      reason: "check_in",
      released_at: null,
    },
  ],
} as unknown as HotelStay;
const permissions = {
  bookings: true,
  checkin: true,
  checkout: true,
  earlyDepartureOverride: true,
  folioEdit: true,
  roomOrderCreate: true,
};
const onChanged = vi.fn();

function show(overrides: Partial<typeof permissions> = {}) {
  return render(
    <BookingDetailDialog
      bookingId={2}
      open
      onOpenChange={vi.fn()}
      permissions={{ ...permissions, ...overrides }}
      onChanged={onChanged}
    />,
  );
}
async function manage() {
  await screen.findByText("Kriti Rana");
  await userEvent.click(screen.getByRole("tab", { name: "Manage stay" }));
}

describe("booking details", () => {
  beforeEach(() => {
    mocks.getBooking.mockResolvedValue(booking);
    mocks.getBookingStay.mockResolvedValue(stay);
    mocks.listStayRoomOrders.mockResolvedValue([]);
    mocks.getFolioPaymentQuote.mockResolvedValue({
      folio,
      maximum_payment: 85500,
      unposted_room_charges: 85500,
    });
    mocks.getAvailability.mockResolvedValue({ room_types: [] });
    mocks.undoCheckIn.mockResolvedValue({ ...booking, status: "confirmed" });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("opens the existing booking editor", async () => {
    show();
    await screen.findByText("Kriti Rana");
    fireEvent.click(screen.getByRole("button", { name: "Edit booking" }));
    expect(screen.getByText("Booking editor opened")).toBeVisible();
  });

  it("refunds guest credit during a stay without automatically checking the guest out", async () => {
    mocks.getBooking.mockResolvedValue({
      ...booking,
      rooms: booking.rooms.map((room) => ({ ...room, room_charge_total: 0 })),
    });
    mocks.getFolioPaymentQuote.mockResolvedValue({
      folio: {
        ...folio,
        balance: -100,
        entries: [
          {
            id: 1,
            entry_type: "payment",
            amount: -100,
            voided_at: null,
            service_date: "2026-12-05",
          },
        ],
      },
      maximum_payment: 0,
      unposted_room_charges: 0,
    });
    show();
    fireEvent.click(
      await screen.findByRole("button", { name: "Refund credit" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Record test refund" }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledOnce());
    expect(mocks.checkout).not.toHaveBeenCalled();
  });

  it("ignores a late response after switching to another booking", async () => {
    let resolveFirst!: (value: HotelBooking) => void;
    mocks.getBooking.mockImplementation((id: number) =>
      id === 2
        ? new Promise<HotelBooking>((resolve) => {
            resolveFirst = resolve;
          })
        : Promise.resolve({
            ...booking,
            id: 3,
            primary_guest_name: "Other guest",
            status: "confirmed",
          }),
    );
    const view = show();
    view.rerender(
      <BookingDetailDialog
        bookingId={3}
        open
        onOpenChange={vi.fn()}
        permissions={permissions}
        onChanged={onChanged}
      />,
    );
    expect(await screen.findByText("Other guest")).toBeVisible();
    resolveFirst(booking);
    await waitFor(() =>
      expect(screen.queryByText("Kriti Rana")).not.toBeInTheDocument(),
    );
  });

  it("reveals the extension form on demand and preserves the versioned stay action", async () => {
    mocks.extendStay.mockResolvedValue(stay);
    show();
    await manage();
    await userEvent.click(
      screen.getByText("Extend stay", { selector: "summary" }),
    );
    fireEvent.change(screen.getByLabelText("New departure date"), {
      target: { value: "2099-12-10" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Extend stay" }));
    await waitFor(() =>
      expect(mocks.extendStay).toHaveBeenCalledWith(4, 3, "2099-12-10"),
    );
  });

  it("does not treat failed room-service loading as an unused stay", async () => {
    mocks.listStayRoomOrders.mockRejectedValueOnce(
      new Error("Network failure"),
    );
    show();
    await manage();
    expect(
      screen.getByRole("button", { name: "Undo check-in" }),
    ).toBeDisabled();
    await userEvent.click(screen.getByRole("tab", { name: "Room service" }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Room service could not be loaded",
    );
  });

  it("keeps the selected tab, scroll container and bill visible while a stay refresh is pending or fails", async () => {
    show();
    await manage();
    const panel = screen.getByRole("tabpanel");
    panel.scrollTop = 120;
    await userEvent.click(screen.getByText("Extend stay", { selector: "summary" }));
    fireEvent.change(screen.getByLabelText("New departure date"), { target: { value: "2099-12-10" } });
    let reject!: (reason: Error) => void;
    mocks.getBooking.mockReturnValueOnce(new Promise((_, fail) => { reject = fail; }));
    mocks.extendStay.mockResolvedValueOnce(stay);
    fireEvent.click(screen.getByRole("button", { name: "Extend stay" }));
    await screen.findByText("Updating booking…");
    expect(screen.getByRole("tabpanel")).toBe(panel);
    expect(panel.scrollTop).toBe(120);
    expect(screen.getByText("Kriti Rana")).toBeVisible();
    expect(screen.getByRole("button", { name: "Check out" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Add payment" })).toBeDisabled();
    await act(async () => reject(new Error("Offline")));
    expect(screen.getByRole("alert")).toHaveTextContent("Failed to load booking");
    expect(screen.getByRole("tabpanel")).toBe(panel);
    expect(screen.getByRole("button", { name: "Check out" })).toBeDisabled();
    screen.getAllByRole("button", { name: "Close" }).forEach((button) => expect(button).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Check out" })).toBeEnabled());
    expect(screen.getByRole("tabpanel")).toBe(panel);
  });

  it("keeps primary actions visible while separating bill and room service from the overview", async () => {
    show();
    await screen.findByText("Kriti Rana");
    expect(screen.getByRole("button", { name: "Check out" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Add payment" })).toBeVisible();
    expect(screen.queryByText("Bill breakdown")).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "View bill breakdown" }),
    );
    expect(screen.getByRole("tab", { name: "Bill" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByText("Bill breakdown")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Check out" }));
    expect(screen.getByText("Early checkout review opened")).toBeVisible();
    expect(mocks.checkout).not.toHaveBeenCalled();
  });

  it("requires confirmation and a reason, submits versions, and restores arrival actions", async () => {
    show();
    await manage();
    fireEvent.click(screen.getByRole("button", { name: "Undo check-in" }));
    const confirmation = screen.getByRole("dialog", {
      name: "Undo accidental check-in?",
    });
    fireEvent.click(
      within(confirmation).getByRole("button", {
        name: "Confirm undo check-in",
      }),
    );
    expect(mocks.undoCheckIn).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Reason for correction")).toHaveFocus();
    fireEvent.change(screen.getByLabelText("Reason for correction"), {
      target: { value: " Wrong guest selected " },
    });
    mocks.getBooking.mockResolvedValue({ ...booking, status: "confirmed" });
    fireEvent.click(
      within(confirmation).getByRole("button", {
        name: "Confirm undo check-in",
      }),
    );
    await waitFor(() =>
      expect(mocks.undoCheckIn).toHaveBeenCalledWith(
        4,
        3,
        5,
        "Wrong guest selected",
      ),
    );
    expect(
      await screen.findByRole("button", { name: "Check in" }),
    ).toBeVisible();
    expect(onChanged).toHaveBeenCalledOnce();
  });

  it("keeps a rejected correction open and displays the server reason", async () => {
    mocks.undoCheckIn.mockRejectedValue({
      response: { data: { detail: "Room nights already processed" } },
    });
    show();
    await manage();
    fireEvent.click(screen.getByRole("button", { name: "Undo check-in" }));
    fireEvent.change(screen.getByLabelText("Reason for correction"), {
      target: { value: "Wrong guest" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Confirm undo check-in" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Room nights already processed",
    );
    expect(onChanged).not.toHaveBeenCalled();
  });

  it("blocks undo for any order, and room service still targets the active assignment", async () => {
    mocks.listStayRoomOrders.mockResolvedValue([
      {
        id: 20,
        grand_total: 1100,
        status: "canceled",
        room_order_context: {
          stay_room_assignment_id: 8,
          settlement_status: "unsettled",
        },
      },
    ]);
    show();
    await manage();
    expect(
      screen.getByRole("button", { name: "Undo check-in" }),
    ).toBeDisabled();
    expect(screen.getByText(/This stay has room-service orders/)).toBeVisible();
    await userEvent.click(screen.getByRole("tab", { name: "Room service" }));
    fireEvent.click(screen.getByRole("button", { name: "Start room service" }));
    expect(mocks.push).toHaveBeenCalledWith(
      expect.stringContaining("stay_assignment=8"),
    );
    expect(screen.getByRole("link", { name: /Order #20/ })).toHaveAttribute(
      "href",
      "/orders/20",
    );
  });

  it("blocks even a voided entry on a zero-balance bill", async () => {
    mocks.getBookingStay.mockResolvedValue({
      ...stay,
      folios: [
        { ...folio, entries: [{ id: 1, voided_at: "2026-12-05", amount: 0 }] },
      ],
    });
    show();
    await manage();
    expect(
      screen.getByRole("button", { name: "Undo check-in" }),
    ).toBeDisabled();
  });

  it("hides correction and payment actions when permissions are absent", async () => {
    show({ bookings: false, folioEdit: false, checkout: false });
    await manage();
    expect(
      screen.queryByRole("button", { name: "Undo check-in" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Check out" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Add payment" }),
    ).not.toBeInTheDocument();
  });

  it("opens extension correction from Manage stay", async () => {
    mocks.getBooking.mockResolvedValue({ ...booking, original_departure_date: "2099-12-07" });
    show();
    await manage();
    fireEvent.click(screen.getByRole("button", { name: "Shorten stay" }));
    expect(screen.getByText("Extension correction opened")).toBeVisible();
  });

  it("shows a retry state after a load failure instead of leaving stale actions", async () => {
    mocks.getBooking.mockRejectedValueOnce({
      response: { data: { detail: "Booking unavailable" } },
    });
    show();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Booking unavailable",
    );
    expect(
      screen.queryByRole("button", { name: "Check out" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Kriti Rana")).toBeVisible();
  });
});
