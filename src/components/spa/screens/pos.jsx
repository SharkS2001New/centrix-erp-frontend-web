"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "@/lib/toast";
import { ksh } from "@/lib/spa/format";
import { useSpa } from "@/lib/spa/store";
import { ServiceReceiptDialog } from "@/components/service-receipt-dialog";
import { buildSpaSaleReceipt } from "@/lib/service-receipt";
import { useAuth } from "@/contexts/auth-context";
import { apiRequest } from "@/lib/api";
import { Field, SpaSearch, SpaSelect, inputClass } from "@/components/spa/ui";

export function PosScreen() {
  const spa = useSpa();
  const { organization } = useAuth();
  const params = useSearchParams();
  const appointmentParam = params.get("appointment") || "";
  const queueParam = params.get("queue") || "";
  const packageParam = params.get("package") || "";
  const clientParam = params.get("client") || "";
  const hydratedAppointment = useRef("");
  const hydratedQueue = useRef("");
  const hydratedPackage = useRef("");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");
  const [lines, setLines] = useState([]);
  const [clientId, setClientId] = useState("");
  const [packageId, setPackageId] = useState("");
  const [staffId, setStaffId] = useState(spa.staff[0]?.id || "");
  const [appointmentId, setAppointmentId] = useState("");
  const [queueId, setQueueId] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [discount, setDiscount] = useState(0);
  const [tip, setTip] = useState(0);
  const [method, setMethod] = useState("cash");
  const [parts, setParts] = useState({ cash: 0, mpesa: 0, card: 0 });
  const [receipt, setReceipt] = useState(null);
  const [paper, setPaper] = useState("a4");
  const [cartOpen, setCartOpen] = useState(false);
  const [kind, setKind] = useState("service");
  const [shopProducts, setShopProducts] = useState([]);

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams({ for_pos: "1", per_page: "200", fields: "lean" });
    apiRequest(`/products?${params}`)
      .then((payload) => {
        const rows = Array.isArray(payload?.data) ? payload.data : [];
        if (cancelled) return;
        setShopProducts(rows
          .map((row) => ({
            id: String(row.product_code || row.code || row.id || ""),
            name: row.name || row.product_name || "Product",
            category: row.subcategory_name || row.category_name || "Product",
            price: Number(row.unit_price ?? row.price ?? row.selling_price) || 0,
          }))
          .filter((item) => item.id && item.id !== "spa-tip" && !item.id.startsWith("svc-")));
      })
      .catch(() => {
        if (!cancelled) setShopProducts([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!appointmentParam || hydratedAppointment.current === appointmentParam) return;
    const booking = spa.appointmentForCheckout?.(appointmentParam) || spa.appointments.find((item) => item.id === appointmentParam);
    if (!booking) return;
    hydratedAppointment.current = appointmentParam;
    const service = spa.services.find((item) => item.id === booking.serviceId);
    setAppointmentId(booking.id);
    setClientId(booking.clientId || "");
    setCustomerName(booking.customerName || "");
    setCustomerPhone(booking.customerPhone || "");
    setStaffId(booking.staffId || spa.staff[0]?.id || "");
    if (service) {
      setLines([
        {
          name: service.name,
          qty: 1,
          price: service.price,
          cost: 0,
          kind: "service",
          refId: service.id,
          staffId: booking.staffId || "",
        },
      ]);
      setCartOpen(true);
    }
    if (booking.status === "booked" || booking.status === "checked_in") {
      void spa.setAppointmentStatus(booking.id, "in_progress").then((error) => {
        if (error) toast.error(error);
      });
    }
  }, [appointmentParam, spa]);

  useEffect(() => {
    if (!queueParam || hydratedQueue.current === queueParam) return;
    const guest = spa.walkIns.find((item) => item.id === queueParam);
    if (!guest) return;
    hydratedQueue.current = queueParam;
    setQueueId(guest.id);
    setCustomerName(guest.name || "");
    setCustomerPhone(guest.phone || "");
    setStaffId(guest.staffId || spa.staff[0]?.id || "");
    const linkedClient = guest.clientId
      ? spa.clients.find((item) => item.id === guest.clientId)
      : null;
    const matchingClient = linkedClient || spa.clients.find(
      (item) => item.phone && item.phone === guest.phone,
    );
    if (matchingClient) setClientId(matchingClient.id);
    const service = spa.services.find((item) => item.id === guest.serviceId);
    if (service) {
      setLines([{
        name: service.name,
        qty: 1,
        price: service.price,
        cost: 0,
        kind: "service",
        refId: service.id,
        staffId: guest.staffId || "",
      }]);
      setCartOpen(true);
    }
  }, [queueParam, spa]);

  useEffect(() => {
    if (packageParam && hydratedPackage.current !== packageParam) {
      const selectedPackage = spa.packages.find((item) => item.id === packageParam);
      if (selectedPackage) {
        setClientId(selectedPackage.clientId);
        setPackageId(selectedPackage.id);
        hydratedPackage.current = packageParam;
        return;
      }
    }
    if (!packageParam && clientParam && hydratedPackage.current !== clientParam) {
      setClientId(clientParam);
      hydratedPackage.current = clientParam;
    }
  }, [clientParam, packageParam, spa.packages]);

  const categories = ["All", ...new Set(spa.services.map((item) => item.category))];
  const catalog = useMemo(() => {
    const q = query.trim().toLowerCase();
    const services = spa.services.filter((item) => item.active && (category === "All" || item.category === category) && (!q || item.name.toLowerCase().includes(q)));
    const products = shopProducts.filter((item) => !q || item.name.toLowerCase().includes(q) || item.category.toLowerCase().includes(q) || item.id.toLowerCase().includes(q));
    return { services, products };
  }, [category, query, shopProducts, spa.services]);

  const packageServiceLines = lines.filter((line) => line.kind === "service");
  const packageEligible = packageServiceLines.length === 1 && Number(packageServiceLines[0].qty) === 1;
  const subtotal = lines.reduce(
    (sum, line) => sum + (packageId && packageEligible && line.kind === "service" ? 0 : line.price) * line.qty,
    0,
  );
  const discountAmount = Math.min(subtotal, Math.max(0, Number(discount) || 0));
  const taxable = Math.max(0, subtotal - discountAmount);
  const tax = Math.round(taxable * (Number(spa.taxRate) || 0) / 100);
  const tipAmount = Math.max(0, Number(tip) || 0);
  const total = taxable + tax + tipAmount;
  const clientPackages = spa.packages.filter(
    (item) => item.clientId === clientId && Number(item.remaining) > 0,
  );

  function addLine(item, kind) {
    setLines((current) => {
      const existing = current.find((line) => line.refId === item.id && line.kind === kind);
      if (existing) return current.map((line) => line === existing ? { ...line, qty: line.qty + 1 } : line);
      return [...current, { name: item.name, qty: 1, price: item.price, cost: item.cost || 0, kind, refId: item.id, staffId }];
    });
  }

  function paymentParts(nextMethod) {
    if (total <= 0) return [];
    if (nextMethod === "split") {
      return ["cash", "mpesa", "card"].filter((key) => Number(parts[key]) > 0).map((key) => ({ method: key, amount: Number(parts[key]) || 0 }));
    }
    return [{ method: nextMethod, amount: total }];
  }

  async function complete(nextMethod) {
    if (lines.length === 0) {
      toast.error("Add a service or a product first.");
      return false;
    }
    if (packageId && !packageEligible) {
      toast.error("A package session can cover one service with quantity one.");
      return false;
    }
    if (nextMethod === "split" && method !== "split") {
      setMethod("split");
      return false;
    }
    const result = await spa.completeSale({
      clientId,
      packageId: packageId || undefined,
      staffId,
      appointmentId: appointmentId || undefined,
      queueId: queueId || undefined,
      customerName,
      customerPhone,
      lines,
      discount: discountAmount,
      tip: tipAmount,
      taxRate: spa.taxRate,
      tax,
      total,
      payment: { method: nextMethod, parts: paymentParts(nextMethod), reference: "" },
      status: "completed",
    });
    if (typeof result === "string") {
      toast.error(result);
      return false;
    }
    toast.success(`Sale ${result.number} is paid.`);
    setReceipt(result);
    setLines([]);
    setDiscount(0);
    setTip(0);
    setMethod("cash");
    setParts({ cash: 0, mpesa: 0, card: 0 });
    setAppointmentId("");
    setQueueId("");
    setPackageId("");
    return true;
  }

  const chips = ["All", ...categories.filter((item) => item !== "All" && item !== "Products")].filter((item, index, list) => list.indexOf(item) === index);
  const serviceCards = catalog.services.filter((item) => !item.combo || spa.features.combos);

  return (
    <div className="flex flex-col overflow-hidden rounded-2xl border border-[var(--theme-border)] bg-[var(--theme-surface)] lg:h-[calc(100dvh-8rem)] lg:flex-row">
      <section className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="shrink-0 space-y-3 border-b border-[var(--theme-border)]/80 px-3 py-3 sm:px-4">
          <div>
            <h1 className="theme-heading text-lg font-semibold">POS/SALE</h1>
            <p className="theme-subtext text-xs">Sell the service and the product on the same ticket. Nails with the set, hair with the treatment.</p>
          </div>
          <div className="hotel-pos-chip-scroll flex items-center gap-2 overflow-x-auto pb-1" role="toolbar" aria-label="Service categories">
            {chips.map((item) => (
              <button
                key={item}
                type="button"
                aria-pressed={category === item}
                className={`hotel-pos-chip shrink-0${category === item ? " hotel-pos-chip-active" : ""}`}
                onClick={() => setCategory(item)}
              >
                {item}
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <button type="button" aria-pressed={kind === "service"} className={`hotel-pos-chip${kind === "service" ? " hotel-pos-chip-active" : ""}`} onClick={() => setKind("service")}>Services</button>
            <button type="button" aria-pressed={kind === "product"} className={`hotel-pos-chip${kind === "product" ? " hotel-pos-chip-active" : ""}`} onClick={() => setKind("product")}>Products</button>
          </div>
          <SpaSearch className="w-full min-w-0" placeholder={kind === "product" ? "Search products" : "Search services"} value={query} onChange={(event) => setQuery(event.target.value)} />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-3 pb-24 sm:p-4 sm:pb-24 lg:pb-4">
          {((kind === "product" ? catalog.products : serviceCards).length === 0) ? (
            <p className="hotel-pos-empty-ticket theme-subtext rounded-2xl px-4 py-10 text-center text-sm">
              {kind === "product" ? "No products match this search. Add nails, hair and other shop products in the product list." : "Nothing matches this search."}
            </p>
          ) : (
            <ul className="divide-y divide-[var(--theme-border)] overflow-hidden rounded-2xl border border-[var(--theme-border)] bg-[var(--theme-surface)]">
              {(kind === "product" ? catalog.products : serviceCards).map((item) => (
                <li key={`${kind}-${item.id}`}>
                  <button
                    type="button"
                    className="flex w-full items-center justify-between gap-3 px-3 py-3 text-left hover:bg-[var(--theme-surface-muted)]"
                    onClick={() => addLine(item, kind)}
                  >
                    <span className="min-w-0">
                      <span className="theme-heading block truncate text-sm font-semibold">{item.name}</span>
                      <span className="theme-subtext block text-xs">{kind === "product" ? `Product · ${item.category}` : `${item.category} · ${item.duration} min`}</span>
                    </span>
                    <span className="shrink-0 text-sm font-semibold tabular-nums">{ksh(item.price)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {cartOpen ? <button type="button" className="fixed inset-0 z-40 bg-black/40 lg:hidden" aria-label="Close ticket" onClick={() => setCartOpen(false)} /> : null}
      <button type="button" className="hotel-pos-primary-cta fixed inset-x-3 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-30 flex items-center justify-between rounded-2xl px-4 py-3 text-sm font-semibold md:bottom-4 lg:hidden" onClick={() => setCartOpen(true)}>
        <span>Ticket · {lines.length}</span>
        <span className="tabular-nums">{ksh(total)}</span>
      </button>

      <aside className={`hotel-pos-check-pane flex w-full flex-col lg:w-[24rem] lg:shrink-0 max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-50 max-lg:max-h-[min(88dvh,42rem)] max-lg:rounded-t-2xl max-lg:pb-[calc(1rem+env(safe-area-inset-bottom))] ${cartOpen ? "" : "max-lg:hidden"}`}>
        <div className="flex items-center justify-between border-b border-[var(--theme-border)] px-4 py-3">
          <div>
            <h2 className="theme-heading text-sm font-semibold">Ticket</h2>
            <p className="theme-subtext text-xs">
              {appointmentId
                ? "From appointment — finish payment to complete the booking"
                : lines.length === 0
                  ? "Tap a service to start"
                  : `${lines.length} item${lines.length === 1 ? "" : "s"}`}
            </p>
          </div>
          <button type="button" className="text-sm font-medium text-[var(--theme-accent-text)] lg:hidden" onClick={() => setCartOpen(false)}>Close</button>
        </div>
        {appointmentId ? (
          <div className="border-b border-emerald-100 bg-emerald-50 px-4 py-2 text-xs text-emerald-800">
            Checking out a booked service. Client and staff are prefilled from the calendar.
          </div>
        ) : null}
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 py-3 sm:px-4">
          {lines.length === 0 ? (
            <p className="hotel-pos-empty-ticket theme-subtext flex flex-1 items-center justify-center rounded-2xl px-4 py-16 text-center text-sm">The ticket is empty.</p>
          ) : (
            <ul className="space-y-2">
              {lines.map((line) => (
                <li key={`${line.kind}-${line.refId}`} className="hotel-pos-line flex items-center justify-between gap-3 rounded-xl px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="theme-heading truncate text-sm font-semibold">{line.name}</p>
                    <p className="theme-subtext text-xs tabular-nums">{ksh(line.price)}</p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button type="button" className="theme-secondary-btn flex h-9 w-9 items-center justify-center rounded-full text-lg font-bold" aria-label={`Decrease ${line.name}`} onClick={() => setLines((current) => current.flatMap((item) => item === line ? item.qty > 1 ? [{ ...item, qty: item.qty - 1 }] : [] : [item]))}>−</button>
                    <span className="min-w-[1.5rem] text-center text-sm font-semibold tabular-nums">{line.qty}</span>
                    <button type="button" className="theme-secondary-btn flex h-9 w-9 items-center justify-center rounded-full text-lg font-bold" aria-label={`Increase ${line.name}`} onClick={() => setLines((current) => current.map((item) => item === line ? { ...item, qty: item.qty + 1 } : item))}>+</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="hotel-pos-totals shrink-0 space-y-3 border-t border-[var(--theme-border)] px-4 py-3">
          <div className="grid grid-cols-2 gap-2">
            <Field label="Client">
              <SpaSelect
                value={clientId}
                onChange={(event) => {
                  const nextId = event.target.value;
                  const selectedClient = spa.clients.find((item) => item.id === nextId);
                  setClientId(nextId);
                  setCustomerName(selectedClient?.name || "");
                  setCustomerPhone(selectedClient?.phone || "");
                  setPackageId("");
                }}
                placeholder="No client"
                options={[{ value: "", label: "No client" }, ...spa.clients.map((item) => ({ value: item.id, label: item.name }))]}
              />
            </Field>
            <Field label="Staff">
              <SpaSelect value={staffId} onChange={(event) => setStaffId(event.target.value)} options={spa.staff.map((item) => ({ value: item.id, label: item.name }))} />
            </Field>
            {!clientId ? (
              <>
                <Field label="Client name">
                  <input className={inputClass} value={customerName} onChange={(event) => setCustomerName(event.target.value)} />
                </Field>
                <Field label="Client phone">
                  <input className={inputClass} type="tel" value={customerPhone} onChange={(event) => setCustomerPhone(event.target.value)} />
                </Field>
              </>
            ) : null}
            {spa.features.packages ? (
              <Field label="Package session">
                <SpaSelect
                  value={packageId}
                  disabled={!clientId || (clientPackages.length === 0 && !packageId)}
                  onChange={(event) => setPackageId(event.target.value)}
                  options={[
                    { value: "", label: packageEligible ? "No package" : "Remove package selection" },
                    ...clientPackages.map((item) => ({
                      value: item.id,
                      label: `${item.name} · ${item.remaining} left`,
                    })),
                  ]}
                />
              </Field>
            ) : null}
            <div className="col-span-2 grid grid-cols-2 gap-2">
              <Field label="Discount (KSh)">
                <input className={inputClass} type="number" min="0" value={discount} onChange={(event) => setDiscount(event.target.value)} />
              </Field>
              <Field label="Tip (KSh)">
                <input className={inputClass} type="number" min="0" value={tip} onChange={(event) => setTip(event.target.value)} />
              </Field>
            </div>
          </div>
          <div className="flex items-end justify-between gap-3">
            <div>
              <p className="theme-subtext text-[10px] font-semibold uppercase tracking-wide">Total</p>
              <p className="text-2xl font-bold tabular-nums leading-tight text-[var(--theme-accent-text)]">{ksh(total)}</p>
            </div>
            <div className="text-right text-xs">
              <p className="theme-subtext">Subtotal {ksh(subtotal)}</p>
              <p className="theme-subtext">Discount {ksh(discountAmount)}</p>
              <p className="theme-subtext">Tax {ksh(tax)}</p>
            </div>
          </div>
          {method === "split" ? (
            <div className="grid grid-cols-3 gap-2">
              {["cash", "mpesa", "card"].map((item) => (
                <Field key={item} label={item === "mpesa" ? "M-Pesa" : item.charAt(0).toUpperCase() + item.slice(1)}>
                  <input className={inputClass} type="number" min="0" aria-label={`${item} amount`} value={parts[item]} onChange={(event) => setParts((current) => ({ ...current, [item]: event.target.value }))} />
                </Field>
              ))}
            </div>
          ) : null}
          <div className="grid grid-cols-2 gap-2">
            {total <= 0 ? (
              <button
                type="button"
                disabled={lines.length === 0}
                className="col-span-2 rounded-xl bg-[#12385F] py-3 text-sm font-bold disabled:opacity-40"
                onClick={() => { void complete("cash").then((ok) => { if (ok) setCartOpen(false); }); }}
              >
                Complete package redemption
              </button>
            ) : ["cash", "mpesa", "card", "split"].map((item) => (
              <button
                key={item}
                type="button"
                disabled={lines.length === 0 || (item !== "split" && spa.payments[item] === false)}
                className={`rounded-xl py-3 text-sm font-bold uppercase tracking-wide disabled:opacity-40 ${item === "split" && method !== "split" ? "hotel-pos-secondary-cta" : "hotel-pos-primary-cta"}`}
                onClick={() => { void complete(item).then((ok) => { if (ok) setCartOpen(false); }); }}
              >
                {item === "mpesa" ? "M-Pesa" : item === "split" && method === "split" ? "Take split" : item.charAt(0).toUpperCase() + item.slice(1)}
              </button>
            ))}
          </div>
        </div>
      </aside>
      {receipt ? (
        <ServiceReceiptDialog
          receipt={buildSpaSaleReceipt(receipt, spa, organization)}
          paper={paper}
          onPaper={setPaper}
          onClose={() => setReceipt(null)}
        />
      ) : null}
    </div>
  );
}

