import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HotelHousekeepingTask, HotelRoom } from "@/lib/hotel/types";
import { HousekeepingPanel } from "./housekeeping-panel";

const api = vi.hoisted(() => ({ listRooms: vi.fn(), listHousekeeping: vi.fn(), updateRoomStatus: vi.fn() }));
vi.mock("@/lib/hotel/api", () => ({ hotelDate: () => "2026-12-05", hotelPmsApi: api }));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));

const room = (id: number, status: HotelRoom["housekeeping_status"]): HotelRoom => ({
  id, number: String(id), restaurant_id: 9, version: 1, is_active: true,
  housekeeping_status: status, service_status: "in_service", occupancy_status: "vacant",
  room_type: { name: "Deluxe" }, floor: { name: "Second floor" },
} as HotelRoom);

describe("live housekeeping", () => {
  beforeEach(() => {
    api.listRooms.mockResolvedValue([room(301, "cleaning"), room(302, "dirty")]);
    api.listHousekeeping.mockResolvedValue([]);
  });
  afterEach(() => { cleanup(); vi.resetAllMocks(); });

  it("shows dirty and cleaning rooms with no tasks for today instead of declaring every room ready", async () => {
    render(<HousekeepingPanel restaurantId={9} canManage refreshKey={0} onChanged={vi.fn()} />);
    expect(await screen.findByText("Room 302")).toBeTruthy();
    expect(screen.getByText("Room 301")).toBeTruthy();
    expect(screen.getByText("Needs cleaning")).toBeTruthy();
    expect(screen.getByText("Being cleaned")).toBeTruthy();
    expect(screen.queryByText(/Every room is ready/)).toBeNull();
    expect(screen.queryByLabelText("Housekeeping history date")).toBeNull();
    expect(api.listHousekeeping).not.toHaveBeenCalled();
    const counts = screen.getByLabelText("Current housekeeping counts");
    expect(within(counts).getByText("pending").parentElement).toHaveTextContent("1");
    expect(within(counts).getByText("cleaning").parentElement).toHaveTextContent("1");
  });

  it("advances a room without needing an existing task and uses the updated version for the next action", async () => {
    api.listRooms.mockResolvedValue([room(302, "dirty")]);
    api.updateRoomStatus.mockImplementation(async (id, version, values) => ({ ...room(id, values.housekeeping_status), version: version + 1 }));
    const changed = vi.fn();
    render(<HousekeepingPanel restaurantId={9} canManage refreshKey={0} onChanged={changed} />);
    fireEvent.click(await screen.findByRole("button", { name: "Start cleaning" }));
    fireEvent.click(await screen.findByRole("button", { name: "Finish cleaning" }));
    fireEvent.click(await screen.findByRole("button", { name: "Mark room ready" }));
    await waitFor(() => expect(changed).toHaveBeenCalledTimes(3));
    expect(api.updateRoomStatus.mock.calls).toEqual([
      [302, 1, { housekeeping_status: "cleaning" }],
      [302, 2, { housekeeping_status: "clean" }],
      [302, 3, { housekeeping_status: "inspected" }],
    ]);
    expect(screen.getByText("Inspected")).toBeTruthy();
  });

  it("keeps date filtering in History and restores live room status when returning to Current", async () => {
    api.listHousekeeping.mockResolvedValue([{ id: 1, room_id: 302, business_date: "2026-12-04", status: "inspected", task_type: "cleaning", priority: 0, room: room(302, "dirty") }] as HotelHousekeepingTask[]);
    render(<HousekeepingPanel restaurantId={9} canManage refreshKey={0} onChanged={vi.fn()} />);
    await screen.findByText("Room 302");
    fireEvent.click(screen.getByRole("button", { name: "History" }));
    await waitFor(() => expect(api.listHousekeeping).toHaveBeenCalledWith(9, "2026-12-05"));
    fireEvent.change(screen.getByLabelText("Housekeeping history date"), { target: { value: "2026-12-04" } });
    await waitFor(() => expect(api.listHousekeeping).toHaveBeenLastCalledWith(9, "2026-12-04"));
    await screen.findByText("Room 302");
    expect(screen.queryByRole("button", { name: "Start cleaning" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Current" }));
    expect(await screen.findByRole("button", { name: "Start cleaning" })).toBeTruthy();
  });

  it("shows a recoverable load error without claiming the rooms are ready", async () => {
    api.listRooms.mockRejectedValueOnce(new Error("Connection lost"));
    render(<HousekeepingPanel restaurantId={9} canManage refreshKey={0} onChanged={vi.fn()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't load housekeeping");
    expect(screen.queryByText(/Every room is ready/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Room 302")).toBeTruthy();
  });

  it("keeps a failed update visible and supports a fresh version after refreshing", async () => {
    api.listRooms.mockResolvedValue([room(302, "dirty")]);
    api.updateRoomStatus.mockRejectedValueOnce({ response: { data: { detail: "Room changed elsewhere" } } });
    render(<HousekeepingPanel restaurantId={9} canManage refreshKey={0} onChanged={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Start cleaning" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Room changed elsewhere");
    expect(screen.getByText("Needs cleaning")).toBeTruthy();
    api.listRooms.mockResolvedValue([{ ...room(302, "dirty"), version: 5 }]);
    api.updateRoomStatus.mockResolvedValue({ ...room(302, "cleaning"), version: 6 });
    fireEvent.click(screen.getByRole("button", { name: "Refresh housekeeping" }));
    fireEvent.click(await screen.findByRole("button", { name: "Start cleaning" }));
    await waitFor(() => expect(api.updateRoomStatus).toHaveBeenLastCalledWith(302, 5, { housekeeping_status: "cleaning" }));
  });

  it("does not offer status changes to viewing-only staff", async () => {
    render(<HousekeepingPanel restaurantId={9} canManage={false} refreshKey={0} onChanged={vi.fn()} />);
    await screen.findByText("Room 302");
    expect(screen.queryByRole("button", { name: "Start cleaning" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Finish cleaning" })).toBeNull();
  });

  it("keeps the board and controls mounted during an external refresh and preserves them on failure", async () => {
    const props = { restaurantId: 9, canManage: true, refreshKey: 0, onChanged: vi.fn() };
    const view = render(<HousekeepingPanel {...props} />);
    const button = await screen.findByRole("button", { name: "Start cleaning" });
    let reject!: (reason: Error) => void;
    api.listRooms.mockReturnValueOnce(new Promise((_, fail) => { reject = fail; }));
    view.rerender(<HousekeepingPanel {...props} refreshKey={1} />);
    expect(screen.getByRole("button", { name: "Start cleaning" })).toBe(button);
    expect(screen.getByLabelText("Current housekeeping counts")).toBeVisible();
    expect(screen.queryByLabelText("Loading housekeeping")).not.toBeInTheDocument();
    await act(async () => reject(new Error("Offline")));
    expect(screen.getByRole("alert")).toHaveTextContent("couldn't load housekeeping");
    expect(screen.getByRole("button", { name: "Start cleaning" })).toBe(button);
    expect(button).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(button).toBeEnabled());
  });

  it("does not let an old refresh overwrite a newly saved room version", async () => {
    const props = { restaurantId: 9, canManage: true, refreshKey: 0, onChanged: vi.fn() };
    api.listRooms.mockResolvedValue([room(302, "dirty")]);
    const view = render(<HousekeepingPanel {...props} />);
    await screen.findByRole("button", { name: "Start cleaning" });
    let finish!: (value: HotelRoom[]) => void;
    api.listRooms.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    view.rerender(<HousekeepingPanel {...props} refreshKey={1} />);
    api.updateRoomStatus.mockImplementation(async (id, version, values) => ({ ...room(id, values.housekeeping_status), version: version + 1 }));
    fireEvent.click(screen.getByRole("button", { name: "Start cleaning" }));
    await screen.findByRole("button", { name: "Finish cleaning" });
    await act(async () => finish([room(302, "dirty")]));
    fireEvent.click(screen.getByRole("button", { name: "Finish cleaning" }));
    await waitFor(() => expect(api.updateRoomStatus).toHaveBeenLastCalledWith(302, 2, { housekeeping_status: "clean" }));
  });
});
