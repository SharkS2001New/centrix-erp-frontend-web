"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { getStoredOrganization } from "@/lib/auth-storage";
import { useAuth } from "@/contexts/auth-context";
import { datePart, resolveSpaFeatures, stockStatus, todayISO, uid } from "@/lib/spa/format";
import { importRemoteServicePhoto, isPublicImageUrl } from "@/lib/spa/image";
import { SPA_STORAGE_KEY, createSeed, spaStorageKeyForOrg } from "@/lib/spa/seed";
import {
  createSpaWalkIn,
  deactivateSpaResource,
  fetchSpaClients,
  fetchSpaPackages,
  fetchSpaSales,
  fetchSpaWorkspace,
  mapSpaAppointment,
  mapSpaQueueEntry,
  saveSpaAppointment,
  saveSpaProfile,
  saveSpaResource,
  saveSpaStaff,
  saveSpaService,
  checkoutSpaSale,
  createSpaClient,
  createSpaPackage,
  fetchSpaAppointmentDeposits,
  receiveSpaAppointmentDeposit,
  disposeSpaAppointmentDeposit,
  updateSpaAppointmentStatus,
  updateSpaQueueEntry,
  reorderSpaQueue,
} from "@/lib/spa/api";

const SpaContext = createContext(null);
const PERSIST_DEBOUNCE_MS = 280;

function resolveStorageKey() {
  return spaStorageKeyForOrg(getStoredOrganization()?.id);
}

/** Drop heavy data-URL photos from the persisted snapshot so saves stay fast. */
function leanPersistState(state) {
  return {
    ...state,
    services: (state.services || []).map((service) => {
      const image = String(service.image || "");
      if (image.startsWith("data:")) {
        const { image: _drop, ...rest } = service;
        return rest;
      }
      return service;
    }),
  };
}

function loadState() {
  if (typeof window === "undefined") return createSeed();
  try {
    const key = resolveStorageKey();
    let raw = window.localStorage.getItem(key);
    if (!raw && key !== SPA_STORAGE_KEY) {
      raw = window.localStorage.getItem(SPA_STORAGE_KEY);
      if (raw) {
        window.localStorage.setItem(key, raw);
      }
    }
    if (!raw) return createSeed();
    const parsed = JSON.parse(raw);
    return { ...createSeed(), ...parsed, businessType: parsed.businessType ?? null };
  } catch {
    return createSeed();
  }
}

function emptySpaOperations(state) {
  return {
    ...state,
    businessType: "combined",
    services: [],
    resources: [],
    staff: [],
    rooms: [],
    chairs: [],
    appointments: [],
    walkIns: [],
    clients: [],
    sales: [],
    packages: [],
    memberships: [],
    clientNotes: [],
  };
}

function withSpaResource(state, resource) {
  const resources = state.resources.some((item) => item.id === resource.id)
    ? state.resources.map((item) => (item.id === resource.id ? resource : item))
    : [...state.resources, resource];
  const active = resources.filter((item) => item.status === "active");
  return {
    ...state,
    resources,
    rooms: active.filter((item) => item.type === "room"),
    chairs: active.filter((item) => item.type === "chair" || item.type === "station"),
  };
}

export function SpaProvider({ children }) {
  const { hasPermission } = useAuth();
  const [state, setState] = useState(() => emptySpaOperations(createSeed()));
  const [ready, setReady] = useState(false);
  const [apiError, setApiError] = useState("");
  const photoAttempts = useRef(new Set());
  const persistTimer = useRef(null);

  useEffect(() => {
    let active = true;
    const stored = loadState();
    setState(emptySpaOperations(stored));
    fetchSpaWorkspace(hasPermission)
      .then(async (workspace) => {
        if (!active) return;
        const [clients, packages, sales] = await Promise.all([
          fetchSpaClients().catch(() => []),
          fetchSpaPackages().catch(() => []),
          fetchSpaSales().catch(() => []),
        ]);
        if (!active) return;
        setState((current) => ({ ...current, ...workspace, clients, packages, sales }));
        setApiError("");
      })
      .catch((error) => {
        if (!active) return;
        setState((current) => emptySpaOperations(current));
        setApiError(error instanceof Error ? error.message : "Unable to load Spa operations.");
      })
      .finally(() => {
        if (active) setReady(true);
      });
    return () => {
      active = false;
    };
  }, [hasPermission]);

  useEffect(() => {
    if (!ready) return undefined;
    window.clearTimeout(persistTimer.current);
    persistTimer.current = window.setTimeout(() => {
      try {
        window.localStorage.setItem(resolveStorageKey(), JSON.stringify(leanPersistState(state)));
      } catch {
        /* A photo that does not fit stays in this session only. */
      }
    }, PERSIST_DEBOUNCE_MS);
    return () => window.clearTimeout(persistTimer.current);
  }, [ready, state]);

  useEffect(() => {
    if (!ready) return undefined;
    const pending = state.services.filter((item) => {
      const url = String(item.imageUrl || "").trim();
      return isPublicImageUrl(url) && item.imageFromUrl !== url && !photoAttempts.current.has(`${item.id}:${url}`);
    });
    if (pending.length === 0) return undefined;
    let cancelled = false;
    pending.forEach((service) => {
      const url = String(service.imageUrl).trim();
      photoAttempts.current.add(`${service.id}:${url}`);
      importRemoteServicePhoto(url)
        .then((image) => {
          if (cancelled) return;
          setState((current) => ({
            ...current,
            services: current.services.map((row) =>
              row.id === service.id && String(row.imageUrl || "").trim() === url
                ? { ...row, image, imageFromUrl: url }
                : row,
            ),
          }));
        })
        .catch(() => {});
    });
    return () => {
      cancelled = true;
      pending.forEach((service) => {
        photoAttempts.current.delete(`${service.id}:${String(service.imageUrl).trim()}`);
      });
    };
  }, [ready, state.services]);

  const api = useMemo(() => {
    function patch(partial) {
      setState((current) => ({ ...current, ...partial }));
    }

    return {
      ...state,
      ready,
      apiError,
      features: resolveSpaFeatures(state.businessTypes?.length ? state.businessTypes : state.businessType, state.featureOverrides),
      resetDemo() {
        const next = createSeed();
        next.businessType = "combined";
        setState(next);
      },
      saveFeatures(featureOverrides) {
        patch({ featureOverrides });
      },
      async saveBusinessTypes(businessTypes) {
        const saved = await saveSpaProfile(businessTypes);
        patch(saved);
        return saved;
      },
      setBranch(branch) {
        patch({ branch });
      },
      saveProfile(profile) {
        if (!profile.name?.trim()) return "Enter the business name.";
        patch({ profile: { ...state.profile, ...profile } });
        return null;
      },
      saveHours(hours) {
        patch({ hours });
        return null;
      },
      saveTax(taxRate) {
        patch({ taxRate: Math.min(100, Math.max(0, Number(taxRate) || 0)) });
      },
      savePayments(payments) {
        patch({ payments });
      },
      saveReceipt(receipt) {
        patch({ receipt: { ...state.receipt, ...receipt } });
      },
      addBranch(name) {
        const clean = name.trim();
        if (!clean) return "Enter a branch name.";
        if (state.branches.includes(clean)) return "That branch already exists.";
        patch({ branches: [...state.branches, clean] });
        return null;
      },
      saveUser(user) {
        if (!user.name?.trim() || !user.email?.trim()) return "Name and email are required.";
        const next = user.id
          ? state.users.map((row) => (row.id === user.id ? { ...row, ...user } : row))
          : [...state.users, { ...user, id: uid("u"), active: true }];
        patch({ users: next });
        return null;
      },
      async saveClient(client) {
        if (!client.name?.trim() || !client.phone?.trim()) return "Name and phone are required.";
        if (client.id) {
          patch({ clients: state.clients.map((row) => (row.id === client.id ? { ...row, ...client } : row)) });
          return null;
        }
        try {
          const saved = await createSpaClient(client);
          setState((current) => ({ ...current, clients: [...current.clients, saved] }));
          return null;
        } catch (error) {
          return error instanceof Error ? error.message : "Unable to save the client.";
        }
      },
      addClientNote(clientId, text) {
        if (!text.trim()) return "Write a note first.";
        patch({ clientNotes: [{ id: uid("n"), clientId, text: text.trim(), at: new Date().toISOString() }, ...state.clientNotes] });
        return null;
      },
      async saveService(service) {
        if (!service.name?.trim()) return "Enter a service name.";
        if (Number(service.price) < 0 || Number(service.duration) <= 0) return "Price and duration need valid numbers.";
        const imageUrl = isPublicImageUrl(service.imageUrl) ? String(service.imageUrl).trim() : "";
        const row = {
          ...service,
          price: Number(service.price) || 0,
          duration: Number(service.duration) || 30,
          commission: Number(service.commission) || 0,
          staffIds: service.staffIds || [],
          active: service.active !== false,
          combo: Boolean(service.combo),
          imageUrl,
        };
        try {
          const saved = await saveSpaService(row);
          setState((current) => ({
            ...current,
            services: service.id
              ? current.services.map((item) => (item.id === saved.id ? { ...item, ...saved } : item))
              : [...current.services, saved],
          }));
          return null;
        } catch (error) {
          return error instanceof Error ? error.message : "Unable to save the service.";
        }
      },
      async saveStaff(person) {
        if (!person.name?.trim()) return "Enter the staff name.";
        try {
          const saved = await saveSpaStaff(person);
          setState((current) => ({
            ...current,
            staff: person.id
              ? current.staff.map((item) => (item.id === saved.id ? { ...item, ...saved } : item))
              : [...current.staff, saved],
          }));
          return null;
        } catch (error) {
          return error instanceof Error ? error.message : "Unable to save the staff member.";
        }
      },
      async saveRoom(room) {
        const name = String(room.name || "").trim();
        if (!name) return "Enter the room name.";
        try {
          const saved = await saveSpaResource({
            id: room.id,
            name,
            type: "room",
            description: String(room.kind || "").trim(),
            status: "active",
          });
          setState((current) => withSpaResource(current, saved));
          return null;
        } catch (error) {
          return error instanceof Error ? error.message : "Unable to save the room.";
        }
      },
      async removeRoom(id) {
        try {
          const saved = await deactivateSpaResource(id);
          setState((current) => withSpaResource(current, saved));
          return null;
        } catch (error) {
          return error instanceof Error ? error.message : "Unable to deactivate the room.";
        }
      },
      async saveChair(chair) {
        const name = String(chair.name || "").trim();
        if (!name) return "Enter the chair name.";
        try {
          const saved = await saveSpaResource({
            id: chair.id,
            name,
            type: "chair",
            description: "",
            status: "active",
          });
          setState((current) => withSpaResource(current, saved));
          return null;
        } catch (error) {
          return error instanceof Error ? error.message : "Unable to save the chair.";
        }
      },
      async removeChair(id) {
        try {
          const saved = await deactivateSpaResource(id);
          setState((current) => withSpaResource(current, saved));
          return null;
        } catch (error) {
          return error instanceof Error ? error.message : "Unable to deactivate the chair.";
        }
      },
      saveMembership(membership) {
        if (!membership.clientId) return "Choose a client.";
        if (!membership.name?.trim()) return "Enter the membership name.";
        if (!membership.expires) return "Choose an expiry date.";
        const row = { ...membership, name: membership.name.trim() };
        patch({
          memberships: membership.id
            ? state.memberships.map((item) => (item.id === membership.id ? { ...item, ...row } : item))
            : [...state.memberships, { ...row, id: uid("mb") }],
        });
        return null;
      },
      removeMembership(id) {
        patch({ memberships: state.memberships.filter((item) => item.id !== id) });
      },
      async savePackage(item) {
        if (!item.clientId) return "Choose a client.";
        if (!item.name?.trim()) return "Enter the package name.";
        const total = Number(item.total);
        if (!Number.isInteger(total) || total < 1) return "Enter at least one session.";
        try {
          const saved = await createSpaPackage({ ...item, name: item.name.trim(), total });
          setState((current) => ({ ...current, packages: [saved, ...current.packages] }));
          return null;
        } catch (error) {
          return error instanceof Error ? error.message : "Unable to issue the package.";
        }
      },
      usePackage(id) {
        const item = state.packages.find((current) => current.id === id);
        if (!item || Number(item.remaining) < 1) return "No sessions remain in this package.";
        patch({
          packages: state.packages.map((current) =>
            current.id === id ? { ...current, remaining: current.remaining - 1 } : current,
          ),
        });
        return null;
      },
      setAttendance(staffId, status) {
        const date = todayISO();
        const existing = state.attendance.find((row) => row.staffId === staffId && row.date === date);
        patch({
          attendance: existing
            ? state.attendance.map((row) => (row.id === existing.id ? { ...row, status } : row))
            : [...state.attendance, { id: uid("att"), staffId, date, status }],
        });
      },
      async saveAppointment(draft) {
        if (!draft.customerName?.trim()) return "Enter the client name.";
        if (!draft.serviceId) return "Choose a service.";
        if (!draft.start) return "Choose a date and time.";
        try {
          const saved = await saveSpaAppointment(draft);
          const resourceTypes = Object.fromEntries(
            state.resources.map((resource) => [resource.id, resource.type]),
          );
          const row = mapSpaAppointment(saved, resourceTypes);
          setState((current) => ({
            ...current,
            appointments: draft.id
              ? current.appointments.map((item) => (item.id === row.id ? row : item))
              : [...current.appointments, row],
          }));
          return null;
        } catch (error) {
          return error instanceof Error ? error.message : "Unable to save the appointment.";
        }
      },
      async setAppointmentStatus(id, status) {
        try {
          const saved = await updateSpaAppointmentStatus(id, status);
          const resourceTypes = Object.fromEntries(
            state.resources.map((resource) => [resource.id, resource.type]),
          );
          const row = mapSpaAppointment(saved, resourceTypes);
          const queueEntry = saved.queue_entry ? mapSpaQueueEntry(saved.queue_entry) : null;
          setState((current) => ({
            ...current,
            appointments: current.appointments.map((item) => (item.id === row.id ? row : item)),
            walkIns: queueEntry
              ? ["waiting", "serving"].includes(queueEntry.status)
                ? current.walkIns.some((item) => item.id === queueEntry.id)
                  ? current.walkIns.map((item) => item.id === queueEntry.id ? queueEntry : item)
                  : [...current.walkIns, queueEntry]
                : current.walkIns.filter((item) => item.id !== queueEntry.id)
              : current.walkIns,
          }));
          return null;
        } catch (error) {
          return error instanceof Error ? error.message : "Unable to update the appointment.";
        }
      },
      async fetchAppointmentDeposits(id) {
        try {
          return await fetchSpaAppointmentDeposits(id);
        } catch (error) {
          return { error: error instanceof Error ? error.message : "Unable to load deposit details." };
        }
      },
      async receiveAppointmentDeposit(id, payment) {
        try {
          const summary = await receiveSpaAppointmentDeposit(id, payment);
          setState((current) => ({
            ...current,
            appointments: current.appointments.map((item) => item.id === String(id)
              ? {
                  ...item,
                  depositRequiredAmount: Number(summary.required_amount) || 0,
                  depositReceivedAmount: Number(summary.received_amount) || 0,
                  depositAppliedAmount: Number(summary.applied_amount) || 0,
                  depositAvailableAmount: Number(summary.available_amount) || 0,
                  depositStatus: summary.status || "unpaid",
                  status: item.status === "booked" ? "confirmed" : item.status,
                }
              : item),
          }));
          return null;
        } catch (error) {
          return error instanceof Error ? error.message : "Unable to record the deposit.";
        }
      },
      async disposeAppointmentDeposit(id, disposition) {
        try {
          const summary = await disposeSpaAppointmentDeposit(id, disposition);
          setState((current) => ({
            ...current,
            appointments: current.appointments.map((item) => item.id === String(id)
              ? {
                  ...item,
                  depositAppliedAmount: Number(summary.applied_amount) || 0,
                  depositAvailableAmount: Number(summary.available_amount) || 0,
                  depositStatus: summary.status || "unpaid",
                }
              : item),
          }));
          return null;
        } catch (error) {
          return error instanceof Error ? error.message : "Unable to record the deposit decision.";
        }
      },
      async addWalkIn(draft) {
        if (!draft.name?.trim()) return "Enter the guest name.";
        try {
          const saved = await createSpaWalkIn(draft);
          setState((current) => ({
            ...current,
            walkIns: [...current.walkIns, mapSpaQueueEntry(saved)],
          }));
          return null;
        } catch (error) {
          return error instanceof Error ? error.message : "Unable to add the walk-in.";
        }
      },
      async seatWalkIn(id, staffId, chairId) {
        const guest = state.walkIns.find((item) => item.id === id);
        if (!guest) return "That walk-in is no longer in the queue.";
        if (!staffId) return "Assign a barber or therapist.";
        try {
          await updateSpaQueueEntry(id, { staffId, resourceId: chairId || null });
          const saved = await updateSpaQueueEntry(id, { status: "serving" });
          const row = mapSpaQueueEntry(saved);
          setState((current) => ({
            ...current,
            walkIns: current.walkIns.map((item) => (item.id === row.id ? row : item)),
            appointments: row.appointmentId && saved.appointment_status
              ? current.appointments.map((item) => item.id === row.appointmentId
                ? { ...item, status: saved.appointment_status }
                : item)
              : current.appointments,
          }));
          return null;
        } catch (error) {
          return error instanceof Error ? error.message : "Unable to seat the walk-in.";
        }
      },
      async reorderWalkIns(order) {
        try {
          const reordered = (await reorderSpaQueue(order)).map(mapSpaQueueEntry);
          const reorderedIds = new Set(reordered.map((item) => item.id));
          setState((current) => ({
            ...current,
            walkIns: [
              ...reordered,
              ...current.walkIns.filter((item) => !reorderedIds.has(item.id)),
            ],
          }));
          return null;
        } catch (error) {
          return error instanceof Error ? error.message : "Unable to reorder the queue.";
        }
      },
      saveProduct(product) {
        if (!product.name?.trim() || !product.sku?.trim()) return "SKU and product name are required.";
        const row = {
          ...product,
          cost: Number(product.cost) || 0,
          price: Number(product.price) || 0,
          qty: Number(product.qty) || 0,
          reorder: Number(product.reorder) || 0,
        };
        patch({
          products: product.id
            ? state.products.map((item) => (item.id === product.id ? { ...item, ...row } : item))
            : [...state.products, { ...row, id: uid("p") }],
        });
        return null;
      },
      stockIn(productId, qty, supplierId, note) {
        const amount = Number(qty);
        if (!productId || amount <= 0) return "Choose a product and a quantity above zero.";
        patch({
          products: state.products.map((item) => (item.id === productId ? { ...item, qty: item.qty + amount, supplierId: supplierId || item.supplierId } : item)),
          movements: [{ id: uid("m"), productId, type: "in", qty: amount, note: note || "Stock in", at: new Date().toISOString(), supplierId: supplierId || "" }, ...state.movements],
        });
        return null;
      },
      adjustStock(productId, qty, note) {
        const amount = Number(qty);
        if (!productId || Number.isNaN(amount) || amount === 0) return "Enter a non-zero adjustment.";
        const product = state.products.find((item) => item.id === productId);
        if (!product || product.qty + amount < 0) return "Stock cannot go below zero.";
        patch({
          products: state.products.map((item) => (item.id === productId ? { ...item, qty: item.qty + amount } : item)),
          movements: [{ id: uid("m"), productId, type: "adjust", qty: amount, note: note || "Adjustment", at: new Date().toISOString(), supplierId: "" }, ...state.movements],
        });
        return null;
      },
      saveSupplier(supplier) {
        if (!supplier.name?.trim()) return "Enter the supplier name.";
        patch({
          suppliers: supplier.id
            ? state.suppliers.map((item) => (item.id === supplier.id ? { ...item, ...supplier } : item))
            : [...state.suppliers, { ...supplier, id: uid("sup") }],
        });
        return null;
      },
      saveExpense(expense) {
        if (!expense.category?.trim() || Number(expense.amount) <= 0) return "Category and amount are required.";
        if (!expense.date) return "Choose a date.";
        const row = { ...expense, amount: Number(expense.amount), status: expense.status || "pending" };
        patch({
          expenses: expense.id
            ? state.expenses.map((item) => (item.id === expense.id ? { ...item, ...row } : item))
            : [...state.expenses, { ...row, id: uid("e") }],
        });
        return null;
      },
      setExpenseStatus(id, status) {
        patch({ expenses: state.expenses.map((item) => (item.id === id ? { ...item, status } : item)) });
      },
      holdSale(sale) {
        patch({ holds: [...state.holds, { ...sale, id: uid("hold"), status: "held", at: new Date().toISOString() }] });
      },
      removeHold(id) {
        patch({ holds: state.holds.filter((item) => item.id !== id) });
      },
      async completeSale(sale) {
        const lines = sale.lines || [];
        if (lines.length === 0) return "Add a service or a product first.";
        const total = Number(sale.total) || 0;
        const paid = (sale.payment?.parts || []).reduce((sum, part) => sum + (Number(part.amount) || 0), 0);
        if (Math.round(paid) !== Math.round(total)) return "The payment amounts must equal the total. Nothing has been charged.";
        const client = state.clients.find((row) => row.id === sale.clientId);
        try {
          const completed = await checkoutSpaSale({
            lines: lines.map((line) => ({
              product_code: line.kind === "product" ? String(line.refId) : `svc-${line.refId}`,
              quantity: Number(line.qty) || 1,
              unit_price: Number(line.price) || 0,
            })),
            discount: Number(sale.discount) || 0,
            tip: Number(sale.tip) || 0,
            staff_id: sale.staffId ? Number(sale.staffId) : null,
            customer_num: sale.clientId ? Number(sale.clientId) : null,
            customer_name: client?.name || sale.customerName || "",
            customer_phone: client?.phone || sale.customerPhone || "",
            appointment_id: sale.appointmentId ? Number(sale.appointmentId) : null,
            queue_id: sale.queueId ? Number(sale.queueId) : null,
            package_id: sale.packageId ? Number(sale.packageId) : null,
            payments: (sale.payment?.parts || []).map((part) => ({
              method: part.method,
              amount: Number(part.amount) || 0,
            })),
          });
          const recorded = {
            ...sale,
            ...completed,
            status: "completed",
            at: completed.at || new Date().toISOString(),
          };
          setState((current) => ({
            ...current,
            sales: [recorded, ...current.sales],
            packages: sale.packageId
              ? current.packages.map((item) => item.id === sale.packageId
                ? { ...item, remaining: Math.max(0, Number(item.remaining) - 1) }
                : item)
              : current.packages,
            holds: current.holds.filter((item) => item.id !== sale.holdId),
            appointments: sale.appointmentId
              ? current.appointments.map((item) => item.id === sale.appointmentId ? { ...item, status: "completed" } : item)
              : current.appointments,
            walkIns: sale.queueId || sale.appointmentId
              ? current.walkIns.map((item) => item.id === sale.queueId
                || (sale.appointmentId && item.appointmentId === sale.appointmentId)
                ? { ...item, status: "completed" }
                : item)
              : current.walkIns,
          }));
          return recorded;
        } catch (error) {
          return error instanceof Error ? error.message : "The sale could not be saved.";
        }
      },
      appointmentForCheckout(id) {
        return state.appointments.find((item) => item.id === id) || null;
      },
      lowStock() {
        return state.products.filter((item) => stockStatus(item) !== "In stock");
      },
      salesOn(iso) {
        return state.sales.filter((sale) => sale.status === "completed" && datePart(sale.at) === iso);
      },
    };
  }, [apiError, ready, state]);

  return <SpaContext.Provider value={api}>{children}</SpaContext.Provider>;
}

export function useSpa() {
  const value = useContext(SpaContext);
  if (!value) throw new Error("useSpa must be used inside SpaProvider");
  return value;
}
