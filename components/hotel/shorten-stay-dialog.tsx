"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { addDays, format, parseISO } from "date-fns";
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
import { Textarea } from "@/components/ui/textarea";
import { getApiErrorMessage } from "@/lib/api-error-message";
import { hotelDate, hotelPmsApi } from "@/lib/hotel/api";
import {
  minimumCorrectedDeparture,
  quoteShortenedStay,
} from "@/lib/hotel/shorten-stay";
import type { HotelBooking, HotelStay } from "@/lib/hotel/types";
import { hotelCurrency } from "./hotel-ui";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  booking: HotelBooking;
  stay: HotelStay;
  onSaved: () => Promise<void> | void;
};
export function ShortenStayDialog({
  open,
  onOpenChange,
  booking,
  stay,
  onSaved,
}: Props) {
  const today = hotelDate(new Date());
  const minimum = minimumCorrectedDeparture(booking, today);
  const [departure, setDeparture] = useState(minimum);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const errorRef = useRef<HTMLParagraphElement>(null);
  const dirty = departure !== minimum || Boolean(reason);
  const close = () => {
    if (!saving && (!dirty || window.confirm("Discard unsaved stay correction?"))) onOpenChange(false);
  };
  useEffect(() => {
    if (!open || !dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [open, dirty]);
  useEffect(() => {
    if (open) {
      setDeparture(minimum);
      setReason("");
      setError("");
    }
  }, [open, minimum, booking.id]);
  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);
  const quote = quoteShortenedStay(booking, departure, today);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    if (quote.error || quote.removedCharges === null) {
      setError(quote.error || "Review the extra-night charges.");
      return;
    }
    if (reason.trim().length < 3) {
      setError("Enter a correction reason of at least 3 characters.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await hotelPmsApi.shortenStay(stay.id, {
        stay_version: stay.version,
        booking_version: booking.version,
        new_departure_date: departure,
        expected_removed_charges: quote.removedCharges,
        reason: reason.trim(),
      });
      toast.success("Extra nights removed. Guest remains checked in.");
      onOpenChange(false);
      await onSaved();
    } catch (caught) {
      setError(
        getApiErrorMessage(
          caught,
          "Could not remove extra nights. Refresh the booking and try again.",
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
        if (!next) close();
      }}
    >
      <DialogContent
        className="flex max-h-[90dvh] w-[calc(100%_-_1rem)] max-w-lg flex-col gap-0 overflow-hidden p-0"
        aria-labelledby="shorten-stay-title"
      >
        <DialogHeader className="shrink-0 border-b p-5 pr-12 text-left">
          <DialogTitle id="shorten-stay-title">Shorten stay</DialogTitle>
          <DialogDescription className="break-words">
            Correct an accidental extension for {booking.primary_guest_name}.
            The guest stays checked in.
          </DialogDescription>
        </DialogHeader>
        <form
          id="shorten-stay-form"
          onSubmit={(event) => void submit(event)}
          className="space-y-4 overflow-y-auto overscroll-contain p-5"
        >
          <dl className="grid grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-muted-foreground">Originally booked until</dt>
              <dd className="mt-1 font-medium">
                {format(
                  parseISO(booking.original_departure_date),
                  "d MMM yyyy",
                )}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Current departure</dt>
              <dd className="mt-1 font-medium">
                {format(parseISO(booking.departure_date), "d MMM yyyy")}
              </dd>
            </div>
          </dl>
          <div className="space-y-2">
            <Label htmlFor="shortened-departure">
              Corrected departure date
            </Label>
            <Input
              id="shortened-departure"
              name="new_departure_date"
              autoComplete="off"
              className="[color-scheme:light] dark:[color-scheme:dark]"
              type="date"
              min={minimum}
              max={hotelDate(addDays(parseISO(booking.departure_date), -1))}
              value={departure}
              required
              disabled={saving}
              onChange={(event) => setDeparture(event.target.value)}
            />
          </div>
          <div className="space-y-2 border-y py-3 text-sm" aria-live="polite">
            {quote.error ? (
              <p className="text-destructive">{quote.error}</p>
            ) : (
              <>
                <p>
                  {quote.removedNights} extra room night(s) will be removed.
                </p>
                <p className="font-semibold tabular-nums">
                  Room charges decrease by{" "}
                  {hotelCurrency(quote.removedCharges!, booking.currency)}
                </p>
              </>
            )}
            <p className="text-muted-foreground">
              No early-checkout fee is added. Payments and room-service charges
              stay on the bill. Any guest credit can be refunded separately.
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="shorten-stay-reason">Correction reason</Label>
            <Textarea
              id="shorten-stay-reason"
              name="reason"
              autoComplete="off"
              value={reason}
              required
              minLength={3}
              maxLength={500}
              disabled={saving}
              onChange={(event) => setReason(event.target.value)}
              className="focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
          <p className="text-xs text-muted-foreground">
            Only unused nights added after the original departure can be removed
            here. Leaving earlier than the original booking uses the
            early-checkout process.
          </p>
          {error ? (
            <p
              role="alert"
              ref={errorRef}
              tabIndex={-1}
              className="text-sm text-destructive focus:outline-none focus:ring-2 focus:ring-ring"
            >
              {error}
            </p>
          ) : null}
        </form>
        <DialogFooter className="shrink-0 flex-row justify-end gap-2 border-t p-4 [&_button]:min-h-11">
          <Button
            type="button"
            variant="outline"
            disabled={saving}
            onClick={close}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            form="shorten-stay-form"
            disabled={saving || Boolean(quote.error)}
          >
            {saving ? "Removing…" : "Remove extra nights"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
