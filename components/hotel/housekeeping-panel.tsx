"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { getApiErrorMessage } from "@/lib/api-error-message";
import { hotelDate, hotelPmsApi } from "@/lib/hotel/api";
import {
  housekeepingBoardCounts,
  housekeepingHistory,
  housekeepingStatusLabels,
  nextHousekeepingAction,
} from "@/lib/hotel/housekeeping-board";
import type { HotelHousekeepingTask, HotelRoom } from "@/lib/hotel/types";
import { HotelEmptyState, HotelStatusBadge, humanizeHotelStatus } from "./hotel-ui";

interface Props {
  restaurantId: number;
  canManage: boolean;
  refreshKey: number;
  onChanged: () => void;
}

export function HousekeepingPanel({ restaurantId, canManage, refreshKey, onChanged }: Props) {
  const [businessDate, setBusinessDate] = useState(() => hotelDate(new Date()));
  const [rooms, setRooms] = useState<HotelRoom[]>([]);
  const [tasks, setTasks] = useState<HotelHousekeepingTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const [workingId, setWorkingId] = useState<number | null>(null);
  const [view, setView] = useState<"current" | "history">("current");
  const loadedScope = useRef<string | null>(null);
  const requestId = useRef(0);
  const scope = `${restaurantId}:${view}:${view === "history" ? businessDate : "current"}`;
  const initialLoading = loading && loadedScope.current !== scope;

  useEffect(() => {
    let active = true;
    const request = ++requestId.current;
    setLoading(true);
    setLoadError(null);
    setActionError(null);
    Promise.all([
      hotelPmsApi.listRooms(restaurantId),
      view === "history" ? hotelPmsApi.listHousekeeping(restaurantId, businessDate) : Promise.resolve([]),
    ]).then(([nextRooms, nextTasks]) => {
      if (!active || request !== requestId.current) return;
      loadedScope.current = scope;
      setRooms(nextRooms);
      setTasks(nextTasks);
    }).catch((error) => {
      if (active && request === requestId.current) setLoadError(getApiErrorMessage(error, "We couldn't load housekeeping. Try again."));
    }).finally(() => {
      if (active && request === requestId.current) setLoading(false);
    });
    return () => { active = false; };
  }, [restaurantId, businessDate, view, refreshKey, retryKey, scope]);

  const currentRooms = useMemo(() => {
    const order = { dirty: 0, cleaning: 1, clean: 2, inspected: 3 };
    return rooms.filter((room) => room.is_active).sort((left, right) =>
      order[left.housekeeping_status] - order[right.housekeeping_status]
      || left.number.localeCompare(right.number, undefined, { numeric: true }));
  }, [rooms]);
  const historyTasks = useMemo(() => housekeepingHistory(tasks), [tasks]);
  const counts = useMemo(() => housekeepingBoardCounts(rooms), [rooms]);

  const advance = async (room: HotelRoom, status: HotelRoom["housekeeping_status"]) => {
    // Ignore a read started before this mutation, so it cannot restore an old version.
    requestId.current += 1;
    setLoading(false);
    setWorkingId(room.id);
    setActionError(null);
    try {
      const updated = await hotelPmsApi.updateRoomStatus(room.id, room.version, { housekeeping_status: status });
      setRooms((current) => current.map((candidate) => candidate.id === room.id ? updated : candidate));
      toast.success(`Room ${room.number}: ${housekeepingStatusLabels[status]}`);
      onChanged();
    } catch (error) {
      setActionError(getApiErrorMessage(error, "We couldn't update this room. Refresh housekeeping and try again."));
    } finally {
      setWorkingId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <p className="text-sm text-muted-foreground">See which rooms need cleaning and move them through each step.</p>
        {view === "history" ? <Input aria-label="Housekeeping history date" className="h-11 w-full rounded-xl sm:w-44" type="date" value={businessDate} onChange={(event) => setBusinessDate(event.target.value)} /> : null}
      </div>

      {loadedScope.current === scope ? (
        <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4" aria-label="Current housekeeping counts">
          {Object.entries(counts).map(([label, value]) => (
            <Card key={label} className="shadow-none">
              <CardContent className="p-3.5 sm:p-4">
                <p className="text-xs font-medium text-muted-foreground">{label.replace(/([A-Z])/g, " $1")}</p>
                <p className="mt-1 text-2xl font-bold tabular-nums">{value}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : null}

      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h3 className="font-semibold">{view === "current" ? "Current room status" : "Cleaning history"}</h3>
          <p className="text-sm text-muted-foreground">
            {view === "current" ? "Live room status, including unfinished cleaning from earlier days." : "Completed and canceled cleaning work for the selected date."}
          </p>
        </div>
        <div className="flex self-start rounded-xl border bg-muted/40 p-1 sm:self-auto" role="group" aria-label="Housekeeping view">
          <Button size="sm" className="rounded-lg" aria-pressed={view === "current"} variant={view === "current" ? "secondary" : "ghost"} onClick={() => setView("current")}>Current</Button>
          <Button size="sm" className="rounded-lg" aria-pressed={view === "history"} variant={view === "history" ? "secondary" : "ghost"} onClick={() => setView("history")}>History</Button>
        </div>
      </div>

      {actionError ? <div role="alert" className="space-y-2 text-sm text-destructive"><p>{actionError}</p><Button variant="outline" onClick={() => setRetryKey((key) => key + 1)}>Refresh housekeeping</Button></div> : null}
      {loadError ? <div role="alert" className="space-y-3 rounded-xl border p-5 text-sm"><p>{loadError}</p><Button variant="outline" onClick={() => setRetryKey((key) => key + 1)}>Try again</Button></div> : null}
      {loading && !initialLoading ? <p role="status" className="sr-only">Updating housekeeping…</p> : null}
      {initialLoading ? (
        <div className="flex min-h-64 items-center justify-center" role="status" aria-label="Loading housekeeping"><Loader2 aria-hidden="true" className="h-7 w-7 animate-spin motion-reduce:animate-none" /></div>
      ) : loadedScope.current !== scope ? null : view === "current" ? (
        currentRooms.length ? <div className="grid gap-2.5 md:grid-cols-2 xl:grid-cols-3">
          {currentRooms.map((room) => {
            const action = nextHousekeepingAction[room.housekeeping_status];
            return <Card key={room.id} className="shadow-none">
              <CardHeader className="p-4 pb-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0"><CardTitle>Room {room.number}</CardTitle><p className="mt-1 break-words text-xs text-muted-foreground">{room.room_type.name} / {room.floor?.name ?? "No floor"}</p></div>
                  <HotelStatusBadge value={room.housekeeping_status} label={housekeepingStatusLabels[room.housekeeping_status]} />
                </div>
              </CardHeader>
              <CardContent className="space-y-3 p-4 pt-2">
                <HotelStatusBadge value={room.service_status} />
                {canManage && action ? <Button className="w-full" variant={action.status === "inspected" ? "default" : "outline"} disabled={workingId !== null || Boolean(loadError)} onClick={() => void advance(room, action.status)}>
                  {workingId === room.id ? <Loader2 aria-hidden="true" className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none" /> : null}{action.label}
                </Button> : null}
              </CardContent>
            </Card>;
          })}
        </div> : <HotelEmptyState title="No rooms configured" description="Add rooms to the property to track housekeeping." />
      ) : historyTasks.length ? (
        <div className="grid gap-2.5 md:grid-cols-2 xl:grid-cols-3">
          {historyTasks.map((task) => <Card key={task.id} className="shadow-none">
            <CardHeader className="p-4 pb-2"><div className="flex items-start justify-between gap-2"><div className="min-w-0"><CardTitle>Room {task.room.number}</CardTitle><p className="mt-1 break-words text-xs text-muted-foreground">{humanizeHotelStatus(task.task_type)}{task.priority > 0 ? ` · Priority ${task.priority}` : ""}</p></div><HotelStatusBadge value={task.status} /></div></CardHeader>
            {task.notes ? <CardContent className="p-4 pt-2"><p className="break-words text-sm text-muted-foreground">{task.notes}</p></CardContent> : null}
          </Card>)}
        </div>
      ) : <HotelEmptyState title="No cleaning history" description="No completed or canceled cleaning work was found for this date." />}
    </div>
  );
}
