import { format, parseISO } from "date-fns";
import { ReceiptText } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  buildHotelBillSummary,
  hotelBillActivityAmountLabel,
  hotelBillActivityLabel,
  hotelPaymentLabel,
  hotelPaymentReference,
} from "@/lib/hotel/bill-summary";
import type { HotelFolio } from "@/lib/hotel/types";
import { hotelMoney } from "@/lib/hotel/types";
import { cn } from "@/lib/utils";
import { hotelCurrency } from "./hotel-ui";

interface Props {
  folio: HotelFolio;
  unpostedRoomCharges?: string | number;
}

export function GuestBillCard({ folio, unpostedRoomCharges = 0 }: Props) {
  const summary = buildHotelBillSummary(folio, unpostedRoomCharges);
  const status =
    summary.paymentStatus === "due"
      ? {
          label: "Payment due",
          badge: "destructive" as const,
        }
      : summary.paymentStatus === "credit"
        ? {
            label: "Guest credit",
            badge: "warning" as const,
          }
        : {
            label: "Paid in full",
            badge: "success" as const,
          };

  return (
    <section className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="font-semibold">Guest bill</h4>
            <Badge variant={status.badge}>{status.label}</Badge>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Bill {folio.folio_number}
          </p>
        </div>
      </div>

      <div className="space-y-5">
        <dl className="grid grid-cols-2 gap-4 border-b pb-4">
          <SummaryMetric
            label="Total bill"
            value={summary.totalBill}
            currency={folio.currency}
          />
          <SummaryMetric
            label="Amount paid"
            value={summary.amountPaid}
            currency={folio.currency}
          />
        </dl>

        <section>
          <h5 className="mb-2 font-semibold">Bill breakdown</h5>
          <div className="overflow-hidden rounded-xl border">
            <BreakdownRow
              label="Room charges"
              value={summary.roomCharges}
              currency={folio.currency}
            />
            <BreakdownRow
              label="Room service"
              value={summary.roomServiceCharges}
              currency={folio.currency}
            />
            {summary.otherCharges > 0.005 ? (
              <BreakdownRow
                label="Other charges"
                value={summary.otherCharges}
                currency={folio.currency}
              />
            ) : null}
            {summary.discounts > 0.005 ? (
              <BreakdownRow
                label="Discounts"
                value={summary.discounts}
                currency={folio.currency}
                subtract
              />
            ) : null}
            {summary.otherCredits > 0.005 ? (
              <BreakdownRow
                label="Other credits"
                value={summary.otherCredits}
                currency={folio.currency}
                subtract
              />
            ) : null}
          </div>
          {summary.remainingRoomCharges > 0.005 ? (
            <p className="mt-2 text-xs text-muted-foreground">
              Room charges include{" "}
              {hotelCurrency(summary.remainingRoomCharges, folio.currency)} for
              the remaining booked nights.
            </p>
          ) : null}
        </section>

        <section>
          <div className="mb-2 flex items-center justify-between">
            <h5 className="font-semibold">Payments and refunds</h5>
            <span className="text-xs text-muted-foreground">
              {summary.payments.length} record(s)
            </span>
          </div>
          {summary.payments.length ? (
            <div className="overflow-hidden rounded-xl border">
              {summary.payments.map((entry) => (
                <div
                  key={entry.id}
                  className="flex items-center justify-between gap-4 border-b px-4 py-3 last:border-0"
                >
                  <div>
                    <p className="font-medium">{hotelPaymentLabel(entry)}</p>
                    <p className="text-xs text-muted-foreground">
                      {format(parseISO(entry.service_date), "d MMM yyyy")}
                      {hotelPaymentReference(entry)
                        ? ` · ${hotelPaymentReference(entry)}`
                        : ""}
                    </p>
                  </div>
                  <p
                    className={cn(
                      "font-semibold",
                      entry.entry_type === "refund"
                        ? "text-rose-600"
                        : "text-emerald-600",
                    )}
                  >
                    {entry.entry_type === "refund" ? "- " : ""}
                    {hotelCurrency(
                      Math.abs(hotelMoney(entry.amount)),
                      folio.currency,
                    )}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              No payments or refunds recorded yet.
            </p>
          )}
        </section>

        <details className="group rounded-xl border">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <ReceiptText
              aria-hidden="true"
              className="h-4 w-4 text-muted-foreground"
            />
            View bill activity
            <span className="ml-auto text-xs font-normal text-muted-foreground">
              {summary.activity.length} record(s)
            </span>
          </summary>
          <div className="border-t">
            {summary.activity.length ? (
              summary.activity.map((entry) => (
                <div
                  key={entry.id}
                  className="flex items-center justify-between gap-4 border-b px-4 py-3 text-sm last:border-0"
                >
                  <div>
                    <p className="font-medium">
                      {hotelBillActivityLabel(entry)}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {format(parseISO(entry.service_date), "d MMM yyyy")} ·{" "}
                      {hotelBillActivityAmountLabel(entry)}
                    </p>
                  </div>
                  <p
                    className={cn(
                      "font-semibold",
                      hotelMoney(entry.amount) < 0 && "text-emerald-600",
                    )}
                  >
                    {hotelCurrency(
                      Math.abs(hotelMoney(entry.amount)),
                      folio.currency,
                    )}
                  </p>
                </div>
              ))
            ) : (
              <p className="p-4 text-sm text-muted-foreground">
                No bill activity yet.
              </p>
            )}
          </div>
        </details>
      </div>
    </section>
  );
}

function SummaryMetric({
  label,
  value,
  currency,
}: {
  label: string;
  value: number;
  currency: string;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 break-words font-semibold tabular-nums">
        {hotelCurrency(value, currency)}
      </dd>
    </div>
  );
}

function BreakdownRow({
  label,
  value,
  currency,
  subtract = false,
}: {
  label: string;
  value: number;
  currency: string;
  subtract?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 text-sm last:border-0">
      <span className="text-muted-foreground">{label}</span>
      <span className={cn("font-medium", subtract && "text-emerald-600")}>
        {subtract ? "- " : ""}
        {hotelCurrency(value, currency)}
      </span>
    </div>
  );
}
