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
    price: Number(row.price) || 0,
    duration: Number(row.duration_minutes) || 30,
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
    clientId: "",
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
    status: row.status === "scheduled" || row.status === "checked_in" ? "booked" : row.status,
    notes: row.notes || "",
  };
}

export function mapSpaQueueEntry(row) {
  return {
    id: String(row.id),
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

export async function fetchSpaWorkspace(hasPermission = () => true) {
  const [services, resources, appointments, queue, staff] = await Promise.all([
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
    staff: staff.map((row) => ({
      id: String(row.id),
      name: row.full_name || row.name || "",
      active: row.is_active !== false,
    })),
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
    price: Number(service.price) || 0,
    duration_minutes: Number(service.duration) || 30,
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
    service_id: numericId(draft.serviceId, "service"),
    staff_id: draft.staffId ? numericId(draft.staffId, "staff member") : null,
    resource_id: (draft.resourceId || draft.roomId || draft.chairId)
      ? numericId(draft.resourceId || draft.roomId || draft.chairId, "resource")
      : null,
    starts_at: draft.start,
    status: draft.status === "booked" ? "scheduled" : draft.status,
    notes: String(draft.notes || ""),
  };
  if (draft.id) {
    return record(
      await apiRequest(`/spa/appointments/${numericId(draft.id, "appointment")}`, { method: "PATCH", body }),
      "appointment",
    );
  }
  return record(await apiRequest("/spa/appointments", { method: "POST", body }), "appointment");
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
