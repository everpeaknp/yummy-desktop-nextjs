"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { Loader2 } from "lucide-react";
import { addDays, parseISO } from "date-fns";
import { toast } from "sonner";
import apiClient from "@/lib/api-client";
import { CustomerApis } from "@/lib/api/endpoints";
import { useAuth } from "@/hooks/use-auth";
import { hasPermission } from "@/lib/role-permissions";
import { getApiErrorMessage } from "@/lib/api-error-message";
import { hotelDate, hotelPmsApi } from "@/lib/hotel/api";
import {
  bookedRoomDraft,
  buildBookingRevision,
  revisionRateOption,
} from "@/lib/hotel/booking-edit";
import {
  newHotelRoomDraft,
  quoteHotelRoomRate,
  type HotelRoomBookingDraft,
} from "@/lib/hotel/booking-draft";
import {
  hotelMoney,
  isPreArrivalBooking,
  type HotelAvailability,
  type HotelAvailabilityRateOption,
  type HotelBooking,
  type HotelStay,
} from "@/lib/hotel/types";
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
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BookingRoomsEditor } from "./booking-rooms-editor";
import { hotelCurrency } from "./hotel-ui";

type Customer = {
  id: number;
  name?: string;
  full_name?: string;
  phone?: string;
  email?: string;
};
type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  booking: HotelBooking;
  stay: HotelStay | null;
  onSaved: () => Promise<void> | void;
};
const nativeSelect =
  "h-10 w-full min-w-0 rounded-md border-2 border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";

export function BookingEditDialog({
  open,
  onOpenChange,
  booking,
  stay,
  onSaved,
}: Props) {
  const user = useAuth((state) => state.user);
  const canAdjustRate = hasPermission(user, "hotel.rates.manage");
  const preArrival = isPreArrivalBooking(booking);
  const canLinkCustomer = preArrival || hasPermission(user, "hotel.folio.edit");
  const today = hotelDate(new Date());
  const [tab, setTab] = useState("guest");
  const [name, setName] = useState(booking.primary_guest_name);
  const [phone, setPhone] = useState(booking.primary_guest_phone || "");
  const [email, setEmail] = useState(booking.primary_guest_email || "");
  const [source, setSource] = useState(booking.source);
  const [notes, setNotes] = useState(booking.notes || "");
  const [requests, setRequests] = useState(booking.special_requests || "");
  const [customerId, setCustomerId] = useState(
    String(booking.customer_id || ""),
  );
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [customerSearch, setCustomerSearch] = useState("");
  const [customersError, setCustomersError] = useState(false);
  const [customersLoading, setCustomersLoading] = useState(false);
  const [arrival, setArrival] = useState(booking.arrival_date);
  const [departure, setDeparture] = useState(booking.departure_date);
  const [rooms, setRooms] = useState<HotelRoomBookingDraft[]>(
    booking.rooms.map(bookedRoomDraft),
  );
  const [keepRates, setKeepRates] = useState(true);
  const [availability, setAvailability] = useState<HotelAvailability | null>(
    null,
  );
  const [availabilityLoading, setAvailabilityLoading] = useState(false);
  const [availabilityError, setAvailabilityError] = useState("");
  const [reload, setReload] = useState(0);
  const [rateRoomId, setRateRoomId] = useState(
    String(booking.rooms[0]?.id || ""),
  );
  const [effective, setEffective] = useState(today);
  const [mode, setMode] = useState<"percent" | "custom">("percent");
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const errorRef = useRef<HTMLParagraphElement>(null);

  const resetEditor = useCallback(() => {
    setName(booking.primary_guest_name);
    setPhone(booking.primary_guest_phone || "");
    setEmail(booking.primary_guest_email || "");
    setSource(booking.source);
    setNotes(booking.notes || "");
    setRequests(booking.special_requests || "");
    setCustomerId(String(booking.customer_id || ""));
    setCustomerSearch("");
    setReason("");
    setError("");
    setArrival(booking.arrival_date);
    setDeparture(booking.departure_date);
    setRooms(booking.rooms.map(bookedRoomDraft));
    setKeepRates(true);
    setRateRoomId(String(booking.rooms[0]?.id || ""));
    setMode("percent");
    setValue("");
    setEffective(
      booking.rooms[0]?.nights
        .filter(
          (night) =>
            night.stay_date >= today &&
            !night.posted_at &&
            night.status === "scheduled",
        )
        .sort((a, b) => a.stay_date.localeCompare(b.stay_date))[0]?.stay_date ||
        today,
    );
  }, [booking, today]);

  useEffect(() => {
    if (!open) return;
    resetEditor();
    setTab("guest");
  }, [open, resetEditor]);

  const dirty =
    name !== booking.primary_guest_name ||
    phone !== (booking.primary_guest_phone || "") ||
    email !== (booking.primary_guest_email || "") ||
    source !== booking.source ||
    notes !== (booking.notes || "") ||
    requests !== (booking.special_requests || "") ||
    customerId !== String(booking.customer_id || "") ||
    arrival !== booking.arrival_date ||
    departure !== booking.departure_date ||
    !keepRates ||
    value !== "" ||
    reason !== "" ||
    JSON.stringify(rooms) !==
      JSON.stringify(booking.rooms.map(bookedRoomDraft));
  const canDiscard = () =>
    !dirty || window.confirm("Discard unsaved booking changes?");
  const closeEditor = () => {
    if (!saving && canDiscard()) onOpenChange(false);
  };
  useEffect(() => {
    if (!open || !dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [open, dirty]);

  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);

  useEffect(() => {
    if (!open || !canLinkCustomer) return;
    let active = true;
    setCustomersLoading(true);
    setCustomersError(false);
    void apiClient
      .get(CustomerApis.listCustomers(booking.restaurant_id), {
        params: { skip: 0, limit: 500 },
      })
      .then((response) => {
        if (active) setCustomers(response.data?.data?.customers ?? []);
      })
      .catch(() => {
        if (active) setCustomersError(true);
      })
      .finally(() => {
        if (active) setCustomersLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, booking.restaurant_id, canLinkCustomer, reload]);

  useEffect(() => {
    setAvailability(null);
    if (!open || !preArrival || !arrival || !departure || departure <= arrival) {
      setAvailabilityLoading(false);
      setAvailabilityError(open && preArrival ? "Choose an arrival date and a departure date after arrival." : "");
      return;
    }
    let active = true;
    setAvailabilityLoading(true);
    setAvailabilityError("");
    void hotelPmsApi
      .getAvailability(booking.restaurant_id, arrival, departure, {
        exclude_booking_id: booking.id,
      })
      .then((data) => {
        if (active) setAvailability(data);
      })
      .catch((caught) => {
        if (active)
          setAvailabilityError(
            getApiErrorMessage(
              caught,
              "Room availability could not be loaded.",
            ),
          );
      })
      .finally(() => {
        if (active) setAvailabilityLoading(false);
      });
    return () => {
      active = false;
    };
  }, [
    open,
    preArrival,
    arrival,
    departure,
    booking.restaurant_id,
    booking.id,
    reload,
  ]);

  const optionForRoom = (
    draft: HotelRoomBookingDraft,
    option: HotelAvailabilityRateOption,
  ) =>
    revisionRateOption(
      draft,
      booking.rooms.find((room) => String(room.id) === draft.key)!,
      option,
      arrival,
      keepRates,
    );
  const reservationTotal = useMemo(() => {
    let total = 0;
    for (const draft of rooms) {
      const raw = availability?.room_types
        .find((row) => String(row.room_type.id) === draft.roomTypeId)
        ?.rate_options.find(
          (row) => String(row.rate_plan.id) === draft.ratePlanId,
        );
      const existing = booking.rooms.find(
        (room) => String(room.id) === draft.key,
      );
      if (!raw || !existing) return null;
      const quote = quoteHotelRoomRate(
        draft,
        revisionRateOption(draft, existing, raw, arrival, keepRates),
      );
      if (quote.total === null) return null;
      total += quote.total;
    }
    return total;
  }, [rooms, availability, booking.rooms, arrival, keepRates]);
  const rateRoom = booking.rooms.find((room) => String(room.id) === rateRoomId);
  const selectedNights =
    rateRoom?.nights
      .filter(
        (night) =>
          night.stay_date >= effective &&
          night.stay_date < booking.departure_date,
      )
      .sort((a, b) => a.stay_date.localeCompare(b.stay_date)) ?? [];
  const rateQuote = quoteHotelRoomRate(
    {
      ...newHotelRoomDraft("active"),
      rateMode: mode,
      rateValue: value,
      rateReason: reason,
    },
    {
      rate_plan: rateRoom?.rate_plan!,
      nightly_rates: selectedNights.map((night) => Number(night.unit_rate)),
      stay_total: selectedNights.reduce(
        (sum, night) => sum + Number(night.unit_rate),
        0,
      ),
    },
  );
  const processedSelected = selectedNights.some(
    (night) => night.posted_at || night.status !== "scheduled",
  );
  const filteredCustomers = customers.filter((customer) =>
    `${customer.name || customer.full_name || ""} ${customer.phone || ""} ${customer.email || ""}`
      .toLowerCase()
      .includes(customerSearch.toLowerCase()),
  );

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setError("");
    if (reason.trim().length < 3) {
      setError("Enter a reason of at least 3 characters.");
      return;
    }
    setSaving(true);
    try {
      if (tab === "guest") {
        if (!name.trim()) throw new Error("Enter the primary guest’s name.");
        await hotelPmsApi.updateBooking(booking.id, {
          version: booking.version,
          reason: reason.trim(),
          primary_guest_name: name.trim(),
          primary_guest_phone: phone.trim() || null,
          primary_guest_email: email.trim() || null,
          source: source.trim() || "direct",
          notes: notes.trim() || null,
          special_requests: requests.trim() || null,
          ...(canLinkCustomer &&
          customerId !== String(booking.customer_id || "")
            ? { customer_id: customerId ? Number(customerId) : null }
            : {}),
        });
      } else if (preArrival) {
        const payload = buildBookingRevision(
          booking,
          rooms,
          availability,
          arrival,
          departure,
          keepRates,
          reason,
        );
        if (
          !canAdjustRate &&
          (!keepRates || rooms.some((room) => room.rateMode !== "standard"))
        )
          throw new Error(
            "Rate-management permission is required to adjust prices.",
          );
        await hotelPmsApi.reviseBooking(booking.id, payload);
      } else {
        if (!stay || !canAdjustRate || !rateRoom)
          throw new Error(
            "Select a room and check your rate-management permission.",
          );
        if (effective < today || !selectedNights.length || processedSelected)
          throw new Error(
            "Select unposted nights from today onward. Posted charges cannot be changed here.",
          );
        if (rateQuote.error) throw new Error(rateQuote.error);
        await hotelPmsApi.reviseStayRate(stay.id, {
          booking_version: booking.version,
          stay_version: stay.version,
          booking_room_id: rateRoom.id,
          effective_date: effective,
          adjustment: {
            mode,
            value: Number(value),
            reason: reason.trim(),
            expected_nightly_rates: selectedNights.map((night) =>
              Number(night.unit_rate),
            ),
          },
        });
      }
      toast.success("Booking changes saved");
      onOpenChange(false);
      await onSaved();
    } catch (caught) {
      setError(
        getApiErrorMessage(
          caught,
          caught instanceof Error
            ? caught.message
            : "Changes could not be saved. Refresh the booking and try again.",
        ),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) closeEditor();
      }}
    >
      <DialogContent
        className="flex max-h-[92dvh] w-[calc(100%_-_1rem)] max-w-4xl flex-col gap-0 overflow-hidden p-0"
        aria-labelledby="booking-edit-title"
      >
        <DialogHeader className="shrink-0 border-b p-5 pr-12 text-left">
          <DialogTitle id="booking-edit-title">Edit booking</DialogTitle>
          <DialogDescription>
            {booking.primary_guest_name} · {booking.confirmation_code}
          </DialogDescription>
        </DialogHeader>
        <Tabs
          value={tab}
          onValueChange={(next) => {
            if (!saving && next !== tab && canDiscard()) {
              resetEditor();
              setTab(next);
              setError("");
            }
          }}
          className="flex min-h-0 flex-1 flex-col"
        >
          <TabsList className="mx-5 mt-4 grid shrink-0 grid-cols-2">
            <TabsTrigger value="guest" className="transition-colors">
              Guest details
            </TabsTrigger>
            <TabsTrigger
              value="rooms"
              disabled={!preArrival && !canAdjustRate}
              className="transition-colors"
            >
              {preArrival ? "Rooms & dates" : "Room rates"}
            </TabsTrigger>
          </TabsList>
          <form
            id="booking-edit-form"
            onSubmit={(event) => void submit(event)}
            className="min-h-0 space-y-4 overflow-y-auto overscroll-contain p-5"
          >
            <TabsContent value="guest" className="m-0 space-y-4">
              <p className="text-sm text-muted-foreground">
                These contact details apply to this booking. The customer’s
                saved profile is unchanged.
              </p>
              <div className="grid min-w-0 gap-4 sm:grid-cols-2">
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="edit-guest-name">Primary guest</Label>
                  <Input
                    id="edit-guest-name"
                    name="guest_name"
                    autoComplete="name"
                    required
                    maxLength={180}
                    value={name}
                    disabled={saving}
                    onChange={(event) => setName(event.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="edit-guest-phone">Phone</Label>
                  <Input
                    id="edit-guest-phone"
                    maxLength={60}
                    name="phone"
                    type="tel"
                    autoComplete="tel"
                    value={phone}
                    disabled={saving}
                    onChange={(event) => setPhone(event.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="edit-guest-email">Email</Label>
                  <Input
                    id="edit-guest-email"
                    maxLength={254}
                    name="email"
                    type="email"
                    autoComplete="email"
                    spellCheck={false}
                    value={email}
                    disabled={saving}
                    onChange={(event) => setEmail(event.target.value)}
                  />
                </div>
                {canLinkCustomer ? (
                  <div className="space-y-2 sm:col-span-2">
                    <Label htmlFor="edit-customer-search">
                      Find linked customer
                    </Label>
                    <Input
                      id="edit-customer-search"
                      name="customer_search"
                      autoComplete="off"
                      value={customerSearch}
                      disabled={saving || customersLoading || customersError}
                      onChange={(event) =>
                        setCustomerSearch(event.target.value)
                      }
                    />
                    <Label htmlFor="edit-linked-customer">
                      Linked customer
                    </Label>
                    <select
                      id="edit-linked-customer"
                      name="customer_id"
                      className={nativeSelect}
                      value={customerId}
                      disabled={saving || customersLoading || customersError}
                      onChange={(event) => {
                        setCustomerId(event.target.value);
                        const selected = customers.find(
                          (customer) =>
                            String(customer.id) === event.target.value,
                        );
                        if (selected) {
                          setName(selected.name || selected.full_name || name);
                          setPhone(selected.phone || "");
                          setEmail(selected.email || "");
                        }
                      }}
                    >
                      <option value="">No linked customer</option>
                      {customerId &&
                      !filteredCustomers.some(
                        (customer) => String(customer.id) === customerId,
                      ) ? (
                        <option value={customerId}>
                          Selected customer (#{customerId})
                        </option>
                      ) : null}
                      {filteredCustomers.map((customer) => (
                        <option key={customer.id} value={customer.id}>
                          {customer.name || customer.full_name || "Guest"}
                          {customer.phone ? ` · ${customer.phone}` : ""}
                        </option>
                      ))}
                    </select>
                    {customersLoading ? (
                      <p
                        role="status"
                        className="text-xs text-muted-foreground"
                      >
                        Loading customers…
                      </p>
                    ) : customersError ? (
                      <p className="text-xs text-destructive">
                        Customers could not be loaded.{" "}
                        <button
                          type="button"
                          className="underline focus-visible:ring-2 focus-visible:ring-ring"
                          onClick={() => setReload((value) => value + 1)}
                        >
                          Retry
                        </button>
                      </p>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        Changing the linked customer affects future billing.
                        Previously recorded payments remain with their original
                        records.
                      </p>
                    )}
                  </div>
                ) : null}
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="edit-booking-source">Booking source</Label>
                  <Input
                    id="edit-booking-source"
                    name="source"
                    autoComplete="off"
                    maxLength={40}
                    value={source}
                    disabled={saving}
                    onChange={(event) => setSource(event.target.value)}
                  />
                </div>
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="edit-special-requests">
                    Special requests
                  </Label>
                  <Textarea
                    id="edit-special-requests"
                    name="special_requests"
                    maxLength={4000}
                    value={requests}
                    disabled={saving}
                    onChange={(event) => setRequests(event.target.value)}
                    className="focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="edit-booking-notes">Staff notes</Label>
                  <Textarea
                    id="edit-booking-notes"
                    name="notes"
                    maxLength={4000}
                    value={notes}
                    disabled={saving}
                    onChange={(event) => setNotes(event.target.value)}
                    className="focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>
              </div>
            </TabsContent>
            <TabsContent value="rooms" className="m-0 space-y-4">
              {preArrival ? (
                <>
                  <div className="grid min-w-0 gap-3 sm:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="edit-arrival">Arrival</Label>
                      <Input
                        id="edit-arrival"
                        name="arrival_date"
                        type="date"
                        value={arrival}
                        disabled={saving}
                        onChange={(event) => setArrival(event.target.value)}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="edit-departure">Departure</Label>
                      <Input
                        id="edit-departure"
                        name="departure_date"
                        type="date"
                        min={arrival}
                        value={departure}
                        disabled={saving}
                        onChange={(event) => setDeparture(event.target.value)}
                      />
                    </div>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    Existing guests stay attached to their rooms. Date or room
                    changes are checked against current availability.
                  </p>
                  {canAdjustRate ? (
                    <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm">
                      <input
                        type="checkbox"
                        checked={keepRates}
                        disabled={saving}
                        onChange={(event) => setKeepRates(event.target.checked)}
                        className="mt-1 h-4 w-4 accent-primary"
                      />
                      <span>
                        Keep agreed rates for unchanged room types, booking
                        options, and dates. New dates use current standard
                        rates.
                      </span>
                    </label>
                  ) : null}
                  {availabilityLoading ? (
                    <p
                      role="status"
                      className="flex items-center gap-2 text-sm"
                    >
                      <Loader2
                        aria-hidden="true"
                        className="h-4 w-4 animate-spin motion-reduce:animate-none"
                      />
                      Checking availability…
                    </p>
                  ) : availabilityError ? (
                    <div role="alert" className="space-y-2 text-sm">
                      <p>{availabilityError}</p>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setReload((value) => value + 1)}
                      >
                        Retry availability
                      </Button>
                    </div>
                  ) : (
                    <BookingRoomsEditor
                      rooms={rooms}
                      onChange={setRooms}
                      availability={availability}
                      disabled={saving || !availability}
                      canAdjustRate={canAdjustRate}
                      allowRoomCountChanges={false}
                      showOccupants={false}
                      rateOptionForRoom={optionForRoom}
                    />
                  )}
                  <div className="flex flex-wrap justify-between gap-2 border-t pt-3 text-sm tabular-nums">
                    <span>
                      Current room total:{" "}
                      {hotelCurrency(
                        booking.rooms.reduce(
                          (sum, room) =>
                            sum + hotelMoney(room.room_charge_total),
                          0,
                        ),
                        booking.currency,
                      )}
                    </span>
                    <strong>
                      Revised room total:{" "}
                      {reservationTotal === null
                        ? "Review room selections"
                        : hotelCurrency(reservationTotal, booking.currency)}
                    </strong>
                  </div>
                </>
              ) : (
                <>
                  <p className="text-sm text-muted-foreground">
                    Change the rate for unposted nights from the effective date
                    through departure. Posted charges and booked early-checkout
                    terms are kept.
                  </p>
                  <div className="space-y-2">
                    <Label htmlFor="edit-rate-room">Booked room</Label>
                    <select
                      id="edit-rate-room"
                      className={nativeSelect}
                      value={rateRoomId}
                      disabled={saving}
                      onChange={(event) => {
                        setRateRoomId(event.target.value);
                        setValue("");
                      }}
                    >
                      <option value="" disabled>
                        Choose a room
                      </option>
                      {booking.rooms.map((room) => (
                        <option key={room.id} value={room.id}>
                          {room.assigned_room?.number || room.room_type.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="edit-rate-date">Apply from night of</Label>
                    <Input
                      id="edit-rate-date"
                      name="effective_date"
                      type="date"
                      min={today}
                      max={hotelDate(
                        addDays(parseISO(booking.departure_date), -1),
                      )}
                      value={effective}
                      disabled={saving}
                      onChange={(event) => setEffective(event.target.value)}
                    />
                  </div>
                  <div className="grid min-w-0 gap-3 sm:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="edit-rate-mode">Rate change</Label>
                      <select
                        id="edit-rate-mode"
                        className={nativeSelect}
                        value={mode}
                        disabled={saving}
                        onChange={(event) => {
                          setMode(event.target.value as typeof mode);
                          setValue("");
                        }}
                      >
                        <option value="percent">
                          Discount booked rates (%)
                        </option>
                        <option value="custom">Custom nightly rate</option>
                      </select>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="edit-rate-value">
                        {mode === "percent"
                          ? "Discount (%)"
                          : "New nightly rate"}
                      </Label>
                      <Input
                        id="edit-rate-value"
                        name="rate_value"
                        inputMode="decimal"
                        autoComplete="off"
                        value={value}
                        disabled={saving}
                        onChange={(event) => setValue(event.target.value)}
                      />
                    </div>
                  </div>
                  <div
                    className="space-y-2 border-t pt-3 text-sm tabular-nums"
                    aria-live="polite"
                  >
                    <p>
                      {selectedNights.length} selected night(s) · Current
                      charges:{" "}
                      {hotelCurrency(rateQuote.standardTotal, booking.currency)}
                    </p>
                    <p className="font-semibold">
                      Revised charges:{" "}
                      {rateQuote.total === null
                        ? "Enter a valid rate"
                        : hotelCurrency(rateQuote.total, booking.currency)}
                    </p>
                    {rateRoom && rateQuote.total !== null ? (
                      <p>
                        Revised room total:{" "}
                        {hotelCurrency(
                          hotelMoney(rateRoom.room_charge_total) -
                            rateQuote.standardTotal +
                            rateQuote.total,
                          booking.currency,
                        )}
                      </p>
                    ) : null}
                    {processedSelected ? (
                      <p className="text-destructive">
                        Some selected nights have already been processed. Choose
                        a later effective date.
                      </p>
                    ) : null}
                    <p className="text-muted-foreground">
                      Payments are unchanged. Any resulting guest credit stays
                      on the bill for refund or settlement.
                    </p>
                  </div>
                </>
              )}
            </TabsContent>
            <div className="space-y-2 border-t pt-4">
              <Label htmlFor="booking-edit-reason">Reason for change</Label>
              <Textarea
                id="booking-edit-reason"
                name="change_reason"
                required
                minLength={3}
                maxLength={500}
                value={reason}
                disabled={saving}
                onChange={(event) => setReason(event.target.value)}
                className="focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
            {error ? (
              <p
                ref={errorRef}
                tabIndex={-1}
                role="alert"
                className="text-sm text-destructive focus:outline-none focus:ring-2 focus:ring-ring"
              >
                {error}
              </p>
            ) : null}
          </form>
        </Tabs>
        <DialogFooter className="shrink-0 flex-row justify-end gap-2 border-t p-4 [&_button]:min-h-11">
          <Button
            type="button"
            variant="outline"
            disabled={saving}
            onClick={closeEditor}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            form="booking-edit-form"
            disabled={
              saving ||
              (tab === "rooms" &&
                preArrival &&
                (availabilityLoading || !availability))
            }
          >
            {saving ? "Saving…" : "Save changes"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
