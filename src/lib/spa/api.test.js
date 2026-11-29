import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({ apiRequest: vi.fn(), apiRequestMultipart: vi.fn() }));
vi.mock("@/lib/paginated-api", () => ({ fetchAllPaginated: vi.fn() }));

import { apiRequest, apiRequestMultipart } from "@/lib/api";
import { fetchAllPaginated } from "@/lib/paginated-api";
import {
  fetchSpaWorkspace,
  deactivateSpaResource,
  mapSpaAppointment,
  mapSpaQueueEntry,
  mapSpaService,
  saveSpaResource,
  saveSpaService,
  saveSpaAppointment,
  updateSpaAppointmentStatus,
} from "@/lib/spa/api";

describe("Spa API adapters", () => {
  beforeEach(() => vi.clearAllMocks());

  it("maps backend services and appointments into the web calendar model", () => {
    expect(mapSpaService({
      id: 12,
      name: "Haircut",
      category: "Barber",
      price: "500.00",
      duration_minutes: 30,
      active: true,
    })).toMatchObject({ id: "12", name: "Haircut", price: 500, duration: 30, commission: 0, staffIds: [] });

    expect(mapSpaAppointment({
      id: 4,
      customer_name: "Amina",
      service_id: 12,
      service_name: "Haircut",
      resource_id: 9,
      starts_at: "2026-12-01T10:00:00Z",
      duration_minutes: 30,
      status: "scheduled",
    }, { 9: "chair" })).toMatchObject({
      id: "4",
      customerName: "Amina",
      serviceId: "12",
      chairId: "9",
      roomId: "",
      status: "booked",
      duration: 30,
    });

    expect(mapSpaQueueEntry({
      id: 7,
      queue_number: "W007",
      customer_name: "Walk-in",
      status: "waiting",
    })).toMatchObject({ id: "7", queueNumber: "W007", name: "Walk-in", status: "waiting" });
  });

  it("persists service catalog fields and maps resources to the API contract", async () => {
    apiRequest
      .mockResolvedValueOnce({ data: { id: 21, name: "Nail art", duration_minutes: 90, commission: 15, staff_ids: ["4"], combo: true } })
      .mockResolvedValueOnce({ data: { id: 6, name: "Nail station", type: "station", description: "Manicure", status: "active" } })
      .mockResolvedValueOnce({ data: { id: 6, name: "Nail station", type: "station", status: "inactive" } });

    const service = await saveSpaService({
      name: "Nail art",
      category: "Nails",
      price: 2200,
      duration: 90,
      commission: 15,
      combo: true,
      staffIds: ["4"],
    });
    expect(apiRequest).toHaveBeenNthCalledWith(1, "/spa/services", {
      method: "POST",
      body: expect.objectContaining({
        duration_minutes: 90,
        commission_percent: 15,
        combo: true,
        staff_ids: [4],
      }),
    });
    expect(service).toMatchObject({ id: "21", commission: 15, staffIds: ["4"], combo: true });

    await saveSpaResource({ name: "Nail station", type: "station", description: "Manicure" });
    expect(apiRequest).toHaveBeenNthCalledWith(2, "/spa/resources", {
      method: "POST",
      body: { name: "Nail station", type: "station", description: "Manicure", status: "active" },
    });
    await deactivateSpaResource("6");
    expect(apiRequest).toHaveBeenNthCalledWith(3, "/spa/resources/6", { method: "DELETE" });
    expect(apiRequestMultipart).not.toHaveBeenCalled();
  });

  it("sends a validated booking payload and uses the appointment status endpoint", async () => {
    apiRequest
      .mockResolvedValueOnce({ data: { id: 5 } })
      .mockResolvedValueOnce({ data: { id: 5, status: "cancelled" } });

    await saveSpaAppointment({
      customerName: "Amina",
      customerPhone: "0712345678",
      serviceId: "12",
      staffId: "",
      chairId: "9",
      start: "2026-12-01T10:00",
      notes: "",
    });
    expect(apiRequest).toHaveBeenNthCalledWith(1, "/spa/appointments", {
      method: "POST",
      body: expect.objectContaining({
        customer_name: "Amina",
        service_id: 12,
        staff_id: null,
        resource_id: 9,
      }),
    });

    await updateSpaAppointmentStatus("5", "cancelled");
    expect(apiRequest).toHaveBeenNthCalledWith(2, "/spa/appointments/5/status", {
      method: "PATCH",
      body: { status: "cancelled" },
    });
  });

  it("rejects malformed identifiers instead of sending invalid requests", async () => {
    await expect(saveSpaAppointment({ serviceId: "sv1" })).rejects.toThrow("Select a valid service.");
    expect(apiRequest).not.toHaveBeenCalled();
  });

  it("only fetches datasets allowed by the role's SPA permissions", async () => {
    fetchAllPaginated.mockImplementation((_request, path) => Promise.resolve(
      path === "/spa/queue"
        ? [{ id: 8, queue_number: "W008", customer_name: "Walk-in", status: "waiting" }]
        : [],
    ));

    const workspace = await fetchSpaWorkspace((code) => code === "spa.queue.view");

    expect(fetchAllPaginated).toHaveBeenCalledTimes(1);
    expect(fetchAllPaginated).toHaveBeenCalledWith(apiRequest, "/spa/queue");
    expect(workspace.appointments).toEqual([]);
    expect(workspace.walkIns).toMatchObject([{ id: "8", queueNumber: "W008" }]);
  });
});
