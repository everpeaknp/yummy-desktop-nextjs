"use client";

import { useState, useEffect } from "react";
import { 
  Dialog, 
  DialogContent, 
  DialogHeader, 
  DialogTitle, 
  DialogFooter,
  DialogDescription
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { 
  Loader2, 
  Search, 
  User, 
  Phone, 
  Calendar as CalendarIcon, 
  Clock, 
  Users, 
  Table as TableIcon,
  Check,
  AlertTriangle
} from "lucide-react";
import { toast } from "sonner";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { format } from "date-fns";
import { cn } from "@/lib/utils";
import apiClient from "@/lib/api-client";
import { CustomerApis, TableApis, ReservationApis } from "@/lib/api/endpoints";
import { useAuth } from "@/hooks/use-auth";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { useDebounce } from "@/hooks/use-debounce";
import { AppPhoneInput } from "@/components/ui/phone-input";
import {
  getApiErrorDetail,
  type ApiErrorConflict,
} from "@/lib/api-error-message";

interface ReservationFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  reservation?: any;
  onSuccess?: () => void;
  initialTableId?: number;
}

export function ReservationForm({ 
  open, 
  onOpenChange, 
  reservation, 
  onSuccess,
  initialTableId 
}: ReservationFormProps) {
  const user = useAuth((s) => s.user);
  const [loading, setLoading] = useState(false);
  const [searchingCustomer, setSearchingCustomer] = useState(false);
  const [customers, setCustomers] = useState<any[]>([]);
  const [tables, setTables] = useState<any[]>([]);
  const [loadingTables, setLoadingTables] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const debouncedSearchTerm = useDebounce(searchTerm, 300);
  
  // Form State
  const [formData, setFormData] = useState({
    customerName: "",
    customerPhone: "",
    customerId: null as number | null,
    guests: "2",
    duration: "60",
    date: new Date(),
    time: "18:00",
    tableIds: [] as number[],
    notes: ""
  });

  // Soft reservation conflicts are resolved in a blocking modal instead of a
  // transient toast / native confirm. We keep the exact payload that produced
  // the conflict so staff can force the booking from the modal.
  const [conflict, setConflict] = useState<{
    rows: ApiErrorConflict[];
    payload: Record<string, unknown>;
  } | null>(null);
  const [conflictReason, setConflictReason] = useState("");
  const [conflictError, setConflictError] = useState<string | null>(null);

  useEffect(() => {
    if (reservation) {
      // Format phone number to E.164 if it exists but doesn't start with +
      let formattedPhone = reservation.customer_phone || "";
      if (formattedPhone && !formattedPhone.startsWith('+')) {
        // Assume Nepal if no country code
        formattedPhone = `+977${formattedPhone}`;
      }
      
      setFormData({
        customerName: reservation.customer_name || "",
        customerPhone: formattedPhone,
        customerId: reservation.customer_id || null,
        guests: (reservation.party_size || reservation.number_of_guests || "2").toString(),
        duration: (reservation.duration_minutes || "60").toString(),
        date: new Date(reservation.scheduled_at || reservation.reservation_date || new Date()),
        time: reservation.scheduled_at 
          ? format(new Date(reservation.scheduled_at), "HH:mm") 
          : (reservation.reservation_time || "18:00"),
        tableIds: reservation.table_id ? [reservation.table_id] : (reservation.table_ids || []),
        notes: reservation.notes || ""
      });
    } else {
      // Reset all fields for new reservation
      setFormData({
        customerName: "",
        customerPhone: "",
        customerId: null,
        guests: "2",
        duration: "60",
        date: new Date(),
        time: "18:00",
        tableIds: initialTableId ? [initialTableId] : [],
        notes: ""
      });
    }
  }, [reservation, open, initialTableId, tables]);

  useEffect(() => {
    if (open) {
      if (user?.restaurant_id) {
        fetchTables();
      } else {
        setLoadingTables(false);
      }
    }
  }, [open, user?.restaurant_id]);

  useEffect(() => {
    if (!open) {
      setConflict(null);
      setConflictReason("");
      setConflictError(null);
    }
  }, [open]);

  const fetchTables = async () => {
    if (!user?.restaurant_id) return;
    setLoadingTables(true);
    try {
      const response = await apiClient.get(TableApis.getTables(user.restaurant_id));
      if (response.data.status === "success") {
        setTables(response.data.data || []);
      }
    } catch (err) {
      console.error("Failed to fetch tables:", err);
    } finally {
      setLoadingTables(false);
    }
  };

  useEffect(() => {
    if (debouncedSearchTerm) {
      handleCustomerSearch(debouncedSearchTerm);
    } else {
      setCustomers([]);
    }
  }, [debouncedSearchTerm]);

  const handleCustomerSearch = async (query: string) => {
    if (query.length < 3 || !user?.restaurant_id) {
      setCustomers([]);
      return;
    }
    setSearchingCustomer(true);
    try {
      const response = await apiClient.get(CustomerApis.listCustomers(user.restaurant_id));
      if (response?.data?.status === "success") {
        const customersList = response.data.data?.customers || response.data.data || [];
        const filtered = Array.isArray(customersList) ? customersList.filter((c: any) => 
          (c.name && c.name.toLowerCase().includes(query.toLowerCase())) || 
          (c.phone && c.phone.includes(query))
        ) : [];
        setCustomers(filtered);
      }
    } catch (err) {
      console.error("Failed to search customers:", err);
    } finally {
      setSearchingCustomer(false);
    }
  };

  const selectCustomer = (customer: any) => {
    setFormData(prev => ({
      ...prev,
      customerName: customer.name,
      customerPhone: customer.phone || "",
      customerId: customer.id
    }));
    setCustomers([]);
  };

  const sendReservation = (payload: Record<string, unknown>) =>
    reservation
      ? apiClient.patch(ReservationApis.updateReservation(reservation.id), payload)
      : apiClient.post(ReservationApis.createReservation, payload);

  const formatWindow = (startIso?: string | null, endIso?: string | null) => {
    if (!startIso) return "—";
    const start = new Date(startIso);
    if (Number.isNaN(start.getTime())) return "—";
    const end = endIso ? new Date(endIso) : null;
    const hasEnd = end !== null && !Number.isNaN(end.getTime());
    return hasEnd
      ? `${format(start, "PP")} · ${format(start, "p")} – ${format(end as Date, "p")}`
      : `${format(start, "PP")} · ${format(start, "p")}`;
  };

  const tableLabel = (id?: number | null) => {
    if (!id) return "—";
    const match = tables.find((t) => t.id === id);
    return match?.table_name || `Table #${id}`;
  };

  const requestedWindow = () => {
    const [hours, minutes] = formData.time.split(":").map(Number);
    const start = new Date(formData.date);
    start.setHours(hours, minutes, 0, 0);
    const duration = parseInt(formData.duration || "60", 10);
    const end = new Date(start.getTime() + duration * 60_000);
    return formatWindow(start.toISOString(), end.toISOString());
  };

  const handleKeepBoth = async () => {
    if (!conflict) return;
    setLoading(true);
    setConflictError(null);
    try {
      const response = await sendReservation({
        ...conflict.payload,
        acknowledge_conflicts: true,
        conflict_ack_reason: conflictReason.trim() || "staff_acknowledged",
      });
      if (response.data.status === "success") {
        toast.success(reservation ? "Reservation updated" : "Reservation created");
        setConflict(null);
        setConflictReason("");
        onSuccess?.();
        onOpenChange(false);
      }
    } catch (err: any) {
      setConflictError(
        getApiErrorDetail(err).message || "Failed to save reservation",
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.customerName) {
      toast.error("Please enter customer name");
      return;
    }
    if (formData.tableIds.length === 0) {
      toast.error("Please select at least one table");
      return;
    }

    setLoading(true);
    try {
      // Construct scheduledAt
      const [hours, minutes] = formData.time.split(":").map(Number);
      const scheduledAt = new Date(formData.date);
      scheduledAt.setHours(hours, minutes);
      
      const commonData = {
        customer_name: formData.customerName,
        customer_phone: formData.customerPhone || null,
        scheduled_at: scheduledAt.toISOString(),
        number_of_guests: parseInt(formData.guests),
        duration_minutes: parseInt(formData.duration),
        table_ids: formData.tableIds,
        notes: formData.notes,
        special_requests: formData.notes 
      };

      const basePayload = reservation
        ? { ...commonData, customer_id: formData.customerId }
        : {
            ...commonData,
            restaurant_id: user?.restaurant_id,
            customer_id: formData.customerId,
            channel: 'reservation',
            items: [], // Required for OrderCreate
          };

      let response;
      try {
        response = await sendReservation(basePayload);
      } catch (err: any) {
        const info = getApiErrorDetail(err);
        const isConflict =
          info.status === 409 &&
          (info.code === "RESERVATION_CONFLICT" || info.conflicts.length > 0);

        if (isConflict) {
          // Planned overlap is a soft warning: keep the exact payload and open
          // a blocking modal so staff can review the conflicting bookings and
          // explicitly force the reservation.
          setConflictError(null);
          setConflictReason("");
          setConflict({
            rows: info.conflicts,
            payload: basePayload,
          });
          return;
        }

        if (info.status === 409 && info.code === "TABLE_HARD_BLOCKED") {
          toast.error(
            info.message || "This table is not available right now",
          );
          return;
        }

        throw err;
      }

      if (response.data.status === "success") {
        toast.success(reservation ? "Reservation updated" : "Reservation created");
        onSuccess?.();
        onOpenChange(false);
      }
    } catch (err: any) {
      toast.error(
        getApiErrorDetail(err).message || "Failed to save reservation",
      );
    } finally {
      setLoading(false);
    }
  };

  const toggleTable = (id: number) => {
    setFormData(prev => ({
      ...prev,
      tableIds: prev.tableIds.includes(id) 
        ? prev.tableIds.filter(tid => tid !== id)
        : [...prev.tableIds, id]
    }));
  };

  return (
    <>
    {/* Keep the form and conflict review mutually exclusive. Opening two
        modal dialogs at once leaves Radix's focus trap on the form in some
        browsers, making the conflict review appear unresponsive or stay
        behind the form. */}
    <Dialog open={open && !conflict} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-w-[95vw] max-h-[90vh] overflow-y-auto overflow-x-hidden p-0 gap-0 [&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:bg-gray-300 [&::-webkit-scrollbar-thumb]:rounded-full hover:[&::-webkit-scrollbar-thumb]:bg-gray-400">
        <DialogHeader className="p-6 border-b bg-slate-50 dark:bg-slate-900/50">
          <div className="flex items-center gap-3">
            <DialogTitle className="mb-0">{reservation ? "Edit Reservation" : "New Reservation"}</DialogTitle>
            <DialogDescription className="mb-0">
              Fill in the details to {reservation ? "update" : "create"} a booking.
            </DialogDescription>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="p-6 space-y-6">
          {/* Customer Section */}
          <div className="space-y-4">
            <h3 className="text-xs font-black uppercase tracking-widest text-muted-foreground">Customer Information</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2 relative">
                <Label htmlFor="customerName">Name *</Label>
                <div className="relative">
                  <User className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input 
                    id="customerName"
                    placeholder="Search or enter name"
                    className="pl-9"
                    value={formData.customerName}
                    onChange={(e) => {
                      setFormData({...formData, customerName: e.target.value});
                      setSearchTerm(e.target.value);
                    }}
                  />
                </div>
                {customers.length > 0 && (
                  <div className="absolute z-10 w-full mt-1 bg-popover border rounded-md shadow-lg max-h-48 overflow-y-auto">
                    {customers.map(c => (
                      <button
                        key={c.id}
                        type="button"
                        className="w-full text-left px-4 py-2 hover:bg-muted text-sm flex flex-col"
                        onClick={() => selectCustomer(c)}
                      >
                        <span className="font-bold">{c.name}</span>
                        <span className="text-xs text-muted-foreground">{c.phone || "No phone"}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="customerPhone">Phone Number</Label>
                <AppPhoneInput
                  id="customerPhone"
                  value={formData.customerPhone}
                  onChange={(value) => setFormData({...formData, customerPhone: value})}
                  defaultCountry="NP"
                  placeholder="Enter phone number"
                />
              </div>
            </div>
          </div>

          <Separator />

          {/* Schedule Section */}
          <div className="space-y-4">
            <h3 className="text-xs font-black uppercase tracking-widest text-muted-foreground">Schedule & Party</h3>
            <div className="grid grid-cols-4 gap-3">
              <div className="space-y-2">
                <Label>Date *</Label>
                <div className="relative">
                  <CalendarIcon className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground z-10 pointer-events-none" />
                  <Input 
                    type="date"
                    className="pl-9 [&::-webkit-calendar-picker-indicator]:opacity-0 [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:w-full [&::-webkit-calendar-picker-indicator]:h-full [&::-webkit-calendar-picker-indicator]:cursor-pointer"
                    value={formData.date ? format(formData.date, "yyyy-MM-dd") : ""}
                    onChange={(e) => {
                      const date = e.target.value ? new Date(e.target.value) : new Date();
                      setFormData({...formData, date});
                    }}
                    min={format(new Date(), "yyyy-MM-dd")}
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label>Time *</Label>
                <div className="relative">
                  <Clock className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input 
                    type="time"
                    className="pl-9"
                    value={formData.time}
                    onChange={(e) => setFormData({...formData, time: e.target.value})}
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label>Number of Guests *</Label>
                <div className="relative">
                  <Users className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input 
                    type="number"
                    min="1"
                    className="pl-9"
                    value={formData.guests}
                    onChange={(e) => setFormData({...formData, guests: e.target.value})}
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label>Duration *</Label>
                <Select
                  value={formData.duration}
                  onValueChange={(v) => setFormData({...formData, duration: v})}
                >
                  <SelectTrigger className="rounded-xl">
                    <SelectValue placeholder="Duration" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="30">30 min</SelectItem>
                    <SelectItem value="60">1 hr</SelectItem>
                    <SelectItem value="90">1.5 hrs</SelectItem>
                    <SelectItem value="120">2 hrs</SelectItem>
                    <SelectItem value="180">3 hrs</SelectItem>
                    <SelectItem value="240">4 hrs</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>

          <Separator />

          {/* Table Selection Section */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-black uppercase tracking-widest text-muted-foreground">
                Table Selection *
              </h3>
              <Badge variant="secondary" className="text-[10px] font-bold">
                {formData.tableIds.length} Selected
              </Badge>
            </div>
            
            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2">
              {loadingTables ? (
                <div className="col-span-full py-4 flex justify-center">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                </div>
              ) : tables.filter(t => (t.space_kind || 'table') === 'table').length === 0 ? (
                <div className="col-span-full py-4 text-center text-xs text-muted-foreground">
                  No tables found
                </div>
              ) : (
                tables
                  .filter(t => (t.space_kind || 'table') === 'table')
                  .map(table => (
                  <button
                    key={table.id}
                    type="button"
                    onClick={() => toggleTable(table.id)}
                    className={cn(
                      "flex flex-col items-center justify-center p-2 rounded-xl border transition-all text-center gap-1",
                      formData.tableIds.includes(table.id)
                        ? "bg-primary text-primary-foreground border-primary shadow-md shadow-primary/20"
                        : "bg-background hover:bg-muted border-border"
                    )}
                  >
                    <TableIcon className={cn("h-4 w-4", formData.tableIds.includes(table.id) ? "text-primary-foreground/80" : "text-muted-foreground")} />
                    <span className="text-[11px] font-bold truncate w-full">{table.table_name}</span>
                    <span className="text-[9px] opacity-70">Cap: {table.capacity}</span>
                    {formData.tableIds.includes(table.id) && (
                      <div className="absolute top-1 right-1">
                        <Check className="h-2 w-2" />
                      </div>
                    )}
                  </button>
                ))
              )}
            </div>
          </div>

          <Separator />

          <div className="space-y-2">
            <Label htmlFor="notes">Special Requests / Notes</Label>
            <textarea 
              id="notes"
              placeholder="Allergies, birthday, window seating, etc."
              rows={3}
              value={formData.notes}
              onChange={(e) => setFormData({...formData, notes: e.target.value})}
              className="flex min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
            />
          </div>

          <DialogFooter className="pt-4">
            <Button 
              type="button" 
              variant="ghost" 
              onClick={() => onOpenChange(false)}
              disabled={loading}
              className="rounded-xl font-bold"
            >
              Cancel
            </Button>
            <Button 
              type="submit" 
              disabled={loading || !formData.customerName || formData.tableIds.length === 0}
              className="rounded-xl font-bold bg-orange-600 hover:bg-orange-700 text-white min-w-[120px]"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
              {reservation ? "Update" : "Confirm Booking"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>

    {/* Reservation conflict modal: full disclosure plus an explicit
        "Keep Both & Book" action that resubmits with
        acknowledge_conflicts=true. */}
    <Dialog
      open={open && !!conflict}
      onOpenChange={(next) => {
        if (!next) {
          setConflict(null);
          setConflictReason("");
          setConflictError(null);
        }
      }}
    >
      <DialogContent className="sm:max-w-lg max-w-[95vw]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-amber-500" />
            Reservation Conflict
          </DialogTitle>
          <DialogDescription>
            This table already has a booking that overlaps the time you
            selected. You can keep both bookings, but the restaurant is
            responsible for rebooking or seating the affected guests.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="rounded-lg border bg-slate-50 px-3 py-2 text-sm dark:bg-slate-900/50">
            <span className="font-semibold text-muted-foreground">You are booking:</span>{" "}
            <span className="font-bold">{requestedWindow()}</span>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-black uppercase tracking-widest text-muted-foreground">
              Existing reservations
            </p>
            {conflict?.rows?.length ? (
              <ul className="space-y-2">
                {conflict.rows.map((row) => (
                  <li
                    key={
                      row.order_id ??
                      `${row.table_id ?? "table"}-${row.scheduled_at ?? "time"}`
                    }
                    className="rounded-lg border px-3 py-2 text-sm"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-bold">
                        {row.customer_name || "Unnamed guest"}
                      </span>
                      <Badge variant="secondary" className="text-[10px] font-bold">
                        {tableLabel(row.table_id)}
                      </Badge>
                    </div>
                    <p className="mt-1 text-muted-foreground">
                      {formatWindow(row.scheduled_at, row.end_at)}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">
                An overlapping booking was detected for this table.
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="conflictReason">
              Reason (optional, saved to the audit trail)
            </Label>
            <textarea
              id="conflictReason"
              rows={2}
              value={conflictReason}
              onChange={(e) => setConflictReason(e.target.value)}
              placeholder="e.g. Customer agreed to wait for the later slot"
              className="flex min-h-[60px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
            />
          </div>

          {conflictError && (
            <div className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
              {conflictError}
            </div>
          )}
        </div>

        <DialogFooter className="pt-2">
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setConflict(null);
              setConflictReason("");
              setConflictError(null);
            }}
            disabled={loading}
            className="rounded-xl font-bold"
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleKeepBoth}
            disabled={loading}
            className="rounded-xl font-bold bg-orange-600 hover:bg-orange-700 text-white min-w-[170px]"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
            Keep Both &amp; Book
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </>
  );
}
