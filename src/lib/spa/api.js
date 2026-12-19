import { apiRequest, apiRequestMultipart } from "@/lib/api";
import { fetchAllPaginated } from "@/lib/paginated-api";

function records(response, endpoint) {
  if (!Array.isArray(response?.data)) {
    throw new Error(`Unexpected ${endpoint} response.`);
  }
  return response.data;
}

function record(response, endpoint) {
  if (!response?.data || typeof response.data !== "object") {
    throw new Error(`Unexpected ${endpoint} response.`);
  }
  return response.data;
}

function toLocalDateTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

export function mapSpaService(row) {
  return {
    id: String(row.id),
    name: row.name,
    category: row.category || "General",
    description: row.description || "",
    price: Number(row.price) || 0,
    duration: Number(row.duration_minutes) || 30,
    processing: Number(row.processing_minutes) || 0,
    active: row.active !== false,
    staffIds: Array.isArray(row.staff_ids) ? row.staff_ids.map(String) : [],
    commission: Number(row.commission) || 0,
    combo: Boolean(row.combo),
    imageUrl: row.image_url || "",
    image: "",
    imageFromUrl: "",
  };
}

export function mapSpaResource(row) {
  return {
    id: String(row.id),
    name: row.name,
    type: row.type,
    kind: row.description || "",
    status: row.status,
  };
}

export function mapSpaAppointment(row, resourceTypes = {}) {
  const resourceId = row.resource_id == null ? "" : String(row.resource_id);
  const resourceType = resourceTypes[resourceId];
  return {
    id: String(row.id),
    clientId: row.customer_num == null ? "" : String(row.customer_num),
    customerName: row.customer_name || "",
    customerPhone: row.customer_phone || "",
    staffId: row.staff_id == null ? "" : String(row.staff_id),
    staffName: row.staff_name || "",
    serviceId: row.service_id == null ? "" : String(row.service_id),
    serviceName: row.service_name || "",
    resourceId: row.resource_id == null ? "" : String(row.resource_id),
    resourceName: row.resource_name || "",
    roomId: resourceType === "room" ? resourceId : "",
    chairId: resourceType === "chair" || resourceType === "station" ? resourceId : "",
    start: toLocalDateTime(row.starts_at),
    duration: Number(row.duration_minutes) || 30,
    status: row.status === "scheduled" ? "booked" : row.status,
    notes: row.notes || "",
    depositRequiredAmount: Number(row.deposit_required_amount ?? row.required_amount) || 0,
    depositReceivedAmount: Number(row.deposit_received_amount ?? row.received_amount) || 0,
    depositAppliedAmount: Number(row.deposit_applied_amount ?? row.applied_amount) || 0,
    depositAvailableAmount: Number(row.deposit_available_amount ?? row.available_amount) || 0,
    depositStatus: row.deposit_status || row.depositStatus || "unpaid",
  };
}

export function mapSpaQueueEntry(row) {
  return {
    id: String(row.id),
    appointmentId: row.appointment_id == null ? "" : String(row.appointment_id),
    clientId: row.customer_num == null ? "" : String(row.customer_num),
    name: row.customer_name || "",
    phone: row.customer_phone || "",
    serviceId: row.service_id == null ? "" : String(row.service_id),
    serviceName: row.service_name || "",
    staffId: row.staff_id == null ? "" : String(row.staff_id),
    staffName: row.staff_name || "",
    resourceId: row.resource_id == null ? "" : String(row.resource_id),
    resourceName: row.resource_name || "",
    queueNumber: row.queue_number || "",
    at: row.arrived_at || "",
    status: row.status || "waiting",
    notes: row.notes || "",
  };
}

const STAFF_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function mapSpaStaff(row) {
  const weekdays = Array.isArray(row?.work_weekdays) ? row.work_weekdays : [];
  return {
    id: String(row?.id ?? ""),
    name: row?.full_name || [row?.first_name, row?.middle_name, row?.last_name].filter(Boolean).join(" "),
    firstName: row?.first_name || "",
    middleName: row?.middle_name || "",
    lastName: row?.last_name || "",
    role: row?.job_title || "Staff",
    phone: row?.phone || "",
    salary: row?.base_salary == null ? null : Number(row.base_salary) || 0,
    shiftId: row?.shift_id == null ? "" : String(row.shift_id),
    active: row?.is_active !== false && row?.is_active !== 0,
    days: weekdays
      .map((day) => STAFF_WEEKDAYS[Number(day)])
      .filter(Boolean),
  };
}

export function mapSpaProfile(row) {
  const types = Array.isArray(row?.business_types) ? row.business_types : [];
  return {
    businessTypes: types,
    businessType: types.length === 1 ? types[0] : "combined",
    staffLabel: row?.staff_label || "Staff",
    resourceLabel: row?.resource_label || "Resource",
    primaryView: row?.primary_view || "dashboard",
  };
}

export async function fetchSpaProfile() {
  return mapSpaProfile(record(await apiRequest("/spa/profile"), "spa profile"));
}

export async function saveSpaProfile(businessTypes) {
  return mapSpaProfile(record(await apiRequest("/spa/profile", {
    method: "PUT",
    body: { business_types: businessTypes },
  }), "spa profile"));
}

export async function fetchSpaWorkspace(hasPermission = () => true) {
  const [services, resources, appointments, queue, staff, profile] = await Promise.all([
    hasPermission("spa.services.view")
      ? fetchAllPaginated(apiRequest, "/spa/services")
      : Promise.resolve([]),
    hasPermission("spa.resources.view")
      ? fetchAllPaginated(apiRequest, "/spa/resources")
      : Promise.resolve([]),
    hasPermission("spa.appointments.view")
      ? fetchAllPaginated(apiRequest, "/spa/appointments")
      : Promise.resolve([]),
    hasPermission("spa.queue.view")
      ? fetchAllPaginated(apiRequest, "/spa/queue")
      : Promise.resolve([]),
    hasPermission("spa.appointments.view")
      ? fetchAllPaginated(apiRequest, "/spa/staff")
      : Promise.resolve([]),
    fetchSpaProfile().catch(() => mapSpaProfile(null)),
  ]);
  const mappedResources = resources.map(mapSpaResource);
  const resourceTypes = Object.fromEntries(mappedResources.map((resource) => [resource.id, resource.type]));
  const activeResources = mappedResources.filter((resource) => resource.status === "active");
  return {
    services: services.map(mapSpaService),
    resources: mappedResources,
    rooms: activeResources.filter((resource) => resource.type === "room"),
    chairs: activeResources.filter((resource) => resource.type === "chair" || resource.type === "station"),
    appointments: appointments.map((row) => mapSpaAppointment(row, resourceTypes)),
    walkIns: queue.map(mapSpaQueueEntry),
    staff: staff.map(mapSpaStaff),
    ...profile,
  };
}

function numericId(value, label) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) throw new Error(`Select a valid ${label}.`);
  return id;
}

export async function saveSpaService(service) {
  const body = {
    name: String(service.name || "").trim(),
    category: String(service.category || "General"),
    description: String(service.description || "").trim(),
    price: Number(service.price) || 0,
    duration_minutes: Number(service.duration) || 30,
    processing_minutes: Number(service.processing) || 0,
    active: service.active !== false,
    commission_percent: Number(service.commission) || 0,
    combo: Boolean(service.combo),
    staff_ids: (service.staffIds || []).map((id) => numericId(id, "staff member")),
    image_url: service.imageUrl || null,
    clear_image: !service.imageUrl && !service.image ? true : undefined,
  };
  const photo = String(service.image || "");
  const photoFile = photo.startsWith("data:")
    ? await dataUrlToFile(photo)
    : null;
  const method = service.id ? "PATCH" : "POST";
  const endpoint = service.id
    ? `/spa/services/${numericId(service.id, "service")}`
    : "/spa/services";
  const response = photoFile
    ? await apiRequestMultipart(endpoint, { ...body, photo: photoFile }, { method })
    : await apiRequest(endpoint, { method, body });
  return mapSpaService(record(response, "service"));
}

async function dataUrlToFile(dataUrl) {
  const response = await fetch(dataUrl);
  const blob = await response.blob();
  const extension = blob.type.split("/")[1]?.replace("jpeg", "jpg") || "jpg";
  return new File([blob], `spa-service.${extension}`, { type: blob.type || "image/jpeg" });
}

export async function saveSpaResource(resource) {
  const body = {
    name: String(resource.name || "").trim(),
    type: resource.type,
    description: String(resource.description || ""),
    status: resource.status || "active",
  };
  const endpoint = resource.id
    ? `/spa/resources/${numericId(resource.id, "resource")}`
    : "/spa/resources";
  const response = await apiRequest(endpoint, {
    method: resource.id ? "PATCH" : "POST",
    body,
  });
  return mapSpaResource(record(response, "resource"));
}

export async function saveSpaStaff(staff) {
  const names = String(staff.name || "").trim().split(/\s+/).filter(Boolean);
  if (names.length === 0) throw new Error("Enter the staff name.");
  const salaryValue = staff.salary ?? staff.baseSalary ?? 0;
  const salary = salaryValue === "" ? 0 : Number(salaryValue);
  if (!Number.isFinite(salary) || salary < 0) throw new Error("Enter a valid salary.");
  const shiftId = staff.shiftId ? numericId(staff.shiftId, "work shift") : null;
  if (salary > 0 && !shiftId) throw new Error("Select a work shift for a salaried staff member.");
  const originalName = [staff.firstName, staff.middleName, staff.lastName].filter(Boolean).join(" ");
  const nameChanged = !staff.id || originalName !== names.join(" ");
  const firstName = names[0];
  const nameFields = nameChanged
    ? { first_name: names.shift(), last_name: names.join(" ") || firstName }
    : {};
  const active = staff.active !== false;
  const weekdayNumbers = new Map(STAFF_WEEKDAYS.map((day, index) => [day, index]));
  const response = await apiRequest(
    staff.id ? `/employees/${numericId(staff.id, "staff member")}` : "/employees",
    {
      method: staff.id ? "PUT" : "POST",
      body: {
        ...nameFields,
        job_title: String(staff.role || "").trim() || null,
        phone: String(staff.phone || "").trim() || null,
        base_salary: salary,
        shift_id: shiftId,
        ...(!staff.id ? {
          employment_status: active ? "active" : "suspended",
          employment_type: "permanent",
          is_active: active,
        } : {}),
        work_weekdays: (staff.days || [])
          .map((day) => weekdayNumbers.get(day))
          .filter(Number.isInteger),
      },
    },
  );
  if (!response || response.id == null) {
    throw new Error("Unexpected staff member response.");
  }
  return {
    ...mapSpaStaff(response),
    color: staff.color || "#DBEAFE",
  };
}

export async function fetchSpaWorkShifts() {
  const response = await apiRequest("/work-shifts", {
    searchParams: { per_page: 200 },
  });
  if (!Array.isArray(response?.data)) {
    throw new Error("Unexpected work shifts response.");
  }
  return response.data
    .filter((shift) => shift?.id != null && shift?.shift_name)
    .map((shift) => ({
      id: String(shift.id),
      name: `${shift.shift_name} (${String(shift.start_time || "").slice(0, 5)}–${String(shift.end_time || "").slice(0, 5)})`,
    }));
}

export async function deactivateSpaResource(id) {
  const response = await apiRequest(`/spa/resources/${numericId(id, "resource")}`, {
    method: "DELETE",
  });
  return mapSpaResource(record(response, "resource"));
}

export async function saveSpaAppointment(draft) {
  const body = {
    customer_name: String(draft.customerName || "").trim(),
    customer_phone: String(draft.customerPhone || "").trim() || null,
    customer_num: draft.clientId ? numericId(draft.clientId, "client") : null,
    service_id: numericId(draft.serviceId, "service"),
    staff_id: draft.staffId ? numericId(draft.staffId, "staff member") : null,
    resource_id: (draft.resourceId || draft.roomId || draft.chairId)
      ? numericId(draft.resourceId || draft.roomId || draft.chairId, "resource")
      : null,
    starts_at: draft.start,
    status: draft.status === "booked" ? "scheduled" : draft.status,
    notes: String(draft.notes || ""),
    deposit_required_amount: Number(draft.depositRequiredAmount) || 0,
  };
  if (draft.id) {
    return record(
      await apiRequest(`/spa/appointments/${numericId(draft.id, "appointment")}`, { method: "PATCH", body }),
      "appointment",
    );
  }
  return record(await apiRequest("/spa/appointments", { method: "POST", body }), "appointment");
}

export async function fetchSpaAppointmentDeposits(id) {
  return record(
    await apiRequest(`/spa/appointments/${numericId(id, "appointment")}/deposits`),
    "appointment deposits",
  );
}

export async function receiveSpaAppointmentDeposit(id, payment) {
  return record(
    await apiRequest(`/spa/appointments/${numericId(id, "appointment")}/deposits`, {
      method: "POST",
      body: {
        amount: Number(payment.amount),
        payment_method_id: numericId(payment.paymentMethodId, "payment method"),
        reference_number: String(payment.reference || "").trim() || null,
        idempotency_key: payment.idempotencyKey || undefined,
      },
    }),
    "deposit payment",
  );
}

export async function disposeSpaAppointmentDeposit(id, disposition) {
  return record(
    await apiRequest(`/spa/appointments/${numericId(id, "appointment")}/deposits/disposition`, {
      method: "POST",
      body: {
        action: disposition.action,
        amount: Number(disposition.amount),
        payment_method_id: disposition.paymentMethodId
          ? numericId(disposition.paymentMethodId, "payment method")
          : null,
        reference_number: String(disposition.reference || "").trim() || null,
        notes: String(disposition.notes || "").trim(),
      },
    }),
    "deposit disposition",
  );
}

export async function updateSpaAppointmentStatus(id, status) {
  const normalized = status === "booked" ? "scheduled" : status;
  return record(
    await apiRequest(`/spa/appointments/${numericId(id, "appointment")}/status`, {
      method: "PATCH",
      body: { status: normalized },
    }),
    "appointment",
  );
}

export async function createSpaWalkIn(draft) {
  const body = {
    customer_name: String(draft.name || "").trim(),
    customer_phone: String(draft.phone || "").trim() || null,
    customer_num: draft.clientId ? numericId(draft.clientId, "client") : null,
    service_id: draft.serviceId ? numericId(draft.serviceId, "service") : null,
    notes: String(draft.notes || ""),
  };
  return record(await apiRequest("/spa/queue", { method: "POST", body }), "queue entry");
}

export async function updateSpaQueueEntry(id, body) {
  const payload = {};
  if (body.staffId !== undefined) payload.staff_id = body.staffId ? numericId(body.staffId, "staff member") : null;
  if (body.resourceId !== undefined) payload.resource_id = body.resourceId ? numericId(body.resourceId, "resource") : null;
  if (body.status !== undefined) payload.status = body.status;
  if (body.name !== undefined) payload.customer_name = String(body.name).trim();
  if (body.phone !== undefined) payload.customer_phone = String(body.phone).trim() || null;
  if (body.serviceId !== undefined) payload.service_id = body.serviceId ? numericId(body.serviceId, "service") : null;
  if (body.notes !== undefined) payload.notes = String(body.notes || "");
  const endpoint = body.status !== undefined
    ? `/spa/queue/${numericId(id, "queue entry")}/status`
    : `/spa/queue/${numericId(id, "queue entry")}`;
  const response = await apiRequest(endpoint, {
    method: "PATCH",
    body: body.status !== undefined ? { status: body.status } : payload,
  });
  return record(response, "queue entry");
}

export async function reorderSpaQueue(orderedIds) {
  const order = orderedIds.map((id) => numericId(id, "queue entry"));
  if (order.length === 0) throw new Error("The queue is empty.");
  return record(
    await apiRequest("/spa/queue/reorder", { method: "POST", body: { order } }),
    "queue",
  );
}

export async function fetchSpaStaffSchedule(staffId) {
  const schedule = record(
    await apiRequest(`/spa/staff/${numericId(staffId, "staff member")}/schedule`),
    "staff schedule",
  );
  return {
    configured: Boolean(schedule.configured),
    days: Array.isArray(schedule.schedule) ? schedule.schedule : [],
  };
}

export async function saveSpaStaffSchedule(staffId, days) {
  const dayNumbers = days.map((day) => Number(day.day_of_week));
  if (
    dayNumbers.length !== 7
    || new Set(dayNumbers).size !== 7
    || dayNumbers.some((day) => !Number.isInteger(day) || day < 0 || day > 6)
  ) {
    throw new Error("Provide one working-hours entry for each day of the week.");
  }
  const schedule = days.map((day) => ({
    day_of_week: Number(day.day_of_week),
    is_working: Boolean(day.is_working),
    start_time: day.is_working ? day.start_time || null : null,
    end_time: day.is_working ? day.end_time || null : null,
    break_start: day.is_working ? day.break_start || null : null,
    break_end: day.is_working ? day.break_end || null : null,
  }));
  return record(
    await apiRequest(`/spa/staff/${numericId(staffId, "staff member")}/schedule`, {
      method: "PUT",
      body: { schedule },
    }),
    "staff schedule",
  );
}

export async function fetchSpaClients() {
  return records(await apiRequest("/spa/clients"), "spa clients").map((row) => ({
    id: String(row.id),
    name: row.name || "",
    phone: row.phone || "",
    email: row.email || "",
    status: row.status || "Active",
    visits: Number(row.visits) || 0,
    spent: Number(row.spent) || 0,
    loyalty: Number(row.loyalty) || 0,
  }));
}

export async function createSpaClient(client) {
  const row = record(await apiRequest("/spa/clients", {
    method: "POST",
    body: {
      name: String(client.name || "").trim(),
      phone: String(client.phone || "").trim(),
      email: client.email || null,
    },
  }), "spa client");
  return {
    id: String(row.id),
    name: row.name || "",
    phone: row.phone || "",
    email: row.email || "",
    status: "New",
    visits: 0,
    spent: 0,
    loyalty: 0,
  };
}

export async function fetchSpaCare(clientId) {
  return record(await apiRequest(`/spa/clients/${numericId(clientId, "client")}/care`), "client care records");
}

export async function fetchSpaConsents(clientId) {
  return records(await apiRequest(`/spa/clients/${numericId(clientId, "client")}/consents`), "client consent records");
}

export async function saveSpaCare(clientId, care) {
  return record(await apiRequest(`/spa/clients/${numericId(clientId, "client")}/care`, {
    method: "PUT",
    body: {
      formula: care.formula || "",
      allergies: care.allergies || "",
      notes: care.notes || "",
      patch_tested: Boolean(care.patchTested),
    },
  }), "client card");
}

export async function recordSpaConsent(clientId, consent) {
  return record(await apiRequest(`/spa/clients/${numericId(clientId, "client")}/consents`, {
    method: "POST",
    body: {
      type: consent.type,
      consented: Boolean(consent.consented),
      disclosure: String(consent.disclosure || "").trim(),
      capture_method: consent.captureMethod,
    },
  }), "client consent");
}

export async function fetchSpaPackages() {
  return records(await apiRequest("/spa/packages"), "spa packages").map((row) => ({
    id: String(row.id),
    clientId: String(row.clientId ?? row.customer_num ?? row.customer_id ?? ""),
    name: row.name,
    total: Number(row.total) || 0,
    remaining: Number(row.remaining) || 0,
    price: Number(row.price) || 0,
  }));
}

export async function createSpaPackage(item) {
  const row = record(await apiRequest("/spa/packages", {
    method: "POST",
    body: {
      customer_num: Number(item.clientId),
      name: String(item.name || "").trim(),
      sessions: Number(item.total) || 1,
      price: Number(item.price) || 0,
    },
  }), "package");
  return {
    id: String(row.id),
    clientId: String(row.clientId ?? row.customer_num ?? row.customer_id ?? item.clientId),
    name: row.name,
    total: Number(row.total) || 0,
    remaining: Number(row.remaining) || 0,
    price: Number(row.price) || 0,
  };
}

export async function fetchSpaServiceReport(from, to, { branchId, staffId } = {}) {
  const query = new URLSearchParams({ from, to });
  if (branchId) query.set("branch_id", String(branchId));
  if (staffId) query.set("staff_id", String(staffId));
  return record(await apiRequest(`/spa/service-report?${query}`), "service report");
}

export async function fetchSpaSales() {
  return records(await apiRequest("/spa/sales"), "spa sales");
}

export async function checkoutSpaSale(sale) {
  return record(await apiRequest("/spa/checkout", { method: "POST", body: sale }), "checkout");
}

export async function fetchSpaPayrollSheet(from, to) {
  const query = new URLSearchParams({ from, to });
  return record(await apiRequest(`/spa/payroll-sheet?${query}`), "salary");
}

export async function fetchSpaPayroll(period) {
  const query = new URLSearchParams({ period });
  return record(await apiRequest(`/spa/payroll?${query}`), "staff pay");
}

export async function recordSpaDeduction(body) {
  return record(await apiRequest("/spa/payroll/deductions", { method: "POST", body }), "deduction");
}

export async function recordSpaCashAdvance(body) {
  return record(await apiRequest("/spa/payroll/cash-advances", { method: "POST", body }), "cash advance");
}

export async function processSpaPayroll(from, to) {
  return apiRequest("/spa/payroll/process", { method: "POST", body: { from, to } });
}

export async function fetchSpaPayrollHistory({ page = 1, perPage = 25 } = {}) {
  return apiRequest(`/spa/payroll/history?page=${page}&per_page=${perPage}`);
}

export async function fetchSpaPayrollHistoryDetail(runId) {
  return record(
    await apiRequest(`/spa/payroll/history/${numericId(runId, "payroll run")}`),
    "payroll run",
  );
}

export async function recordSpaPayout({ staffId, period, kind, amount, note }) {
  return record(
    await apiRequest("/spa/payroll/payouts", {
      method: "POST",
      body: {
        staff_id: numericId(staffId, "staff member"),
        period,
        kind,
        amount: Number(amount),
        ...(note ? { note } : {}),
      },
    }),
    "payout",
  );
}
