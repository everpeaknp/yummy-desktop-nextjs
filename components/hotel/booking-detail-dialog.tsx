"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { addDays, format, parseISO } from "date-fns";
import {
  ArrowRightLeft,
  Loader2,
  LogIn,
  LogOut,
  UtensilsCrossed,
  WalletCards,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { getApiErrorMessage } from "@/lib/api-error-message";
import { hotelDate, hotelPmsApi } from "@/lib/hotel/api";
import {
  buildHotelBillSummary,
  hasHotelPaymentDue,
  unbilledBookingRoomCharges,
} from "@/lib/hotel/bill-summary";
import type {
  HotelAvailability,
  HotelBooking,
  HotelFolioPaymentQuote,
  HotelRoomOrder,
  HotelStay,
} from "@/lib/hotel/types";
import {
  hasUnassignedRooms,
  hotelMoney,
  isPreArrivalBooking,
} from "@/lib/hotel/types";
import {
  HotelStatusBadge,
  hotelCurrency,
  humanizeHotelStatus,
  roomServiceStatusLabel,
} from "./hotel-ui";
import { FolioPaymentDialog } from "./folio-payment-dialog";
import { FolioRefundDialog } from "./folio-refund-dialog";
import { EarlyDepartureDialog } from "./early-departure-dialog";
import { GuestBillCard } from "./guest-bill-card";
import { BookingEditDialog } from "./booking-edit-dialog";
import { ShortenStayDialog } from "./shorten-stay-dialog";

interface Permissions {
  bookings: boolean;
  checkin: boolean;
  checkout: boolean;
  earlyDepartureOverride: boolean;
  folioEdit: boolean;
  roomOrderCreate: boolean;
}

interface Props {
  bookingId: number | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  permissions: Permissions;
  onChanged: () => void;
}

function dateLabel(value: string): string {
  return format(parseISO(value), "d MMM yyyy");
}

export function BookingDetailDialog({
  bookingId,
  open,
  onOpenChange,
  permissions,
  onChanged,
}: Props) {
  const router = useRouter();
  const [booking, setBooking] = useState<HotelBooking | null>(null);
  const [stay, setStay] = useState<HotelStay | null>(null);
  const [roomOrders, setRoomOrders] = useState<HotelRoomOrder[]>([]);
  const [availability, setAvailability] = useState<HotelAvailability | null>(
    null,
  );
  const [assignments, setAssignments] = useState<Record<number, number>>({});
  const [loading, setLoading] = useState(false);
  const [actionWorking, setWorking] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [refundOpen, setRefundOpen] = useState(false);
  const [refundAmount, setRefundAmount] = useState(0);
  const [refundAfterCheckout, setRefundAfterCheckout] = useState(true);
  const [editOpen, setEditOpen] = useState(false);
  const [shortenOpen, setShortenOpen] = useState(false);
  const [earlyDepartureOpen, setEarlyDepartureOpen] = useState(false);
  const [checkoutAfterPayment, setCheckoutAfterPayment] = useState(false);
  const [paymentQuote, setPaymentQuote] =
    useState<HotelFolioPaymentQuote | null>(null);
  const [billQuote, setBillQuote] = useState<HotelFolioPaymentQuote | null>(
    null,
  );
  const [extensionDate, setExtensionDate] = useState("");
  const [moveBookingRoomId, setMoveBookingRoomId] = useState("");
  const [moveTargetRoomId, setMoveTargetRoomId] = useState("");
  const [moveReason, setMoveReason] = useState("");
  const [tab, setTab] = useState("overview");
  const [loadError, setLoadError] = useState("");
  const [roomOrdersError, setRoomOrdersError] = useState(false);
  const [undoOpen, setUndoOpen] = useState(false);
  const [undoReason, setUndoReason] = useState("");
  const [undoError, setUndoError] = useState("");
  const loadRequest = useRef(0);
  const loadedBookingId = useRef<number | null>(null);
  const working = actionWorking || loading || Boolean(loadError) || loadedBookingId.current !== bookingId;

  const load = useCallback(async () => {
    if (!bookingId) return;
    const request = ++loadRequest.current;
    setLoading(true);
    setLoadError("");
    try {
      const nextBooking = await hotelPmsApi.getBooking(bookingId);
      if (request !== loadRequest.current) return;
      let nextStay: HotelStay | null = null;
      let nextRoomOrders: HotelRoomOrder[] = [];
      let nextBillQuote: HotelFolioPaymentQuote | null = null;
      let nextRoomOrdersError = false;
      if (["checked_in", "checked_out"].includes(nextBooking.status)) {
        nextStay = await hotelPmsApi.getBookingStay(bookingId);
      }
      if (request !== loadRequest.current) return;
      if (nextStay) {
        const activeFolio = nextStay.folios[0];
        [nextRoomOrders, nextBillQuote] = await Promise.all([
          hotelPmsApi.listStayRoomOrders(nextStay.id).catch((error) => {
            if (request !== loadRequest.current) return [];
            nextRoomOrdersError = true;
            toast.error(
              getApiErrorMessage(error, "Could not refresh room service"),
            );
            return [];
          }),
          permissions.folioEdit &&
          activeFolio &&
          nextStay.status !== "checked_out" &&
          activeFolio.status !== "closed"
            ? hotelPmsApi
                .getFolioPaymentQuote(activeFolio.id)
                .catch((error) => {
                  if (request !== loadRequest.current) return null;
                  toast.error(
                    getApiErrorMessage(
                      error,
                      "Could not refresh the guest bill",
                    ),
                  );
                  return null;
                })
            : Promise.resolve(null),
        ]);
        if (request !== loadRequest.current) return;
      }
      const currentDay = hotelDate(new Date());
      const arrival = nextStay ? currentDay : nextBooking.arrival_date;
      const departure =
        nextBooking.departure_date > arrival
          ? nextBooking.departure_date
          : hotelDate(addDays(new Date(`${arrival}T00:00:00`), 1));
      const nextAvailability = await hotelPmsApi.getAvailability(
        nextBooking.restaurant_id,
        arrival,
        departure,
        { exclude_booking_id: nextBooking.id },
      );
      if (request !== loadRequest.current) return;
      loadedBookingId.current = bookingId;
      setBooking(nextBooking);
      setStay(nextStay);
      setAssignments({});
      setRoomOrders(nextRoomOrders);
      setRoomOrdersError(nextRoomOrdersError);
      setBillQuote(nextBillQuote);
      setPaymentQuote(null);
      setAvailability(nextAvailability);
      const active = nextStay?.assignments.find(
        (assignment) => !assignment.released_at,
      );
      setMoveBookingRoomId(active ? String(active.booking_room_id) : "");
      setMoveTargetRoomId("");
      setExtensionDate(
        hotelDate(addDays(parseISO(nextBooking.departure_date), 1)),
      );
    } catch (error) {
      if (request !== loadRequest.current) return;
      setLoadError(
        getApiErrorMessage(error, "Failed to load booking. Try again."),
      );
    } finally {
      if (request === loadRequest.current) setLoading(false);
    }
  }, [bookingId, permissions.folioEdit]);

  useEffect(() => {
    if (open) void load();
    return () => {
      loadRequest.current += 1;
    };
  }, [open, load]);

  useEffect(() => {
    setTab("overview");
    setUndoOpen(false);
    setUndoReason("");
    setUndoError("");
    setCancelReason("");
    setPaymentOpen(false);
    setRefundOpen(false);
    setEarlyDepartureOpen(false);
    setEditOpen(false);
    setShortenOpen(false);
  }, [bookingId, open]);

  const run = async (action: () => Promise<void>, success: string) => {
    setWorking(true);
    try {
      await action();
      toast.success(success);
      await load();
      onChanged();
    } catch (error) {
      toast.error(getApiErrorMessage(error, "Hotel operation failed"));
    } finally {
      setWorking(false);
    }
  };

  const availableRooms = useMemo(
    () => availability?.room_types.flatMap((row) => row.available_rooms) ?? [],
    [availability],
  );
  const activeAssignments =
    stay?.assignments.filter((assignment) => !assignment.released_at) ?? [];
  const selectedMoveAssignment = activeAssignments.find(
    (assignment) => String(assignment.booking_room_id) === moveBookingRoomId,
  );
  const targetRooms = availableRooms.filter(
    (room) => room.id !== selectedMoveAssignment?.room_id,
  );
  const folio = stay?.folios[0] ?? null;
  const displayFolio = billQuote?.folio ?? folio;
  const canTakePayment =
    billQuote == null || hasHotelPaymentDue(billQuote.maximum_payment);
  const unpostedRoomCharges = useMemo(() => {
    if (!booking || !displayFolio || stay?.status === "checked_out") return 0;
    return Math.max(
      hotelMoney(billQuote?.unposted_room_charges ?? 0),
      unbilledBookingRoomCharges(booking, displayFolio),
    );
  }, [billQuote, booking, displayFolio, stay?.status]);
  const resultingRoomIds =
    booking?.rooms
      .map((room) => room.assigned_room_id ?? assignments[room.id])
      .filter((id): id is number => id != null) ?? [];
  const allAssigned =
    resultingRoomIds.length === (booking?.rooms.length ?? 0) &&
    new Set(resultingRoomIds).size === resultingRoomIds.length;
  const billSummary = displayFolio
    ? buildHotelBillSummary(displayFolio, unpostedRoomCharges)
    : null;
  const activeStay = stay != null && stay.status !== "checked_out";
  const undoBlocked = roomOrdersError
    ? "Refresh room service before undoing check-in."
    : roomOrders.length > 0
      ? "This stay has room-service orders. Use checkout to preserve their history."
      : stay?.folios.some(
            (bill) => bill.entries.length > 0 || bill.status !== "open",
          ) || hotelMoney(booking?.deposit_paid ?? 0) > 0
        ? "This stay has bill or deposit activity. Use checkout to preserve its records."
        : stay?.early_departure_applied_at ||
            stay?.assignments.some(
              (assignment) =>
                assignment.released_at || assignment.reason !== "check_in",
            )
          ? "This stay has checkout or room-move activity. Use checkout instead."
          : null;

  const undoCheckIn = async () => {
    if (!stay || !booking || working) return;
    if (undoReason.trim().length < 3) {
      setUndoError("Enter a reason of at least 3 characters.");
      document.getElementById("undo-checkin-reason")?.focus();
      return;
    }
    setWorking(true);
    setUndoError("");
    try {
      await hotelPmsApi.undoCheckIn(
        stay.id,
        stay.version,
        booking.version,
        undoReason.trim(),
      );
      setUndoOpen(false);
      setTab("overview");
      toast.success("Check-in undone. Booking returned to confirmed.");
      await load();
      onChanged();
    } catch (error) {
      setUndoError(
        getApiErrorMessage(
          error,
          "Could not undo check-in. Refresh and try again.",
        ),
      );
    } finally {
      setWorking(false);
    }
  };
  const editableRoomOrderFor = (assignmentId: number) =>
    roomOrders.find(
      (order) =>
        order.room_order_context.stay_room_assignment_id === assignmentId &&
        order.room_order_context.settlement_status === "unsettled" &&
        ["pending", "preparing", "ready"].includes(order.status),
    );

  const openRoomOrderComposer = (assignmentId: number, roomNumber: string) => {
    const editableOrder = editableRoomOrderFor(assignmentId);
    onOpenChange(false);
    if (editableOrder) {
      router.push(`/orders/${editableOrder.id}/add-items`);
      return;
    }
    router.push(
      `/orders/create?channel=room_service&stay_assignment=${assignmentId}&room=${encodeURIComponent(roomNumber)}&guest=${encodeURIComponent(booking?.primary_guest_name || "")}`,
    );
  };

  const assignOrCheckIn = (checkIn: boolean) => {
    if (!booking || !allAssigned) return;
    void run(
      async () => {
        if (checkIn) {
          await hotelPmsApi.checkIn(booking.id, booking.version, assignments);
        } else {
          await hotelPmsApi.assignRooms(
            booking.id,
            booking.version,
            assignments,
          );
        }
      },
      checkIn ? "Guest checked in" : "Rooms assigned",
    );
  };

  const beginCheckout = async () => {
    if (!stay) return;
    if (
      !stay.early_departure_applied_at &&
      hotelDate(new Date()) < booking!.departure_date
    ) {
      setEarlyDepartureOpen(true);
      return;
    }
    setWorking(true);
    try {
      const prepared = await hotelPmsApi.prepareCheckout(stay.id, stay.version);
      setStay(prepared);
      setBillQuote(null);
      const preparedFolio = prepared.folios[0];
      if (!preparedFolio) throw new Error("The guest bill is unavailable.");
      if (hotelMoney(preparedFolio.balance) > 0) {
        if (!permissions.folioEdit) {
          toast.error(
            "A user with permission to take hotel payments must complete this bill.",
          );
          return;
        }
        setCheckoutAfterPayment(true);
        setPaymentQuote(null);
        setPaymentOpen(true);
        return;
      }
      if (hotelMoney(preparedFolio.balance) < 0) {
        if (!permissions.folioEdit) {
          toast.error(
            "A user with hotel bill permission must record the refund before checkout.",
          );
          return;
        }
        setRefundAfterCheckout(true);
        setRefundAmount(-hotelMoney(preparedFolio.balance));
        setRefundOpen(true);
        return;
      }
      if (
        !window.confirm(
          "The guest bill is fully paid. Check out this guest and release the room?",
        )
      )
        return;
      await hotelPmsApi.checkout(prepared.id, prepared.version);
      toast.success("Guest checked out");
      await load();
      onChanged();
    } catch (error) {
      toast.error(
        getApiErrorMessage(error, "Unable to prepare hotel checkout"),
      );
    } finally {
      setWorking(false);
    }
  };

  const continueAfterEarlyDeparture = async (
    quote: import("@/lib/hotel/types").HotelEarlyDepartureQuote,
  ) => {
    if (!booking) return;
    const latestStay = await hotelPmsApi.getBookingStay(booking.id);
    setStay(latestStay);
    setBillQuote(null);
    const latestFolio = latestStay.folios[0];
    if (!latestFolio) throw new Error("The guest bill is unavailable.");
    if (hotelMoney(quote.refund_due) > 0) {
      if (!permissions.folioEdit)
        throw new Error(
          "A user with permission to edit the hotel bill must record this refund.",
        );
      setRefundAmount(hotelMoney(quote.refund_due));
      setRefundAfterCheckout(true);
      setRefundOpen(true);
      return;
    }
    if (hotelMoney(quote.amount_due) > 0) {
      if (!permissions.folioEdit)
        throw new Error(
          "A user with permission to take hotel payments must complete this bill.",
        );
      const latestQuote = await hotelPmsApi.getFolioPaymentQuote(
        latestFolio.id,
      );
      setPaymentQuote(latestQuote);
      setCheckoutAfterPayment(true);
      setPaymentOpen(true);
      return;
    }
    await hotelPmsApi.checkout(latestStay.id, latestStay.version);
    toast.success("Guest checked out");
    await load();
    onChanged();
  };

  const beginPayment = async () => {
    if (!stay || !folio) return;
    setWorking(true);
    try {
      const quote = await hotelPmsApi.getFolioPaymentQuote(folio.id);
      const maximumPayment = hotelMoney(quote.maximum_payment);
      if (maximumPayment <= 0.005) {
        toast.info(
          "Payments and deposits already cover the current bill and remaining room charges.",
        );
        return;
      }
      setCheckoutAfterPayment(false);
      setPaymentQuote(quote);
      setBillQuote(quote);
      setPaymentOpen(true);
    } catch (error) {
      toast.error(
        getApiErrorMessage(
          error,
          "Unable to prepare the guest bill for payment",
        ),
      );
    } finally {
      setWorking(false);
    }
  };

  if (!bookingId) return null;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!actionWorking) onOpenChange(next);
      }}
    >
      <DialogContent
        className="flex h-[min(90dvh,800px)] max-h-[94dvh] w-[calc(100%_-_1rem)] max-w-5xl flex-col gap-0 overflow-hidden p-0"
        aria-labelledby="booking-detail-title"
      >
        <DialogHeader className="shrink-0 border-b px-5 py-4 pr-12 text-left sm:px-6">
          <DialogTitle id="booking-detail-title">Booking details</DialogTitle>
          <DialogDescription>
            Manage the guest’s stay, bill, and room service.
          </DialogDescription>
        </DialogHeader>
        {loadedBookingId.current !== bookingId && !loadError ? (
          <div
            role="status"
            className="flex min-h-0 flex-1 items-center justify-center gap-2"
          >
            <Loader2
              aria-hidden="true"
              className="h-5 w-5 animate-spin motion-reduce:animate-none"
            />
            Loading booking…
          </div>
        ) : !booking || loadedBookingId.current !== bookingId ? (
          <div
            role="alert"
            className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center"
          >
            <p>{loadError || "Booking unavailable."}</p>
            <Button variant="outline" onClick={() => void load()}>
              Try again
            </Button>
          </div>
        ) : (
          <>
            {loadError ? (
              <div role="alert" className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-5 py-3 text-sm text-destructive">
                <p className="break-words">{loadError}</p>
                <Button className="min-h-11" variant="outline" disabled={loading} onClick={() => void load()}>Try again</Button>
              </div>
            ) : null}
            {loading ? <p role="status" className="sr-only">Updating booking…</p> : null}
            <div className="flex shrink-0 flex-wrap items-start justify-between gap-3 px-5 py-4 sm:px-6">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="break-words text-xl font-semibold">
                    {booking.primary_guest_name}
                  </h3>
                  <HotelStatusBadge value={booking.status} />
                </div>
                <p className="mt-1 break-words text-sm text-muted-foreground">
                  {dateLabel(booking.arrival_date)} →{" "}
                  {dateLabel(booking.departure_date)}
                </p>
                <p className="mt-1 break-words text-xs text-muted-foreground">
                  {booking.confirmation_code} ·{" "}
                  {booking.primary_guest_phone || "No phone"} · {booking.source}
                </p>
                {permissions.bookings &&
                ["held", "pending", "confirmed", "checked_in"].includes(
                  booking.status,
                ) ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="mt-3"
                    disabled={working}
                    onClick={() => setEditOpen(true)}
                  >
                    Edit booking
                  </Button>
                ) : null}
              </div>
              <div className="shrink-0">
                <p className="text-xs text-muted-foreground">
                  {billSummary
                    ? billSummary.guestCredit > 0
                      ? "Guest credit"
                      : "Amount due"
                    : "Booked room total"}
                </p>
                <p className="text-lg font-semibold tabular-nums">
                  {hotelCurrency(
                    billSummary
                      ? billSummary.guestCredit || billSummary.balanceDue
                      : booking.rooms.reduce(
                          (sum, room) =>
                            sum + hotelMoney(room.room_charge_total),
                          0,
                        ),
                    booking.currency,
                  )}
                </p>
                {billSummary ? (
                  <button
                    type="button"
                    className="text-xs text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => setTab("bill")}
                  >
                    View bill breakdown
                  </button>
                ) : null}
              </div>
            </div>
            <Tabs
              value={tab}
              onValueChange={setTab}
              className="flex min-h-0 flex-1 flex-col"
            >
              <TabsList
                aria-label="Booking sections"
                className="mx-5 mb-0 grid h-auto shrink-0 grid-cols-4 sm:mx-6"
              >
                <TabsTrigger
                  value="overview"
                  className="min-h-11 min-w-0 whitespace-normal px-1 text-xs leading-tight transition-colors sm:text-sm"
                >
                  Overview
                </TabsTrigger>
                <TabsTrigger
                  value="bill"
                  disabled={!folio}
                  className="min-h-11 min-w-0 whitespace-normal px-1 text-xs leading-tight transition-colors sm:text-sm"
                >
                  Bill
                </TabsTrigger>
                <TabsTrigger
                  value="service"
                  disabled={!stay}
                  className="min-h-11 min-w-0 whitespace-normal px-1 text-xs leading-tight transition-colors sm:text-sm"
                >
                  Room service
                </TabsTrigger>
                <TabsTrigger
                  value="manage"
                  className="min-h-11 min-w-0 whitespace-normal px-1 text-xs leading-tight transition-colors sm:text-sm"
                >
                  Manage stay
                </TabsTrigger>
              </TabsList>
              <TabsContent
                value="overview"
                className="m-0 min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-5 sm:p-6"
              >
                <h4 className="font-semibold">Rooms & guests</h4>
                <div className="divide-y rounded-lg border">
                  {booking.rooms.map((room) => {
                    const roomGuests = booking.guests.filter(
                      (guest) => guest.booking_room_id === room.id,
                    );
                    return (
                      <section
                        key={room.id}
                        className="min-w-0 break-words p-4"
                      >
                        <div className="mb-2">
                          <h4 className="font-semibold">
                            {room.room_type.name}
                          </h4>
                        </div>
                        <div className="space-y-1 text-sm">
                          <p>
                            {room.assigned_room
                              ? `Room ${room.assigned_room.number}`
                              : "Room not assigned"}
                          </p>
                          <p className="text-muted-foreground">
                            {room.adults} adult(s) · {room.children} child(ren)
                            · {room.nights.length} night(s)
                          </p>
                          <p className="font-medium tabular-nums">
                            Booked room total:{" "}
                            {hotelCurrency(
                              room.room_charge_total,
                              booking.currency,
                            )}
                          </p>
                          {roomGuests.length ? (
                            <p className="text-muted-foreground">
                              Guests:{" "}
                              {roomGuests.map((guest) => guest.name).join(", ")}
                            </p>
                          ) : null}
                          {!room.assigned_room &&
                          isPreArrivalBooking(booking) &&
                          permissions.bookings ? (
                            <Select
                              value={
                                assignments[room.id]
                                  ? String(assignments[room.id])
                                  : ""
                              }
                              onValueChange={(value) =>
                                setAssignments((current) => ({
                                  ...current,
                                  [room.id]: Number(value),
                                }))
                              }
                            >
                              <SelectTrigger
                                aria-label={`Assign room for ${room.room_type.name}`}
                              >
                                <SelectValue placeholder="Assign room" />
                              </SelectTrigger>
                              <SelectContent>
                                {availableRooms
                                  .filter(
                                    (candidate) =>
                                      candidate.room_type_id ===
                                        room.room_type_id &&
                                      !booking.rooms.some(
                                        (other) =>
                                          other.id !== room.id &&
                                          (other.assigned_room_id ??
                                            assignments[other.id]) ===
                                            candidate.id,
                                      ),
                                  )
                                  .map((candidate) => (
                                    <SelectItem
                                      key={candidate.id}
                                      value={String(candidate.id)}
                                    >
                                      Room {candidate.number} ·{" "}
                                      {humanizeHotelStatus(
                                        candidate.housekeeping_status,
                                      )}
                                    </SelectItem>
                                  ))}
                              </SelectContent>
                            </Select>
                          ) : null}
                        </div>
                      </section>
                    );
                  })}
                </div>

                {isPreArrivalBooking(booking) ? (
                  <div className="space-y-3 rounded-xl border p-4">
                    <h4 className="font-semibold">Arrival actions</h4>
                    <div className="flex flex-wrap gap-2">
                      {permissions.bookings && hasUnassignedRooms(booking) ? (
                        <Button
                          variant="outline"
                          disabled={working || !allAssigned}
                          onClick={() => assignOrCheckIn(false)}
                        >
                          Assign rooms
                        </Button>
                      ) : null}
                      {permissions.checkin ? (
                        <Button
                          disabled={working || !allAssigned}
                          onClick={() => assignOrCheckIn(true)}
                        >
                          <LogIn className="mr-2 h-4 w-4" />
                          Check in
                        </Button>
                      ) : null}
                      {permissions.bookings ? (
                        <Button
                          variant="outline"
                          disabled={working}
                          onClick={() => {
                            if (window.confirm("Mark this booking as no-show?"))
                              void run(
                                () =>
                                  hotelPmsApi
                                    .markNoShow(booking.id, booking.version)
                                    .then(() => undefined),
                                "Booking marked no-show",
                              );
                          }}
                        >
                          Mark no-show
                        </Button>
                      ) : null}
                    </div>
                    {permissions.bookings ? (
                      <div className="flex flex-col gap-2 md:flex-row">
                        <Input
                          aria-label="Cancellation reason"
                          maxLength={500}
                          value={cancelReason}
                          onChange={(event) =>
                            setCancelReason(event.target.value)
                          }
                          placeholder="Cancellation reason"
                        />
                        <Button
                          variant="destructive"
                          disabled={working || !cancelReason.trim()}
                          onClick={() => {
                            if (
                              window.confirm(
                                "Cancel this booking? The booking record will be kept.",
                              )
                            )
                              void run(
                                () =>
                                  hotelPmsApi
                                    .cancelBooking(
                                      booking.id,
                                      booking.version,
                                      cancelReason.trim(),
                                    )
                                    .then(() => undefined),
                                "Booking canceled",
                              );
                          }}
                        >
                          Cancel booking
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {booking.special_requests || booking.notes ? (
                  <section className="space-y-2 border-t pt-4">
                    <h4 className="font-semibold">Guest notes</h4>
                    {booking.special_requests ? (
                      <p className="whitespace-pre-wrap break-words text-sm">
                        {booking.special_requests}
                      </p>
                    ) : null}
                    {booking.notes ? (
                      <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">
                        {booking.notes}
                      </p>
                    ) : null}
                  </section>
                ) : null}
                {activeStay ? (
                  <p className="text-sm text-muted-foreground">
                    Use Add payment to collect money during the stay. Check out
                    reviews the final bill before releasing rooms.
                  </p>
                ) : null}
              </TabsContent>
              <TabsContent
                value="bill"
                className="m-0 min-h-0 flex-1 overflow-y-auto overscroll-contain p-5 sm:p-6"
              >
                {folio ? (
                  <GuestBillCard
                    folio={displayFolio ?? folio}
                    unpostedRoomCharges={unpostedRoomCharges}
                  />
                ) : null}
              </TabsContent>
              <TabsContent
                value="service"
                className="m-0 min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-5 sm:p-6"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h4 className="font-semibold">Room service</h4>
                    <p className="text-sm text-muted-foreground">
                      Food and drinks for this stay.
                    </p>
                  </div>
                  {permissions.roomOrderCreate &&
                  activeAssignments.length === 1 ? (
                    <Button
                      variant="outline"
                      disabled={working}
                      onClick={() =>
                        openRoomOrderComposer(
                          activeAssignments[0].id,
                          activeAssignments[0].room.number,
                        )
                      }
                    >
                      <UtensilsCrossed
                        aria-hidden="true"
                        className="mr-2 h-4 w-4"
                      />
                      {editableRoomOrderFor(activeAssignments[0].id)
                        ? "Add items"
                        : "Start room service"}
                    </Button>
                  ) : null}
                </div>
                {permissions.roomOrderCreate && activeAssignments.length > 1 ? (
                  <div className="flex flex-wrap gap-2">
                    {activeAssignments.map((assignment) => (
                      <Button
                        key={assignment.id}
                        variant="outline"
                        disabled={working}
                        onClick={() =>
                          openRoomOrderComposer(
                            assignment.id,
                            assignment.room.number,
                          )
                        }
                      >
                        {editableRoomOrderFor(assignment.id)
                          ? "Add items to"
                          : "Start room service for"}{" "}
                        room {assignment.room.number}
                      </Button>
                    ))}
                  </div>
                ) : null}
                {roomOrdersError ? (
                  <div role="alert" className="space-y-2">
                    <p className="text-sm text-destructive">
                      Room service could not be loaded.
                    </p>
                    <Button variant="outline" onClick={() => void load()}>
                      Refresh booking
                    </Button>
                  </div>
                ) : roomOrders.length ? (
                  <div className="divide-y rounded-lg border">
                    {roomOrders.map((order) => (
                      <Link
                        key={order.id}
                        href={`/orders/${order.id}`}
                        className="flex items-center justify-between gap-3 p-4 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        onClick={() => onOpenChange(false)}
                      >
                        <div className="min-w-0">
                          <p className="font-medium">
                            Order #{order.restaurant_order_id || order.id}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {roomServiceStatusLabel({
                              status: order.status,
                              settlementStatus:
                                order.room_order_context.settlement_status,
                            })}
                          </p>
                        </div>
                        <span className="shrink-0 font-semibold tabular-nums">
                          {hotelCurrency(order.grand_total, booking.currency)}
                        </span>
                      </Link>
                    ))}
                  </div>
                ) : (
                  <p className="py-6 text-sm text-muted-foreground">
                    No room-service orders for this stay.
                  </p>
                )}
              </TabsContent>
              <TabsContent
                value="manage"
                className="m-0 min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain p-5 sm:p-6"
              >
                {activeStay && stay ? (
                  <>
                    {permissions.bookings ? (
                      <details className="space-y-3">
                        <summary className="min-h-11 cursor-pointer py-3 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          Extend stay
                        </summary>
                        <div className="flex flex-wrap items-end gap-3">
                          <div className="min-w-0 flex-1 space-y-2">
                            <Label htmlFor="stay-extension-date">
                              New departure date
                            </Label>
                            <Input
                              id="stay-extension-date"
                              name="departure_date"
                              type="date"
                              min={hotelDate(
                                addDays(parseISO(booking.departure_date), 1),
                              )}
                              value={extensionDate}
                              onChange={(event) =>
                                setExtensionDate(event.target.value)
                              }
                            />
                          </div>
                          <Button
                            variant="outline"
                            disabled={
                              working || extensionDate <= booking.departure_date
                            }
                            onClick={() =>
                              void run(
                                () =>
                                  hotelPmsApi
                                    .extendStay(
                                      stay.id,
                                      stay.version,
                                      extensionDate,
                                    )
                                    .then(() => undefined),
                                "Stay extended",
                              )
                            }
                          >
                            Extend stay
                          </Button>
                        </div>
                      </details>
                    ) : null}
                    {permissions.bookings && booking.departure_date > booking.original_departure_date ? (
                      <section className="space-y-2 border-t pt-4">
                        <h4 className="font-semibold">Accidentally extended?</h4>
                        <p className="text-sm text-muted-foreground">
                          Remove unused extra nights and keep the guest checked in.
                        </p>
                        <Button
                          variant="outline"
                          className="min-h-11"
                          disabled={working || Boolean(stay.early_departure_applied_at)}
                          onClick={() => setShortenOpen(true)}
                        >
                          Shorten stay
                        </Button>
                      </section>
                    ) : null}
                    {permissions.checkin && activeAssignments.length ? (
                      <details className="space-y-3 border-t pt-3">
                        <summary className="min-h-11 cursor-pointer py-3 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          Move room
                        </summary>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div className="space-y-2">
                            <Label htmlFor="move-current-room">
                              Current room
                            </Label>
                            <Select
                              value={moveBookingRoomId}
                              onValueChange={(value) => {
                                setMoveBookingRoomId(value);
                                setMoveTargetRoomId("");
                              }}
                            >
                              <SelectTrigger id="move-current-room">
                                <SelectValue placeholder="Current room" />
                              </SelectTrigger>
                              <SelectContent>
                                {activeAssignments.map((assignment) => (
                                  <SelectItem
                                    key={assignment.id}
                                    value={String(assignment.booking_room_id)}
                                  >
                                    Room {assignment.room.number}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                          <div className="space-y-2">
                            <Label htmlFor="move-target-room">
                              Target room
                            </Label>
                            <Select
                              value={moveTargetRoomId}
                              onValueChange={setMoveTargetRoomId}
                            >
                              <SelectTrigger id="move-target-room">
                                <SelectValue placeholder="Choose a room" />
                              </SelectTrigger>
                              <SelectContent>
                                {targetRooms.map((room) => (
                                  <SelectItem
                                    key={room.id}
                                    value={String(room.id)}
                                  >
                                    Room {room.number} - {room.room_type.name}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                          <div className="space-y-2 sm:col-span-2">
                            <Label htmlFor="move-room-reason">
                              Reason for move
                            </Label>
                            <Input
                              id="move-room-reason"
                              name="move_reason"
                              autoComplete="off"
                              maxLength={500}
                              value={moveReason}
                              onChange={(event) =>
                                setMoveReason(event.target.value)
                              }
                            />
                          </div>
                        </div>
                        <Button
                          variant="outline"
                          disabled={
                            working ||
                            !moveTargetRoomId ||
                            moveReason.trim().length < 3
                          }
                          onClick={() =>
                            void run(
                              () =>
                                hotelPmsApi
                                  .moveRoom(stay.id, {
                                    stay_version: stay.version,
                                    booking_room_id: Number(moveBookingRoomId),
                                    target_room_id: Number(moveTargetRoomId),
                                    reason: moveReason.trim(),
                                  })
                                  .then(() => undefined),
                              "Room moved",
                            )
                          }
                        >
                          <ArrowRightLeft
                            aria-hidden="true"
                            className="mr-2 h-4 w-4"
                          />
                          Move room
                        </Button>
                        {!targetRooms.length ? (
                          <p className="text-sm text-muted-foreground">
                            No other rooms are available for these dates.
                          </p>
                        ) : null}
                      </details>
                    ) : null}
                    {permissions.bookings && permissions.checkin ? (
                      <section className="space-y-3 border-t pt-5">
                        <h4 className="font-semibold">Accidental check-in?</h4>
                        <p className="max-w-prose text-sm text-muted-foreground">
                          Undo an unused check-in made today. The booking
                          returns to confirmed, rooms become vacant, and the
                          reason is saved in the activity log. The room
                          reservation stays in place; you can cancel the booking
                          afterward.
                        </p>
                        {undoBlocked ? (
                          <p className="text-sm text-muted-foreground">
                            {undoBlocked}
                          </p>
                        ) : null}
                        <Button
                          variant="outline"
                          disabled={working || Boolean(undoBlocked)}
                          onClick={() => {
                            setUndoReason("");
                            setUndoError("");
                            setUndoOpen(true);
                          }}
                        >
                          Undo check-in
                        </Button>
                      </section>
                    ) : null}
                  </>
                ) : (
                  <p className="py-4 text-sm text-muted-foreground">
                    {isPreArrivalBooking(booking)
                      ? "Assign rooms, check in, or cancel from Overview."
                      : "This booking has no active stay to change."}
                  </p>
                )}
              </TabsContent>
            </Tabs>
          </>
        )}
        {permissions.folioEdit && stay && folio ? (
          <FolioPaymentDialog
            open={paymentOpen}
            onOpenChange={(nextOpen) => {
              setPaymentOpen(nextOpen);
              if (!nextOpen) setPaymentQuote(null);
            }}
            restaurantId={booking?.restaurant_id ?? stay.restaurant_id}
            stayId={stay.id}
            bookingVersion={booking?.version ?? stay.booking.version}
            customerId={booking?.customer_id ?? stay.booking.customer_id}
            folio={paymentQuote?.folio ?? folio}
            maximumAmount={
              checkoutAfterPayment
                ? Math.max(0, hotelMoney(folio.balance))
                : paymentQuote == null
                  ? undefined
                  : hotelMoney(paymentQuote.maximum_payment)
            }
            unpostedRoomCharges={
              checkoutAfterPayment || paymentQuote == null
                ? 0
                : hotelMoney(paymentQuote.unposted_room_charges)
            }
            checkoutAfterPayment={checkoutAfterPayment}
            onRecorded={async (updatedFolio) => {
              toast.success("Hotel payment recorded");
              if (
                checkoutAfterPayment &&
                hotelMoney(updatedFolio.balance) === 0
              ) {
                try {
                  await hotelPmsApi.checkout(stay.id, stay.version);
                  toast.success("Guest checked out");
                } catch (error) {
                  toast.error(
                    getApiErrorMessage(
                      error,
                      "Payment was recorded, but checkout still has blockers",
                    ),
                  );
                }
              }
              await load();
              onChanged();
            }}
          />
        ) : null}
        {stay && booking && stay.status !== "checked_out" ? (
          <EarlyDepartureDialog
            open={earlyDepartureOpen}
            onOpenChange={setEarlyDepartureOpen}
            stay={stay}
            departureDate={hotelDate(new Date())}
            canOverride={permissions.earlyDepartureOverride}
            onPrepared={continueAfterEarlyDeparture}
          />
        ) : null}
        {permissions.folioEdit && stay && folio ? (
          <FolioRefundDialog
            open={refundOpen}
            onOpenChange={setRefundOpen}
            restaurantId={booking?.restaurant_id ?? stay.restaurant_id}
            folio={folio}
            amount={refundAmount}
            onRecorded={async () => {
              if (refundAfterCheckout) {
                try {
                  await hotelPmsApi.checkout(stay.id, stay.version);
                  toast.success("Refund recorded and guest checked out");
                } catch (error) {
                  toast.error(
                    getApiErrorMessage(
                      error,
                      "Refund was recorded, but checkout still has blockers",
                    ),
                  );
                }
              } else {
                toast.success("Guest credit refunded");
              }
              await load();
              onChanged();
            }}
          />
        ) : null}
        <DialogFooter className="shrink-0 flex-row flex-wrap items-center justify-end gap-2 border-t bg-background px-3 py-3 sm:justify-between sm:space-x-0 sm:px-6 [&_button]:min-h-11">
          <Button
            variant="ghost"
            className="hidden sm:inline-flex"
            disabled={actionWorking}
            onClick={() => onOpenChange(false)}
          >
            Close
          </Button>
          {loadedBookingId.current === bookingId && activeStay ? (
            <div className="flex flex-wrap gap-2">
              {permissions.folioEdit &&
              billSummary &&
              billSummary.guestCredit > 0 ? (
                <Button
                  variant="outline"
                  disabled={working}
                  onClick={() => {
                    setRefundAfterCheckout(false);
                    setRefundAmount(billSummary.guestCredit);
                    setRefundOpen(true);
                  }}
                >
                  Refund credit
                </Button>
              ) : null}
              {permissions.folioEdit && folio && canTakePayment ? (
                <Button
                  variant="outline"
                  disabled={working}
                  onClick={() => void beginPayment()}
                >
                  <WalletCards aria-hidden="true" className="mr-2 h-4 w-4" />
                  Add payment
                </Button>
              ) : null}
              {permissions.checkout ? (
                <Button disabled={working} onClick={() => void beginCheckout()}>
                  {working ? (
                    <Loader2
                      aria-hidden="true"
                      className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none"
                    />
                  ) : (
                    <LogOut aria-hidden="true" className="mr-2 h-4 w-4" />
                  )}
                  Check out
                </Button>
              ) : null}
            </div>
          ) : null}
        </DialogFooter>
        {shortenOpen && booking && stay && !loading && !loadError ? (
          <ShortenStayDialog
            open={shortenOpen}
            onOpenChange={setShortenOpen}
            booking={booking}
            stay={stay}
            onSaved={async () => { await load(); onChanged(); }}
          />
        ) : null}
        {editOpen && booking && !loading && !loadError ? (
          <BookingEditDialog
            open={editOpen}
            onOpenChange={setEditOpen}
            booking={booking}
            stay={stay}
            onSaved={async () => {
              await load();
              onChanged();
            }}
          />
        ) : null}
        <Dialog
          open={undoOpen}
          onOpenChange={(next) => {
            if (!working) setUndoOpen(next);
          }}
        >
          <DialogContent
            className="max-h-[90dvh] w-[calc(100%_-_2rem)] max-w-lg overflow-y-auto overscroll-contain"
            aria-labelledby="undo-checkin-title"
          >
            <DialogHeader>
              <DialogTitle id="undo-checkin-title">
                Undo accidental check-in?
              </DialogTitle>
              <DialogDescription>
                {booking?.primary_guest_name} will return to a confirmed
                booking. Rooms become vacant, but remain reserved for this
                booking. Guest and booking details are kept.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2">
              <Label htmlFor="undo-checkin-reason">Reason for correction</Label>
              <Textarea
                className="focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                id="undo-checkin-reason"
                name="correction_reason"
                autoComplete="off"
                maxLength={500}
                value={undoReason}
                onChange={(event) => setUndoReason(event.target.value)}
                aria-invalid={Boolean(undoError)}
                aria-describedby={undoError ? "undo-checkin-error" : undefined}
              />
            </div>
            {undoError ? (
              <p
                id="undo-checkin-error"
                role="alert"
                className="text-sm text-destructive"
              >
                {undoError}
              </p>
            ) : null}
            <DialogFooter className="gap-2">
              <Button
                variant="outline"
                disabled={working}
                onClick={() => setUndoOpen(false)}
              >
                Keep checked in
              </Button>
              <Button disabled={working} onClick={() => void undoCheckIn()}>
                {working ? "Undoing…" : "Confirm undo check-in"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </DialogContent>
    </Dialog>
  );
}
