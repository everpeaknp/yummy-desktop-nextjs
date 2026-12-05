# Correcting accidental check-in

Booking details now separates Overview, Bill, Room service, and Manage stay.
Payment and checkout remain available in the fixed footer while an active stay
is loaded. Existing payment, refund, early departure, and room-order flows are
reused.

For an accidental check-in, open **Manage stay → Undo check-in** and enter a
reason. Staff need both `hotel.checkin` and `hotel.bookings.manage`.

The backend must be deployed before this web change. The additive endpoint is
`POST /hotel/v2/stays/{stay_id}/undo-check-in`, with `stay_version`,
`booking_version`, and a trimmed reason of 3–500 characters. It returns the
confirmed booking. No migration is required.

Undo applies only to an unused check-in made on the property's current local
date. Deposits, any folio entries (including voided entries), payment records,
any room-service orders (including canceled orders), processed room nights,
room moves, early checkout, or stale versions block the correction. Existing
financial and order records must be resolved using the recorded checkout flow.

The operation locks the stay, booking, folios, and rooms, writes an audit event
with the actor, reason, original check-in time and room IDs, and removes only
the unused stay shell and empty folios/assignments in the same transaction.
Guest, booking, prices, dates, and physical room reservations remain. Occupancy
returns to vacant; cleanliness is unchanged because this action corrects a
check-in that did not happen. The confirmed booking can be checked in again or
canceled through the existing arrival actions. A database integrity conflict
rolls back the transaction and returns HTTP 409.

Focused checks:

```powershell
npx.cmd vitest run components/hotel/booking-detail-dialog.test.tsx lib/hotel/api.test.ts lib/hotel/bill-summary.test.ts
```

In the backend checkout (isolated mocks; no database connection):

```powershell
.\venv\Scripts\python.exe -m pytest --confcutdir=tests/unit tests/unit/hotel_undo_checkin_spec.py -q
```

Before deployment, verify on a disposable property that undo followed by a new
check-in succeeds, room reservations remain intact, the audit event exists,
and concurrent payment/order requests cannot erase activity. These database
and deployed-state checks are separate from the unit tests.
