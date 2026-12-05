import type { HotelHousekeepingTask, HotelRoom } from "./types";

export const housekeepingStatusLabels: Record<HotelRoom["housekeeping_status"], string> = {
  dirty: "Needs cleaning",
  cleaning: "Being cleaned",
  clean: "Clean",
  inspected: "Inspected",
};

export const nextHousekeepingAction: Partial<Record<HotelRoom["housekeeping_status"], {
  status: HotelRoom["housekeeping_status"];
  label: string;
}>> = {
  dirty: { status: "cleaning", label: "Start cleaning" },
  cleaning: { status: "clean", label: "Finish cleaning" },
  clean: { status: "inspected", label: "Mark room ready" },
};

export interface HousekeepingBoardCounts {
  pending: number;
  cleaning: number;
  awaitingInspection: number;
  ready: number;
}

export function housekeepingHistory(
  tasks: HotelHousekeepingTask[],
): HotelHousekeepingTask[] {
  return tasks
    .filter((task) => ["inspected", "canceled"].includes(task.status))
    .sort((left, right) => right.id - left.id);
}

export function housekeepingBoardCounts(
  rooms: HotelRoom[],
): HousekeepingBoardCounts {
  const current = rooms.filter((room) => room.is_active);
  return {
    pending: current.filter((room) => room.housekeeping_status === "dirty").length,
    cleaning: current.filter((room) => room.housekeeping_status === "cleaning").length,
    awaitingInspection: current.filter((room) => room.housekeeping_status === "clean").length,
    ready: current.filter((room) => room.housekeeping_status === "inspected").length,
  };
}
