import { describe, expect, it } from "vitest";
import {
  housekeepingBoardCounts,
  housekeepingHistory,
} from "./housekeeping-board";
import type { HotelHousekeepingTask, HotelRoom } from "./types";

function task(
  id: number,
  roomId: number,
  roomNumber: string,
  status: string,
): HotelHousekeepingTask {
  return {
    id,
    room_id: roomId,
    restaurant_id: 1,
    business_date: "2026-08-13",
    task_type: "departure_clean",
    status,
    priority: 10,
    assigned_to: null,
    notes: null,
    room: { id: roomId, number: roomNumber } as HotelHousekeepingTask["room"],
  };
}

describe("housekeeping board", () => {
  it("counts actual room state even when no cleaning task exists for today", () => {
    const rooms = ["dirty", "dirty", "cleaning", "clean", "inspected"].map((status, id) => ({
      id, housekeeping_status: status, is_active: true,
    })) as HotelRoom[];
    rooms.push({ ...rooms[0], id: 99, is_active: false });
    expect(housekeepingBoardCounts(rooms)).toEqual({
      pending: 2,
      cleaning: 1,
      awaitingInspection: 1,
      ready: 1,
    });
  });

  it("keeps inspected and canceled cycles in history", () => {
    const tasks = [
      task(2, 8, "8", "inspected"),
      task(6, 8, "8", "pending"),
      task(7, 2, "2", "canceled"),
    ];

    expect(housekeepingHistory(tasks).map((item) => item.id)).toEqual([7, 2]);
  });
});
