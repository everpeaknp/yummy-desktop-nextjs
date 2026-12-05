"use client";

import { BedDouble, Plus, Trash2, UserPlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  type HotelRoomBookingDraft,
  newHotelRoomDraft,
  quoteHotelRoomRate,
  roomTypeSelectionCount,
  UNASSIGNED_HOTEL_ROOM,
} from "@/lib/hotel/booking-draft";
import type {
  HotelAvailability,
  HotelAvailabilityRateOption,
} from "@/lib/hotel/types";
import { hotelRateContractLabel } from "@/lib/hotel/rate-plan";
import { hotelCurrency } from "./hotel-ui";

interface Props {
  availability: HotelAvailability | null;
  rooms: HotelRoomBookingDraft[];
  onChange: (rooms: HotelRoomBookingDraft[]) => void;
  disabled?: boolean;
  canAdjustRate?: boolean;
  allowRoomCountChanges?: boolean;
  showOccupants?: boolean;
  rateOptionForRoom?: (
    room: HotelRoomBookingDraft,
    option: HotelAvailabilityRateOption,
  ) => HotelAvailabilityRateOption;
}

export function BookingRoomsEditor({
  availability,
  rooms,
  onChange,
  disabled = false,
  canAdjustRate = false,
  allowRoomCountChanges = true,
  showOccupants = true,
  rateOptionForRoom,
}: Props) {
  const update = (key: string, values: Partial<HotelRoomBookingDraft>) =>
    onChange(
      rooms.map((room) => (room.key === key ? { ...room, ...values } : room)),
    );
  const selectedPhysicalRooms = new Set(
    rooms
      .map((room) => room.assignedRoomId)
      .filter((roomId) => roomId !== UNASSIGNED_HOTEL_ROOM),
  );
  const availableInventory =
    availability?.room_types.reduce(
      (total, row) => total + row.available_inventory,
      0,
    ) ?? 0;
  const canAdd = rooms.length < availableInventory;

  return (
    <div className="min-w-0 space-y-3 md:col-span-2">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium">Rooms</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {allowRoomCountChanges
              ? "Add every room in this booking. All charges will appear on one guest bill."
              : "Update existing booked rooms. Named guests are preserved."}
          </p>
        </div>
        {allowRoomCountChanges ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="shrink-0"
            disabled={disabled || !canAdd || !availability}
            onClick={() => {
              const firstAvailable = availability?.room_types.find(
                (row) =>
                  roomTypeSelectionCount(rooms, String(row.room_type.id)) <
                  row.available_inventory,
              );
              onChange([
                ...rooms,
                newHotelRoomDraft(
                  `room-${Date.now()}-${rooms.length}`,
                  firstAvailable ? String(firstAvailable.room_type.id) : "",
                  firstAvailable?.rate_options[0]
                    ? String(firstAvailable.rate_options[0].rate_plan.id)
                    : "",
                ),
              ]);
            }}
          >
            <Plus aria-hidden="true" className="mr-2 h-4 w-4" />
            Add room
          </Button>
        ) : null}
      </div>

      {rooms.map((room, index) => {
        const selectedType = availability?.room_types.find(
          (row) => String(row.room_type.id) === room.roomTypeId,
        );
        const rawRate = selectedType?.rate_options.find(
          (option) => String(option.rate_plan.id) === room.ratePlanId,
        );
        const selectedRate =
          rawRate && rateOptionForRoom
            ? rateOptionForRoom(room, rawRate)
            : rawRate;
        const quote = quoteHotelRoomRate(room, selectedRate);
        const adjusted = room.rateMode !== "standard";
        const rateErrorId = `${room.key}-rate-error`;
        const physicalRooms =
          selectedType?.available_rooms.filter(
            (candidate) =>
              room.assignedRoomId === String(candidate.id) ||
              !selectedPhysicalRooms.has(String(candidate.id)),
          ) ?? [];
        return (
          <section
            key={room.key}
            className="min-w-0 rounded-xl border bg-muted/10 p-4"
          >
            <div className="mb-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="rounded-lg bg-orange-500/10 p-2 text-orange-600">
                  <BedDouble aria-hidden="true" className="h-4 w-4" />
                </span>
                <div>
                  <p className="font-semibold">Room {index + 1}</p>
                  <p className="text-xs text-muted-foreground">
                    {selectedRate && quote.total !== null
                      ? hotelCurrency(quote.total)
                      : "Select room and rate"}
                  </p>
                </div>
              </div>
              {allowRoomCountChanges && rooms.length > 1 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={disabled}
                  aria-label={`Remove room ${index + 1}`}
                  onClick={() =>
                    onChange(
                      rooms.filter((candidate) => candidate.key !== room.key),
                    )
                  }
                >
                  <Trash2
                    aria-hidden="true"
                    className="h-4 w-4 text-destructive"
                  />
                </Button>
              ) : null}
            </div>

            <div className="grid min-w-0 grid-cols-1 gap-3 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor={`${room.key}-type`}>Room type</Label>
                <Select
                  value={room.roomTypeId}
                  disabled={disabled}
                  onValueChange={(value) => {
                    const nextType = availability?.room_types.find(
                      (row) => String(row.room_type.id) === value,
                    );
                    update(room.key, {
                      roomTypeId: value,
                      ratePlanId: nextType?.rate_options[0]
                        ? String(nextType.rate_options[0].rate_plan.id)
                        : "",
                      assignedRoomId: UNASSIGNED_HOTEL_ROOM,
                      rateMode: "standard",
                      rateValue: "",
                      rateReason: "",
                    });
                  }}
                >
                  <SelectTrigger id={`${room.key}-type`}>
                    <SelectValue placeholder="Select room type" />
                  </SelectTrigger>
                  <SelectContent>
                    {availability?.room_types.map((row) => {
                      const usedElsewhere = roomTypeSelectionCount(
                        rooms,
                        String(row.room_type.id),
                        room.key,
                      );
                      const selectable =
                        usedElsewhere < row.available_inventory;
                      return (
                        <SelectItem
                          key={row.room_type.id}
                          value={String(row.room_type.id)}
                          disabled={!selectable}
                        >
                          {row.room_type.name} ·{" "}
                          {Math.max(0, row.available_inventory - usedElsewhere)}{" "}
                          left · {rateOptionForRoom ? "Standard " : ""}
                          {hotelCurrency(row.stay_total)}
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor={`${room.key}-plan`}>Booking option</Label>
                <Select
                  value={room.ratePlanId}
                  disabled={
                    disabled ||
                    !selectedType ||
                    selectedType.rate_options.length === 0
                  }
                  onValueChange={(value) =>
                    update(room.key, {
                      ratePlanId: value,
                      rateMode: "standard",
                      rateValue: "",
                      rateReason: "",
                    })
                  }
                >
                  <SelectTrigger id={`${room.key}-plan`}>
                    <SelectValue placeholder="Select rate and checkout terms" />
                  </SelectTrigger>
                  <SelectContent>
                    {selectedType?.rate_options.map((option) => (
                      <SelectItem
                        key={option.rate_plan.id}
                        value={String(option.rate_plan.id)}
                      >
                        {option.rate_plan.name} ·{" "}
                        {hotelCurrency(
                          rateOptionForRoom
                            ? rateOptionForRoom(room, option).stay_total
                            : option.stay_total,
                        )}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {selectedRate ? (
                  <p className="text-xs text-muted-foreground">
                    Early checkout:{" "}
                    {hotelRateContractLabel(
                      selectedRate.rate_plan.early_departure_policy,
                      selectedRate.rate_plan.early_departure_value,
                    )}
                  </p>
                ) : selectedType ? (
                  <p className="text-xs text-destructive">
                    No price is available for this room type and stay.
                  </p>
                ) : null}
              </div>
              <div className="space-y-2">
                <Label htmlFor={`${room.key}-physical-room`}>Room</Label>
                <Select
                  value={room.assignedRoomId}
                  disabled={disabled || !selectedType}
                  onValueChange={(value) =>
                    update(room.key, { assignedRoomId: value })
                  }
                >
                  <SelectTrigger id={`${room.key}-physical-room`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={UNASSIGNED_HOTEL_ROOM}>
                      Assign later at front desk
                    </SelectItem>
                    {physicalRooms.map((candidate) => (
                      <SelectItem
                        key={candidate.id}
                        value={String(candidate.id)}
                      >
                        Room {candidate.number}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor={`${room.key}-adults`}>Adults</Label>
                <Input
                  id={`${room.key}-adults`}
                  type="number"
                  min={1}
                  max={selectedType?.room_type.max_adults}
                  value={room.adults}
                  disabled={disabled}
                  onChange={(event) =>
                    update(room.key, { adults: event.target.value })
                  }
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor={`${room.key}-children`}>Children</Label>
                <Input
                  id={`${room.key}-children`}
                  type="number"
                  min={0}
                  max={selectedType?.room_type.max_children}
                  value={room.children}
                  disabled={disabled}
                  onChange={(event) =>
                    update(room.key, { children: event.target.value })
                  }
                />
              </div>
            </div>

            {selectedRate ? (
              <div className="mt-4 space-y-3 border-t pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm tabular-nums">
                    {rateOptionForRoom
                      ? "Selected stay price:"
                      : "Standard stay price:"}{" "}
                    <span className="font-medium">
                      {hotelCurrency(quote.standardTotal)}
                    </span>
                  </p>
                  {canAdjustRate && !adjusted ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={disabled}
                      aria-label={`Adjust rate for room ${index + 1}`}
                      onClick={() =>
                        update(room.key, {
                          rateMode: "percent",
                          rateValue: "",
                          rateReason: "",
                        })
                      }
                    >
                      Adjust rate
                    </Button>
                  ) : null}
                </div>
                {adjusted ? (
                  <>
                    <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="space-y-2">
                        <Label htmlFor={`${room.key}-rate-mode`}>
                          Rate for this booking
                        </Label>
                        <Select
                          value={room.rateMode}
                          disabled={disabled || !canAdjustRate}
                          onValueChange={(value) =>
                            update(room.key, {
                              rateMode:
                                value as HotelRoomBookingDraft["rateMode"],
                              rateValue: "",
                              rateReason: "",
                            })
                          }
                        >
                          <SelectTrigger id={`${room.key}-rate-mode`}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="standard">
                              {rateOptionForRoom
                                ? "Keep selected rate"
                                : "Standard rate"}
                            </SelectItem>
                            <SelectItem value="percent">
                              Percentage discount
                            </SelectItem>
                            <SelectItem value="custom">
                              Custom nightly rate
                            </SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor={`${room.key}-rate-value`}>
                          {room.rateMode === "percent"
                            ? "Discount (%)"
                            : "Agreed nightly rate"}
                        </Label>
                        <Input
                          id={`${room.key}-rate-value`}
                          name={`room-${index + 1}-rate-value`}
                          type="number"
                          inputMode="decimal"
                          min={0}
                          max={
                            room.rateMode === "percent" ? 100 : 9999999999.99
                          }
                          step="0.01"
                          autoComplete="off"
                          value={room.rateValue}
                          disabled={disabled || !canAdjustRate}
                          aria-invalid={quote.total === null}
                          aria-describedby={
                            quote.error ? rateErrorId : undefined
                          }
                          onChange={(event) =>
                            update(room.key, { rateValue: event.target.value })
                          }
                        />
                      </div>
                      <div className="space-y-2 sm:col-span-2">
                        <Label htmlFor={`${room.key}-rate-reason`}>
                          Reason for adjustment
                        </Label>
                        <Input
                          id={`${room.key}-rate-reason`}
                          name={`room-${index + 1}-rate-reason`}
                          autoComplete="off"
                          maxLength={500}
                          required
                          value={room.rateReason}
                          disabled={disabled || !canAdjustRate}
                          aria-invalid={!!quote.error && quote.total !== null}
                          aria-describedby={
                            quote.error ? rateErrorId : undefined
                          }
                          onChange={(event) =>
                            update(room.key, { rateReason: event.target.value })
                          }
                        />
                      </div>
                    </div>
                    <p
                      id={rateErrorId}
                      className="text-xs text-destructive"
                      aria-live="polite"
                    >
                      {quote.error}
                    </p>
                    <div
                      className="space-y-1 text-sm tabular-nums"
                      aria-live="polite"
                    >
                      <p className="font-semibold">
                        Agreed stay price:{" "}
                        {quote.total === null
                          ? "Enter a valid rate"
                          : hotelCurrency(quote.total)}
                      </p>
                      {quote.total !== null &&
                      new Set(quote.nightlyRates).size === 1 ? (
                        <p className="text-xs text-muted-foreground">
                          {hotelCurrency(quote.nightlyRates[0])} per night for{" "}
                          {quote.nightlyRates.length}{" "}
                          {quote.nightlyRates.length === 1 ? "night" : "nights"}
                        </p>
                      ) : null}
                      {quote.total !== null &&
                      quote.total !== quote.standardTotal ? (
                        <p className="text-xs text-muted-foreground">
                          {quote.total < quote.standardTotal
                            ? "Savings"
                            : rateOptionForRoom
                              ? "Above selected price"
                              : "Above standard"}
                          :{" "}
                          {hotelCurrency(
                            Math.abs(quote.standardTotal - quote.total),
                          )}
                        </p>
                      ) : null}
                      <p className="text-xs text-muted-foreground">
                        Applies only to the nights booked for this room. The
                        selected booking terms still apply.
                      </p>
                    </div>
                  </>
                ) : null}
              </div>
            ) : null}

            {showOccupants ? (
              <div className="mt-4 space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">
                      {index === 0 ? "Additional occupants" : "Room occupants"}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {index === 0
                        ? "The primary guest is assigned to this room automatically."
                        : "Optional names help staff identify who is staying in this room."}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={disabled}
                    onClick={() =>
                      update(room.key, {
                        occupantNames: [...room.occupantNames, ""],
                      })
                    }
                  >
                    <UserPlus aria-hidden="true" className="mr-2 h-4 w-4" />
                    Add occupant
                  </Button>
                </div>
                {room.occupantNames.map((name, occupantIndex) => (
                  <div
                    key={`${room.key}-guest-${occupantIndex}`}
                    className="flex gap-2"
                  >
                    <Input
                      aria-label={`Room ${index + 1} occupant ${occupantIndex + 1} name`}
                      value={name}
                      disabled={disabled}
                      placeholder="Guest name"
                      onChange={(event) =>
                        update(room.key, {
                          occupantNames: room.occupantNames.map(
                            (current, currentIndex) =>
                              currentIndex === occupantIndex
                                ? event.target.value
                                : current,
                          ),
                        })
                      }
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={disabled}
                      aria-label="Remove occupant"
                      onClick={() =>
                        update(room.key, {
                          occupantNames: room.occupantNames.filter(
                            (_current, currentIndex) =>
                              currentIndex !== occupantIndex,
                          ),
                        })
                      }
                    >
                      <X aria-hidden="true" className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
              </div>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}
