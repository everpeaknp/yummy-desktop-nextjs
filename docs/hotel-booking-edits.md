# Editing bookings and active stays

Open **Booking details → Edit booking**. Guest contact details, source, notes,
and special requests can be corrected before arrival or while checked in. The
primary named guest is kept in sync. These fields are booking snapshots; the
customer's saved profile and historical payment records are unchanged.

Linking another customer during a stay additionally requires `hotel.folio.edit`.
The server validates that the selected customer belongs to this property and is
active. General editing requires `hotel.bookings.manage`.

Before arrival, **Rooms & dates** edits arrival/departure, room types, assigned
rooms, booking options, and occupancy for the existing booked rooms. Existing
room/guest identities remain. It does not add or delete booked rooms. Capacity,
physical room availability, duplicate assignments, named guest counts, and
room occupancy limits are validated on the server.

Agreed prices remain for overlapping dates with unchanged room types/options.
New dates and changed room types/options use current standard rates. Staff with
`hotel.rates.manage` can explicitly reset to standard prices or apply per-room
discounts/custom prices. The preview and server use the same per-night half-up
rounding. Expected baseline prices and booking versions reject stale requests.

During an active stay, **Room rates** changes a selected room's unposted nights
from an effective date through departure. Dates before today or the property's
current business date, processed nights, and prepared early checkout are
rejected. Posted charges and early-departure terms remain intact. Use the
existing **Move room**, **Extend stay**, and checkout actions for active room
and date changes.

Rate reductions can create guest credit. **Refund credit** uses the existing
refund flow and keeps the guest checked in. Checkout refunds continue checkout
only when explicitly started through checkout. Payments/refunds are never
silently changed by a rate edit.

All revisions record the actor, reason, old/new room values and rates in the
same transaction. Settings are read without implicit commits, keeping mutation
locks held. Night audit locks the folio and refreshes the night under lock before
posting, so it does not post a rate read before a concurrent revision.

Deploy the backend first; no migration is required. Contracts:

- Existing `PATCH /hotel/v2/bookings/{id}` now allows non-payment details on an
  active booking and accepts an optional audit reason for legacy compatibility.
- `POST /hotel/v2/bookings/{id}/revise`: version, dates, existing room rows,
  expected baseline prices, optional rate adjustments, reason.
- `POST /hotel/v2/stays/{id}/revise-rate`: booking/stay versions, booked room ID,
  effective date, and rate adjustment with expected baseline prices/reason.

Validation uses isolated backend session doubles and web component tests. Test
on a disposable database/property before release: revision followed by check-in,
overlapping reservations, active guest/customer edits, night audit racing a
rate change, payment racing a rate reduction, and refunds without checkout.
Local sample-data rendering does not verify these database/deployed behaviors.

## Correcting an accidental extension

Open **Booking details → Manage stay → Shorten stay**. Select the corrected
departure, review the charge reduction, and enter a reason. This removes some
or all unused added room nights while keeping the guest checked in. The new
departure cannot precede the original booked departure, today, or the property's
current business date. Original booked nights use the early-checkout process.

`POST /hotel/v2/stays/{id}/shorten` requires `hotel.bookings.manage`, both booking
and stay versions, the new departure, expected removed charges, and a reason.
The server locks the stay, booking, folios, and affected nights. It rejects
processed nights, any bill reference (including voided entries), closed bills,
stale amounts/versions, and prepared early checkout. Only unposted error rows
are removed, with their IDs, dates, prices, actor and reason recorded in audit.
Original booking terms, payments, room service and room assignments remain.
Later checkout calculations exclude the corrected nights; re-extending can
create fresh nights for the same dates. No migration is required.

Isolated regressions cover full/partial correction, rejection states, later
early-checkout quotes, re-extension and UI submission. Before release, verify
on a disposable database: correction racing night audit/payment, persistence
of removed rows and audit, re-extension, and checkout after correction.
