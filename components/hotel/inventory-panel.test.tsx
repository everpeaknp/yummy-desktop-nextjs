// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  HotelAvailability,
  HotelBuilding,
  HotelFloor,
  HotelRoom,
  HotelRoomType,
} from "@/lib/hotel/types";
import { InventoryPanel } from "./inventory-panel";
import { toast } from "sonner";

const api = vi.hoisted(() => ({
  listRooms: vi.fn(),
  listRoomTypes: vi.fn(),
  listFloors: vi.fn(),
  listBuildings: vi.fn(),
  getAvailability: vi.fn(),
  updateRoom: vi.fn(),
  updateRoomType: vi.fn(),
  createRoomType: vi.fn(),
  updateFloor: vi.fn(),
  updateBuilding: vi.fn(),
  updateRoomStatus: vi.fn(),
}));

vi.mock("@/lib/hotel/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/hotel/api")>();
  return { ...original, hotelPmsApi: api };
});

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() },
}));

vi.mock("./booking-form-dialog", () => ({
  BookingFormDialog: ({
    open,
    initialRoom,
  }: {
    open: boolean;
    initialRoom?: HotelRoom | null;
  }) =>
    open
      ? createElement(
          "div",
          { "data-testid": "booking-form" },
          `Booking room ${initialRoom?.number}`,
        )
      : null,
}));

const building: HotelBuilding = {
  id: 1,
  restaurant_id: 9,
  name: "Main building",
  code: "MAIN",
  sort_order: 0,
  pos_x: 60,
  pos_y: 60,
  layout_width: 440,
  layout_height: 320,
  is_active: true,
  version: 1,
  floor_count: 1,
  room_count: 1,
  ready_count: 1,
  occupied_count: 0,
  attention_count: 0,
};

const floor: HotelFloor = {
  id: 10,
  restaurant_id: 9,
  building_id: building.id,
  name: "Ground floor",
  sort_order: 0,
  layout_width: 1200,
  layout_height: 700,
  is_active: true,
  building,
};

const roomType: HotelRoomType = {
  id: 30,
  restaurant_id: 9,
  code: "DLX",
  name: "Deluxe",
  description: null,
  base_occupancy: 1,
  max_adults: 2,
  max_children: 1,
  base_rate: 5000,
  amenities: [],
  is_active: true,
};

const room: HotelRoom = {
  id: 40,
  restaurant_id: 9,
  room_type_id: roomType.id,
  floor_id: floor.id,
  number: "101",
  name: null,
  capacity: 2,
  occupancy_status: "vacant",
  housekeeping_status: "clean",
  service_status: "in_service",
  notes: null,
  pos_x: 120,
  pos_y: 120,
  layout_width: 180,
  layout_height: 120,
  door_side: "bottom",
  door_offset: 0.5,
  is_active: true,
  version: 1,
  room_type: roomType,
  floor,
};

const secondRoom: HotelRoom = {
  ...room,
  id: 41,
  number: "102",
  pos_x: 220,
};

const upperFloor: HotelFloor = {
  ...floor,
  id: 11,
  name: "First floor",
  sort_order: 1,
};

const upperRoom: HotelRoom = {
  ...room,
  id: 42,
  number: "201",
  floor_id: upperFloor.id,
  floor: upperFloor,
};

const annexBuilding: HotelBuilding = {
  ...building,
  id: 2,
  name: "Garden wing",
  code: "GARDEN",
  sort_order: 1,
  room_count: 1,
};

const annexFloor: HotelFloor = {
  ...floor,
  id: 12,
  building_id: annexBuilding.id,
  name: "Garden floor",
  building: annexBuilding,
};

const annexRoom: HotelRoom = {
  ...room,
  id: 43,
  number: "301",
  floor_id: annexFloor.id,
  floor: annexFloor,
};

const availability: HotelAvailability = {
  arrival_date: "2026-08-14",
  departure_date: "2026-08-15",
  nights: 1,
  room_types: [
    {
      room_type: roomType,
      total_inventory: 1,
      available_inventory: 1,
      available_rooms: [room],
      nightly_rates: [5000],
      stay_total: 5000,
      rate_options: [],
    },
  ],
};

describe("InventoryPanel building-first room flow", () => {
  beforeEach(() => {
    api.listRooms.mockResolvedValue([room]);
    api.listRoomTypes.mockResolvedValue([roomType]);
    api.listFloors.mockResolvedValue([floor]);
    api.listBuildings.mockResolvedValue([building]);
    api.getAvailability.mockResolvedValue(availability);
    api.updateRoom.mockResolvedValue(room);
    api.updateRoomType.mockResolvedValue(roomType);
    api.createRoomType.mockResolvedValue(roomType);
    api.updateFloor.mockResolvedValue(floor);
    api.updateBuilding.mockResolvedValue(building);
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it("starts in manage mode when requested", async () => {
    render(createElement(InventoryPanel, {
      restaurantId: 9, canManage: true, refreshKey: 0,
      onChanged: vi.fn(), initialMode: "manage",
    }));
    expect(await screen.findByRole("button", { name: "Done managing" })).toBeTruthy();
    expect(api.getAvailability).not.toHaveBeenCalled();
  });

  it("retains the map during availability refresh and prevents booking with a failed refresh", async () => {
    const props = { restaurantId: 9, canManage: false, refreshKey: 0, onChanged: vi.fn() };
    const view = render(createElement(InventoryPanel, props));
    const door = (await screen.findAllByRole("button", { name: "Room 101: Ready" }))[0];
    fireEvent.click(door);
    await screen.findByRole("button", { name: "Book this room" });
    let reject!: (reason: Error) => void;
    api.getAvailability.mockReturnValueOnce(new Promise((_, fail) => { reject = fail; }));
    view.rerender(createElement(InventoryPanel, { ...props, refreshKey: 1 }));
    expect(door).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Book this room" })).toBeDisabled();
    await act(async () => reject(new Error("Offline")));
    expect(screen.getByRole("button", { name: "Book this room" })).toBeDisabled();
    expect(door).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(screen.getByRole("button", { name: "Retry availability" }));
    await waitFor(() => expect(api.getAvailability).toHaveBeenCalledTimes(3));
    fireEvent.click(door);
    await waitFor(() => expect(screen.getByRole("button", { name: "Book this room" })).toBeEnabled());
  });

  it("keeps booking mode for staff without management permission", async () => {
    render(createElement(InventoryPanel, {
      restaurantId: 9, canManage: false, refreshKey: 0,
      onChanged: vi.fn(), initialMode: "manage",
    }));
    await waitFor(() => expect(api.getAvailability).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: "Edit Deluxe" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit building" })).toBeNull();
  });

  it("prefills an existing room type and saves its changed base rate", async () => {
    const onChanged = vi.fn();
    render(createElement(InventoryPanel, {
      restaurantId: 9, canManage: true, refreshKey: 0,
      onChanged, initialMode: "manage",
    }));
    fireEvent.click(await screen.findByRole("button", { name: "Edit Deluxe" }));
    expect(screen.getByLabelText("Short code")).toHaveValue("DLX");
    expect(screen.getByLabelText("Room type name")).toHaveValue("Deluxe");
    expect(screen.getByLabelText("Adults")).toHaveValue(2);
    expect(screen.getByLabelText("Children")).toHaveValue(1);
    fireEvent.change(screen.getByLabelText("Nightly price"), { target: { value: "6500" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(api.updateRoomType).toHaveBeenCalledWith(30, {
      code: "DLX", name: "Deluxe", base_rate: 6500, max_adults: 2, max_children: 1,
    }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledOnce());
    expect(api.listRoomTypes).toHaveBeenCalledTimes(2);
    expect(api.createRoomType).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps failed edits open and allows retrying after the loading state", async () => {
    let rejectSave!: (error: Error) => void;
    api.updateRoomType.mockImplementationOnce(() => new Promise((_resolve, reject) => {
      rejectSave = reject;
    }));
    const onChanged = vi.fn();
    render(createElement(InventoryPanel, {
      restaurantId: 9, canManage: true, refreshKey: 0,
      onChanged, initialMode: "manage",
    }));
    fireEvent.click(await screen.findByRole("button", { name: "Edit Deluxe" }));
    fireEvent.change(screen.getByLabelText("Nightly price"), { target: { value: "6500" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
    rejectSave(new Error("Network unavailable"));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByLabelText("Nightly price")).toHaveValue(6500);
    expect(screen.getByRole("button", { name: "Save changes" })).toBeEnabled();
    expect(onChanged).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledOnce());
  });

  it("opens a fresh creation form after cancelling an edit", async () => {
    render(createElement(InventoryPanel, {
      restaurantId: 9, canManage: true, refreshKey: 0,
      onChanged: vi.fn(), initialMode: "manage",
    }));
    fireEvent.click(await screen.findByRole("button", { name: "Edit Deluxe" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Add room type" }));
    expect(screen.getByLabelText("Short code")).toHaveValue("");
    expect(screen.getByLabelText("Room type name")).toHaveValue("");
    expect(screen.getByLabelText("Adults")).toHaveValue(2);
    expect(screen.getByLabelText("Children")).toHaveValue(0);
    fireEvent.change(screen.getByLabelText("Short code"), { target: { value: "STD" } });
    fireEvent.change(screen.getByLabelText("Room type name"), { target: { value: "Standard" } });
    fireEvent.change(screen.getByLabelText("Nightly price"), { target: { value: "3000" } });
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Add room type" }));
    await waitFor(() => expect(api.createRoomType).toHaveBeenCalledWith({
      restaurant_id: 9, code: "STD", name: "Standard", base_rate: 3000,
      max_adults: 2, max_children: 0,
    }));
    expect(api.updateRoomType).not.toHaveBeenCalled();
  });

  it("opens the selected room booking directly from the buildings screen", async () => {
    render(
      createElement(InventoryPanel, {
        restaurantId: 9,
        canManage: true,
        refreshKey: 0,
        onChanged: vi.fn(),
      }),
    );

    await screen.findByText("Buildings and rooms");
    expect(screen.queryByText("Find a room")).toBeNull();
    const overviewDoor = screen.getAllByLabelText("Room 101: Ready")[1];
    expect(overviewDoor.closest("svg")).toBeNull();
    expect(overviewDoor.className).toContain("sm:h-[150px]");
    expect(overviewDoor.textContent).toContain("NPR 5,000.00");
    expect(
      screen.getByRole("button", { name: "Show Main building" }),
    ).toBeTruthy();
    fireEvent.click(overviewDoor);
    fireEvent.click(await screen.findByRole("button", { name: "Book this room" }));

    expect((await screen.findByTestId("booking-form")).textContent).toContain(
      "Booking room 101",
    );
  });

  it("keeps unavailable rooms visible and opens read-only status without allowing a new booking", async () => {
    const reservedRoom: HotelRoom = {
      ...upperRoom,
      number: "302",
      housekeeping_status: "dirty",
    };
    api.listFloors.mockResolvedValue([floor, upperFloor]);
    api.listRooms.mockResolvedValue([room, reservedRoom]);
    api.listBuildings.mockResolvedValue([{ ...building, room_count: 2 }]);

    render(createElement(InventoryPanel, {
      restaurantId: 9, canManage: false, refreshKey: 0, onChanged: vi.fn(),
    }));

    const unavailableDoors = await screen.findAllByRole("button", {
      name: "Room 302: Needs cleaning, Unavailable for stay",
    });
    // Both responsive maps must retain the booked room and its cleaning state.
    expect(unavailableDoors).toHaveLength(2);
    for (const door of unavailableDoors) {
      expect(door).toBeEnabled();
      expect(door).toHaveTextContent("Needs cleaning");
      expect(door).toHaveTextContent("Unavailable for stay");
    }
    expect(screen.queryByText("No rooms on this floor")).toBeNull();
    expect(screen.queryByTestId("booking-form")).toBeNull();
    expect(screen.getByText("1 available")).toBeTruthy();
    expect(screen.getAllByText("1 available for this stay")).toHaveLength(2);

    unavailableDoors[0].focus();
    fireEvent.click(unavailableDoors[0]);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Needs cleaning")).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Book this room" })).toBeDisabled();
    expect(within(dialog).queryByRole("combobox")).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(unavailableDoors[0]).toHaveFocus());

    const availableDoor = screen.getAllByRole("button", { name: "Room 101: Ready" })[0];
    expect(availableDoor).toBeEnabled();
    fireEvent.click(availableDoor);
    fireEvent.click(await screen.findByRole("button", { name: "Book this room" }));
    expect(await screen.findByTestId("booking-form")).toHaveTextContent("Booking room 101");
  });

  it("keeps a sold-out floor visible and enables its room after changing stay dates", async () => {
    api.getAvailability.mockResolvedValueOnce({
      ...availability,
      room_types: [{ ...availability.room_types[0], available_inventory: 0, available_rooms: [] }],
    });

    render(createElement(InventoryPanel, {
      restaurantId: 9, canManage: false, refreshKey: 0, onChanged: vi.fn(),
    }));
    const doors = await screen.findAllByRole("button", { name: "Room 101: Ready, Unavailable for stay" });
    expect(doors).toHaveLength(2);
    doors.forEach((door) => expect(door).toBeEnabled());
    expect(screen.getByText("0 available")).toBeTruthy();
    expect(screen.queryByText("No rooms on this floor")).toBeNull();

    fireEvent.change(screen.getByLabelText("Check-out"), { target: { value: "2026-12-10" } });
    await waitFor(() => expect(api.getAvailability).toHaveBeenCalledTimes(2));
    await waitFor(() => {
      screen.getAllByRole("button", { name: "Room 101: Ready" }).forEach((door) => expect(door).toBeEnabled());
    });
    expect(screen.queryByText("Unavailable for stay")).toBeNull();
  });

  it("applies price filters to unavailable rooms without treating them as bookable", async () => {
    api.listRooms.mockResolvedValue([room, secondRoom]);
    render(createElement(InventoryPanel, {
      restaurantId: 9, canManage: false, refreshKey: 0, onChanged: vi.fn(),
    }));
    await screen.findAllByRole("button", { name: "Room 102: Ready, Unavailable for stay" });
    fireEvent.click(screen.getByRole("button", { name: "Price" }));
    fireEvent.change(screen.getAllByRole("spinbutton")[0], { target: { value: "6000" } });
    expect(screen.queryAllByRole("button", { name: /^Room 10[12]:/ })).toHaveLength(0);
    expect(screen.getByText("0 available")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Clear$/ }));
    screen.getAllByRole("button", { name: "Room 102: Ready, Unavailable for stay" }).forEach((door) => expect(door).toBeEnabled());
    expect(screen.getByText("1 available")).toBeTruthy();
  });

  it("lets housekeeping staff advance a reserved room directly from its tile without releasing the booking", async () => {
    let currentRoom: HotelRoom = { ...upperRoom, number: "302", housekeeping_status: "dirty" };
    api.listRooms.mockImplementation(async () => [room, currentRoom]);
    api.listFloors.mockResolvedValue([floor, upperFloor]);
    api.updateRoomStatus.mockImplementation(async (_id, _version, values) => {
      currentRoom = { ...currentRoom, ...values, version: currentRoom.version + 1 };
      return currentRoom;
    });
    const onChanged = vi.fn();
    render(createElement(InventoryPanel, {
      restaurantId: 9, canManage: false, canManageHousekeeping: true, refreshKey: 0, onChanged,
    }));
    fireEvent.click((await screen.findAllByRole("button", { name: "Room 302: Needs cleaning, Unavailable for stay" }))[0]);
    const actions = ["Start cleaning", "Finish cleaning", "Mark room ready"];
    for (let index = 0; index < actions.length; index += 1) {
      fireEvent.click(await screen.findByRole("button", { name: actions[index] }));
      await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(index + 1));
      expect(screen.getByRole("button", { name: "Book this room" })).toBeDisabled();
    }
    expect(api.updateRoomStatus.mock.calls).toEqual([
      [upperRoom.id, 1, { housekeeping_status: "cleaning" }],
      [upperRoom.id, 2, { housekeeping_status: "clean" }],
      [upperRoom.id, 3, { housekeeping_status: "inspected" }],
    ]);
    expect(screen.queryByTestId("booking-form")).toBeNull();

    fireEvent.keyDown(screen.getByRole("combobox", { name: "Housekeeping status" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("option", { name: "Needs cleaning" }));
    await waitFor(() => expect(api.updateRoomStatus).toHaveBeenLastCalledWith(upperRoom.id, 4, { housekeeping_status: "dirty" }));
  });

  it("keeps the room dialog open and shows a failed status save without changing the status", async () => {
    const dirtyRoom = { ...room, housekeeping_status: "dirty" as const };
    api.listRooms.mockResolvedValue([dirtyRoom]);
    api.updateRoomStatus.mockRejectedValueOnce({ response: { data: { detail: "Status changed elsewhere. Refresh and try again." } } });
    render(createElement(InventoryPanel, {
      restaurantId: 9, canManage: true, refreshKey: 0, onChanged: vi.fn(),
    }));
    fireEvent.click((await screen.findAllByRole("button", { name: "Room 101: Needs cleaning" }))[0]);
    fireEvent.click(await screen.findByRole("button", { name: "Start cleaning" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Status changed elsewhere");
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Start cleaning" })).toBeEnabled();
  });

  it("opens floor management without opening a booking", async () => {
    render(
      createElement(InventoryPanel, {
        restaurantId: 9,
        canManage: true,
        refreshKey: 0,
        onChanged: vi.fn(),
      }),
    );

    await screen.findByText("Buildings and rooms");
    fireEvent.click(
      await screen.findByRole("button", { name: "Manage property" }),
    );
    expect(document.querySelector('[data-floor-room-plan="10"]')).toBeTruthy();
    expect(
      screen
        .getAllByLabelText("Room 101: Ready")[0]
        .hasAttribute("data-hotel-room-door"),
    ).toBe(true);
    const focusedDoor = screen.getAllByLabelText("Room 101: Ready")[0];
    expect(focusedDoor.closest("svg")).toBeNull();
    fireEvent.click(
      (await screen.findAllByRole("button", { name: "Edit Ground floor" }))[0],
    );

    expect(await screen.findByRole("button", { name: "Save floor details" })).toBeTruthy();
    expect(screen.queryByTestId("booking-form")).toBeNull();
    const editorDoor = screen.getAllByLabelText("Room 101: Ready")[0];
    expect(editorDoor.hasAttribute("data-hotel-room-door")).toBe(true);
    expect(document.querySelector('[data-floor-room-plan="10"]')).toBeTruthy();
    expect(editorDoor.closest("svg")).toBeNull();
    expect(screen.queryByRole("button", { name: /resize room/i })).toBeNull();
    expect(
      screen.queryByRole("button", { name: /resize ground floor/i }),
    ).toBeNull();
  });

  it("shows every floor and filters full-width buildings without opening another screen", async () => {
    api.listBuildings.mockResolvedValue([building, annexBuilding]);
    api.listFloors.mockResolvedValue([floor, upperFloor, annexFloor]);
    api.listRooms.mockResolvedValue([room, upperRoom, annexRoom]);
    api.getAvailability.mockResolvedValue({
      ...availability,
      room_types: [
        {
          ...availability.room_types[0],
          total_inventory: 3,
          available_inventory: 3,
          available_rooms: [room, upperRoom, annexRoom],
        },
      ],
    });

    render(
      createElement(InventoryPanel, {
        restaurantId: 9,
        canManage: true,
        refreshKey: 0,
        onChanged: vi.fn(),
      }),
    );

    expect(
      await screen.findAllByRole("button", { name: "Room 201: Ready" }),
    ).toHaveLength(2);
    expect(
      screen.getAllByRole("button", { name: "Room 101: Ready" }),
    ).toHaveLength(2);
    expect(
      screen.getAllByRole("button", { name: "Room 301: Ready" }),
    ).toHaveLength(2);

    fireEvent.click(
      screen.getByRole("button", { name: "Show Main building" }),
    );

    expect(
      screen.getAllByRole("button", { name: "Room 101: Ready" }),
    ).toHaveLength(2);
    expect(
      screen.getAllByRole("button", { name: "Room 201: Ready" }),
    ).toHaveLength(2);
    expect(
      screen.queryByRole("button", { name: "Room 301: Ready" }),
    ).toBeNull();
  });

  it("places a room into an exact floor grid position", async () => {
    render(
      createElement(InventoryPanel, {
        restaurantId: 9,
        canManage: true,
        refreshKey: 0,
        onChanged: vi.fn(),
      }),
    );

    await screen.findByText("Buildings and rooms");
    fireEvent.click(
      await screen.findByRole("button", { name: "Manage property" }),
    );
    fireEvent.click(
      (await screen.findAllByRole("button", { name: "Edit Ground floor" }))[0],
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Arrange rooms" }),
    );

    const transferred = new Map<string, string>();
    const dataTransfer = {
      effectAllowed: "move",
      dropEffect: "move",
      setData: (type: string, value: string) => transferred.set(type, value),
      getData: (type: string) => transferred.get(type) ?? "",
    };
    const roomDoor = screen.getByLabelText("Room 101: Ready");
    fireEvent.dragStart(roomDoor, {
      dataTransfer,
    });
    const target = document.querySelector(
      '[data-room-grid-cell="3:2"]',
    ) as HTMLElement;
    expect(target).toBeTruthy();
    fireEvent.drop(target, { dataTransfer });
    fireEvent.click(
      screen.getByRole("button", { name: "Save room arrangement" }),
    );

    await waitFor(() =>
      expect(api.updateRoom).toHaveBeenCalledWith(
        40,
        expect.objectContaining({
          pos_x: 300,
          pos_y: 240,
        }),
      ),
    );
  });

  it("swaps rooms when a room is dropped onto an occupied grid position", async () => {
    api.listRooms.mockResolvedValue([room, secondRoom]);

    render(
      createElement(InventoryPanel, {
        restaurantId: 9,
        canManage: true,
        refreshKey: 0,
        onChanged: vi.fn(),
      }),
    );

    await screen.findByText("Buildings and rooms");
    fireEvent.click(
      await screen.findByRole("button", { name: "Manage property" }),
    );
    fireEvent.click(
      (await screen.findAllByRole("button", { name: "Edit Ground floor" }))[0],
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Arrange rooms" }),
    );

    const transferred = new Map<string, string>();
    const dataTransfer = {
      effectAllowed: "move",
      dropEffect: "move",
      setData: (type: string, value: string) => transferred.set(type, value),
      getData: (type: string) => transferred.get(type) ?? "",
    };
    fireEvent.dragStart(screen.getByLabelText("Room 101: Ready"), {
      dataTransfer,
    });
    const occupiedCell = document.querySelector(
      '[data-room-grid-cell="2:1"]',
    ) as HTMLElement;
    fireEvent.drop(occupiedCell, { dataTransfer });
    fireEvent.click(
      screen.getByRole("button", { name: "Save room arrangement" }),
    );

    await waitFor(() =>
      expect(api.updateRoom).toHaveBeenCalledWith(
        40,
        expect.objectContaining({ pos_x: 200, pos_y: 120 }),
      ),
    );
    expect(api.updateRoom).toHaveBeenCalledWith(
      41,
      expect.objectContaining({ pos_x: 100, pos_y: 120 }),
    );
  });

  it("exposes removal controls for buildings, rooms, and floors", async () => {
    render(
      createElement(InventoryPanel, {
        restaurantId: 9,
        canManage: true,
        refreshKey: 0,
        onChanged: vi.fn(),
      }),
    );

    await screen.findByText("Buildings and rooms");
    fireEvent.click(
      await screen.findByRole("button", { name: "Manage property" }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Edit building" }));
    expect(
      await screen.findByRole("button", { name: "Remove building" }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    fireEvent.click(screen.getAllByLabelText("Room 101: Ready")[0]);
    expect(
      await screen.findByRole("button", { name: "Remove room" }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    fireEvent.click(
      (await screen.findAllByRole("button", { name: "Edit Ground floor" }))[0],
    );
    expect(
      await screen.findByRole("button", { name: "Remove floor" }),
    ).toBeTruthy();
  });
});
