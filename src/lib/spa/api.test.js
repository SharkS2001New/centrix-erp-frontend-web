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
  mapSpaStaff,
  saveSpaResource,
  saveSpaStaff,
  saveSpaService,
  saveSpaAppointment,
  fetchSpaAppointmentDeposits,
  receiveSpaAppointmentDeposit,
  disposeSpaAppointmentDeposit,
  fetchSpaStaffSchedule,
  saveSpaStaffSchedule,
  reorderSpaQueue,
  createSpaPackage,
  createSpaWalkIn,
  saveSpaCare,
  fetchSpaPayrollHistory,
  fetchSpaPayrollHistoryDetail,
  fetchSpaPayroll,
  fetchSpaWorkShifts,
  recordSpaPayout,
  updateSpaAppointmentStatus,
} from "@/lib/spa/api";

describe("Spa API adapters", () => {
  beforeEach(() => vi.clearAllMocks());

  it("maps backend services and appointments into the web calendar model", () => {
    expect(mapSpaService({
      id: 12,
      name: "Haircut",
      category: "Barber",
      description: "Classic cut and beard tidy",
      price: "500.00",
      duration_minutes: 30,
      active: true,
    })).toMatchObject({
      id: "12",
      name: "Haircut",
      description: "Classic cut and beard tidy",
      price: 500,
      duration: 30,
      commission: 0,
      staffIds: [],
    });

    expect(mapSpaAppointment({
      id: 4,
      customer_num: 29,
      customer_name: "Amina",
      service_id: 12,
      service_name: "Haircut",
      resource_id: 9,
      starts_at: "2026-12-01T10:00:00Z",
      duration_minutes: 30,
      status: "scheduled",
    }, { 9: "chair" })).toMatchObject({
      id: "4",
      clientId: "29",
      customerName: "Amina",
      serviceId: "12",
      chairId: "9",
      roomId: "",
      status: "booked",
      duration: 30,
    });

    expect(mapSpaAppointment({ id: 5, status: "checked_in" }).status).toBe("checked_in");
    expect(mapSpaAppointment({
      id: 6,
      status: "confirmed",
      deposit_required_amount: "250",
      deposit_received_amount: "100",
      deposit_applied_amount: "0",
      deposit_available_amount: "100",
      deposit_status: "available",
    })).toMatchObject({
      status: "confirmed",
      depositRequiredAmount: 250,
      depositReceivedAmount: 100,
      depositAvailableAmount: 100,
      depositStatus: "available",
    });

    expect(mapSpaQueueEntry({
      id: 7,
      appointment_id: 4,
      customer_num: 29,
      queue_number: "W007",
      customer_name: "Walk-in",
      status: "waiting",
    })).toMatchObject({
      id: "7",
      appointmentId: "4",
      clientId: "29",
      queueNumber: "W007",
      name: "Walk-in",
      status: "waiting",
    });
  });

  it("persists service catalog fields and maps resources to the API contract", async () => {
    apiRequest
      .mockResolvedValueOnce({ data: { id: 21, name: "Nail art", duration_minutes: 90, commission: 15, staff_ids: ["4"], combo: true } })
      .mockResolvedValueOnce({ data: { id: 6, name: "Nail station", type: "station", description: "Manicure", status: "active" } })
      .mockResolvedValueOnce({ data: { id: 6, name: "Nail station", type: "station", status: "inactive" } });

    const service = await saveSpaService({
      name: "Nail art",
      category: "Nails",
      description: "Hand-painted nail design",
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
        description: "Hand-painted nail design",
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

  it("persists client care notes alongside formula, allergies, and patch-test status", async () => {
    apiRequest.mockResolvedValueOnce({
      data: {
        formula: "6/1",
        allergies: "Fragrance",
        notes: "Use a patch test before colouring.",
        patch_tested_at: "2026-12-18",
      },
    });

    await expect(saveSpaCare("24", {
      formula: "6/1",
      allergies: "Fragrance",
      notes: "Use a patch test before colouring.",
      patchTested: true,
    })).resolves.toMatchObject({
      notes: "Use a patch test before colouring.",
      patch_tested_at: "2026-12-18",
    });
    expect(apiRequest).toHaveBeenCalledWith("/spa/clients/24/care", {
      method: "PUT",
      body: {
        formula: "6/1",
        allergies: "Fragrance",
        notes: "Use a patch test before colouring.",
        patch_tested: true,
      },
    });
  });

  it("persists Spa staff through the employee API and maps working weekdays", async () => {
    apiRequest.mockResolvedValueOnce({
      id: 25,
      full_name: "Mina Wambui",
      job_title: "Stylist",
      phone: "0712345678",
      is_active: true,
      work_weekdays: [1, 2, 6],
    });

    await expect(saveSpaStaff({
      name: "Mina Wambui",
      role: "Stylist",
      phone: "0712345678",
      active: true,
      days: ["Mon", "Tue", "Sat"],
    })).resolves.toMatchObject({
      id: "25",
      name: "Mina Wambui",
      role: "Stylist",
      days: ["Mon", "Tue", "Sat"],
    });
    expect(apiRequest).toHaveBeenCalledWith("/employees", {
      method: "POST",
      body: {
        first_name: "Mina",
        last_name: "Wambui",
        job_title: "Stylist",
        phone: "0712345678",
        employment_status: "active",
        employment_type: "permanent",
        is_active: true,
        base_salary: 0,
        shift_id: null,
        work_weekdays: [1, 2, 6],
      },
    });
    expect(mapSpaStaff({
      id: 26,
      first_name: "Sam",
      last_name: "Njoroge",
      work_weekdays: [0],
      is_active: false,
      base_salary: "54000.00",
      shift_id: 3,
    })).toMatchObject({
      name: "Sam Njoroge",
      active: false,
      days: ["Sun"],
      salary: 54000,
      shiftId: "3",
    });
  });

  it("saves monthly salary only with a shift and maps available shifts", async () => {
    apiRequest.mockResolvedValueOnce({
      id: 27,
      full_name: "Mina Wambui",
      is_active: true,
      base_salary: "42000.00",
      shift_id: 3,
    });

    await expect(saveSpaStaff({
      name: "Mina Wambui",
      role: "Stylist",
      salary: "42000",
      shiftId: "3",
      days: [],
    })).resolves.toMatchObject({ salary: 42000, shiftId: "3" });
    expect(apiRequest).toHaveBeenCalledWith("/employees", {
      method: "POST",
      body: expect.objectContaining({ base_salary: 42000, shift_id: 3 }),
    });

    apiRequest.mockResolvedValueOnce({ data: [{ id: 3, shift_name: "Day shift", start_time: "09:00:00", end_time: "17:00:00" }] });
    await expect(fetchSpaWorkShifts()).resolves.toEqual([
      { id: "3", name: "Day shift (09:00–17:00)" },
    ]);
  });

  it("rejects a salaried employee without a shift before making an API request", async () => {
    await expect(saveSpaStaff({
      name: "Mina Wambui",
      salary: 42000,
      shiftId: "",
    })).rejects.toThrow("Select a work shift for a salaried staff member.");
    expect(apiRequest).not.toHaveBeenCalled();
  });

  it("preserves existing employee name parts when saving other Spa staff fields", async () => {
    apiRequest.mockResolvedValueOnce({
      id: 25,
      full_name: "Mina A Wambui",
      first_name: "Mina",
      middle_name: "A",
      last_name: "Wambui",
      job_title: "Stylist",
      is_active: true,
      work_weekdays: [1],
    });

    await saveSpaStaff({
      id: "25",
      name: "Mina A Wambui",
      firstName: "Mina",
      middleName: "A",
      lastName: "Wambui",
      role: "Stylist",
      salary: 0,
      shiftId: "",
      active: true,
      days: ["Mon"],
    });
    expect(apiRequest).toHaveBeenCalledWith("/employees/25", {
      method: "PUT",
      body: {
        job_title: "Stylist",
        phone: null,
        base_salary: 0,
        shift_id: null,
        work_weekdays: [1],
      },
    });
  });

  it("sends a validated booking payload and uses the appointment status endpoint", async () => {
    apiRequest
      .mockResolvedValueOnce({ data: { id: 5 } })
      .mockResolvedValueOnce({ data: { id: 5, status: "cancelled" } });

    await saveSpaAppointment({
      customerName: "Amina",
      customerPhone: "0712345678",
      clientId: "29",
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
        customer_num: 29,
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

  it("fetches, receives, and resolves appointment deposits through the API contract", async () => {
    apiRequest
      .mockResolvedValueOnce({ data: { required_amount: 250, received_amount: 0 } })
      .mockResolvedValueOnce({ data: { id: 31, amount: 250 } })
      .mockResolvedValueOnce({ data: { id: 32, amount: 250 } });

    await expect(fetchSpaAppointmentDeposits("5")).resolves.toMatchObject({
      required_amount: 250,
    });
    await receiveSpaAppointmentDeposit("5", {
      amount: 250,
      paymentMethodId: "2",
      reference: " MPESA-123 ",
      idempotencyKey: "booking-5-deposit-1",
    });
    await disposeSpaAppointmentDeposit("5", {
      action: "refund",
      amount: 250,
      paymentMethodId: 2,
      reference: "REFUND-123",
      notes: "Manager-approved refund",
    });

    expect(apiRequest).toHaveBeenNthCalledWith(1, "/spa/appointments/5/deposits");
    expect(apiRequest).toHaveBeenNthCalledWith(2, "/spa/appointments/5/deposits", {
      method: "POST",
      body: {
        amount: 250,
        payment_method_id: 2,
        reference_number: "MPESA-123",
        idempotency_key: "booking-5-deposit-1",
      },
    });
    expect(apiRequest).toHaveBeenNthCalledWith(3, "/spa/appointments/5/deposits/disposition", {
      method: "POST",
      body: {
        action: "refund",
        amount: 250,
        payment_method_id: 2,
        reference_number: "REFUND-123",
        notes: "Manager-approved refund",
      },
    });
  });

  it("sends the selected client number when adding a walk-in", async () => {
    apiRequest.mockResolvedValueOnce({ data: { id: 8 } });

    await createSpaWalkIn({
      name: "Amina",
      phone: "0712345678",
      clientId: "29",
      serviceId: "12",
    });

    expect(apiRequest).toHaveBeenCalledWith("/spa/queue", {
      method: "POST",
      body: expect.objectContaining({
        customer_name: "Amina",
        customer_phone: "0712345678",
        customer_num: 29,
        service_id: 12,
      }),
    });
  });

  it("rejects malformed identifiers instead of sending invalid requests", async () => {
    await expect(saveSpaAppointment({ serviceId: "sv1" })).rejects.toThrow("Select a valid service.");
    expect(apiRequest).not.toHaveBeenCalled();
  });

  it("requires a complete seven-day schedule before saving", async () => {
    await expect(saveSpaStaffSchedule("12", [
      { day_of_week: 0, is_working: false },
    ])).rejects.toThrow("one working-hours entry for each day");
    expect(apiRequest).not.toHaveBeenCalled();
  });

  it("uses the mobile Spa schedule, queue, package, and payroll contracts", async () => {
    apiRequest
      .mockResolvedValueOnce({ data: { configured: true, schedule: [{ day_of_week: 1 }] } })
      .mockResolvedValueOnce({ data: { configured: true, schedule: [] } })
      .mockResolvedValueOnce({ data: [{ id: 8 }] })
      .mockResolvedValueOnce({ data: { id: 4, customer_num: 22, name: "Massage x4", total: 4, remaining: 4, price: 6000 } })
      .mockResolvedValueOnce({ data: [{ id: 15 }], last_page: 2 })
      .mockResolvedValueOnce({ data: { run: { id: 15 }, lines: [] } })
      .mockResolvedValueOnce({ data: { id: 3, amount: 500, kind: "commission" } })
      .mockResolvedValueOnce({ data: { period: "2026-12", staff: [{ id: 12, commission_due: 500 }] } });

    await expect(fetchSpaStaffSchedule("12")).resolves.toEqual({
      configured: true,
      days: [{ day_of_week: 1 }],
    });
    await saveSpaStaffSchedule("12", Array.from({ length: 7 }, (_, day) => ({
      day_of_week: day,
      is_working: day === 1,
      start_time: day === 1 ? "09:00" : null,
      end_time: day === 1 ? "17:00" : null,
      break_start: "",
      break_end: "",
    })));
    await reorderSpaQueue(["8"]);
    await createSpaPackage({ clientId: "22", name: "Massage x4", total: 4, price: 6000 });
    await expect(fetchSpaPayrollHistory({ page: 2 })).resolves.toMatchObject({
      data: [{ id: 15 }],
      last_page: 2,
    });
    await expect(fetchSpaPayrollHistoryDetail("15")).resolves.toEqual({
      run: { id: 15 },
      lines: [],
    });
    await recordSpaPayout({
      staffId: "12",
      period: "2026-12",
      kind: "commission",
      amount: 500,
    });
    await expect(fetchSpaPayroll("2026-12")).resolves.toMatchObject({
      period: "2026-12",
      staff: [{ id: 12, commission_due: 500 }],
    });

    expect(apiRequest).toHaveBeenNthCalledWith(2, "/spa/staff/12/schedule", {
      method: "PUT",
      body: {
        schedule: [
          { day_of_week: 0, is_working: false, start_time: null, end_time: null, break_start: null, break_end: null },
          { day_of_week: 1, is_working: true, start_time: "09:00", end_time: "17:00", break_start: null, break_end: null },
          { day_of_week: 2, is_working: false, start_time: null, end_time: null, break_start: null, break_end: null },
          { day_of_week: 3, is_working: false, start_time: null, end_time: null, break_start: null, break_end: null },
          { day_of_week: 4, is_working: false, start_time: null, end_time: null, break_start: null, break_end: null },
          { day_of_week: 5, is_working: false, start_time: null, end_time: null, break_start: null, break_end: null },
          { day_of_week: 6, is_working: false, start_time: null, end_time: null, break_start: null, break_end: null },
        ],
      },
    });
    expect(apiRequest).toHaveBeenNthCalledWith(3, "/spa/queue/reorder", {
      method: "POST",
      body: { order: [8] },
    });
    expect(apiRequest).toHaveBeenNthCalledWith(4, "/spa/packages", {
      method: "POST",
      body: { customer_num: 22, name: "Massage x4", sessions: 4, price: 6000 },
    });
    expect(apiRequest).toHaveBeenNthCalledWith(5, "/spa/payroll/history?page=2&per_page=25");
    expect(apiRequest).toHaveBeenNthCalledWith(6, "/spa/payroll/history/15");
    expect(apiRequest).toHaveBeenNthCalledWith(7, "/spa/payroll/payouts", {
      method: "POST",
      body: { staff_id: 12, period: "2026-12", kind: "commission", amount: 500 },
    });
    expect(apiRequest).toHaveBeenNthCalledWith(8, "/spa/payroll?period=2026-12");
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
