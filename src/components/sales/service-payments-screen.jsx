"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { apiRequest } from "@/lib/api";
import { toast } from "@/lib/toast";
import {
  matchingServicePaymentTemplate,
  SERVICE_PAYMENT_TEMPLATES,
} from "@/lib/service-payment-templates";
import {
  Button,
  Empty,
  Field,
  Modal,
  PageHeader,
  SpaSearch,
  Table,
  inputClass,
} from "@/components/spa/ui";

const CALC_TYPES = [
  { value: "flat", label: "Flat pay" },
  { value: "price_band", label: "Sale-price bands" },
  { value: "per_unit", label: "Pay per unit" },
];

function emptyLine(calcType) {
  return {
    level_id: "",
    min_price: calcType === "price_band" ? "0" : "",
    max_price: "",
    amount: "",
  };
}

function ruleSummary(rule) {
  if (!rule) return "No pay rule yet";
  const type = CALC_TYPES.find((item) => item.value === rule.calc_type)?.label || rule.calc_type;
  const unit = rule.calc_type === "per_unit" && rule.unit_label ? ` / ${rule.unit_label}` : "";
  const payNow = rule.pay_now ? " · Pay now" : "";
  return `${type}${unit}${payNow}`;
}

export function ServicePaymentsScreen() {
  const [rows, setRows] = useState([]);
  const [levels, setLevels] = useState([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [ruleOpen, setRuleOpen] = useState(false);
  const [ruleForm, setRuleForm] = useState({
    product_code: "",
    calc_type: "flat",
    unit_label: "unit",
    pay_now: false,
    lines: [emptyLine("flat")],
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [rulesResponse, levelsResponse] = await Promise.all([
        apiRequest("/sales/service-payment-rules"),
        apiRequest("/sales/service-laborer-levels"),
      ]);
      setRows(Array.isArray(rulesResponse?.data) ? rulesResponse.data : []);
      setLevels(Array.isArray(levelsResponse?.data) ? levelsResponse.data : []);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load service payments.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return rows;
    return rows.filter((row) =>
      `${row.product_name} ${row.product_code}`.toLowerCase().includes(needle),
    );
  }, [query, rows]);

  function openRule(row) {
    const rule = row?.payment_rule;
    setRuleForm({
      product_code: row?.product_code || "",
      calc_type: rule?.calc_type || "flat",
      unit_label: rule?.unit_label || "unit",
      pay_now: Boolean(rule?.pay_now),
      lines: Array.isArray(rule?.lines) && rule.lines.length
        ? rule.lines.map((line) => ({
            level_id: line.level_id ? String(line.level_id) : "",
            min_price: line.min_price != null ? String(line.min_price) : "",
            max_price: line.max_price != null ? String(line.max_price) : "",
            amount: line.amount != null ? String(line.amount) : "",
          }))
        : [emptyLine(rule?.calc_type || "flat")],
    });
    setRuleOpen(true);
  }

  function levelIdForName(name, levelRows = levels) {
    if (!name) return "";
    const match = levelRows.find(
      (level) => String(level.name || "").toLowerCase() === String(name).toLowerCase(),
    );
    return match?.id ? String(match.id) : "";
  }

  async function ensureLevels(names) {
    let nextLevels = levels;
    for (const name of names) {
      if (!name) continue;
      if (nextLevels.some((level) => String(level.name || "").toLowerCase() === name.toLowerCase())) {
        continue;
      }
      const created = await apiRequest("/sales/service-laborer-levels", {
        method: "POST",
        body: { name },
      });
      if (created?.data) nextLevels = [...nextLevels, created.data];
    }
    setLevels(nextLevels);
    return nextLevels;
  }

  async function applyTemplate(template) {
    if (!template) return;
    setSaving(true);
    try {
      const nextLevels = await ensureLevels(
        template.lines.map((line) => line.level_name).filter(Boolean),
      );
      setRuleForm((current) => ({
        ...current,
        calc_type: template.calc_type,
        unit_label: template.unit_label || "mirror",
        pay_now: Boolean(template.pay_now),
        lines: template.lines.map((line) => ({
          level_id: levelIdForName(line.level_name, nextLevels),
          min_price: line.min_price != null ? String(line.min_price) : "",
          max_price: line.max_price != null ? String(line.max_price) : "",
          amount: String(line.amount),
        })),
      }));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not apply that pay template.");
    } finally {
      setSaving(false);
    }
  }

  async function saveRule(event) {
    event.preventDefault();
    setSaving(true);
    try {
      await apiRequest("/sales/service-payment-rules", {
        method: "POST",
        body: {
          product_code: ruleForm.product_code,
          calc_type: ruleForm.calc_type,
          unit_label: ruleForm.calc_type === "per_unit" ? ruleForm.unit_label : null,
          pay_now: Boolean(ruleForm.pay_now),
          lines: ruleForm.lines.map((line) => ({
            level_id: line.level_id ? Number(line.level_id) : null,
            min_price: ruleForm.calc_type === "price_band" ? Number(line.min_price) : null,
            max_price:
              ruleForm.calc_type === "price_band" && line.max_price !== ""
                ? Number(line.max_price)
                : null,
            amount: Number(line.amount),
          })),
        },
      });
      toast.success("Service payment saved.");
      setRuleOpen(false);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save the service payment.");
    } finally {
      setSaving(false);
    }
  }

  async function removeRule(row) {
    if (!row?.payment_rule?.id) return;
    setSaving(true);
    try {
      await apiRequest(`/sales/service-payment-rules/${row.payment_rule.id}`, { method: "DELETE" });
      toast.success("Service payment rule removed.");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not remove the payment rule.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Service payments"
        detail="Choose a service already registered in Products, then set how casuals at each level are paid."
      >
        <Button onClick={() => openRule(null)}>Set service payment</Button>
      </PageHeader>
      <SpaSearch
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Search services"
      />
      {loading ? (
        <p className="text-sm text-slate-500">Loading service payments…</p>
      ) : filtered.length === 0 ? (
        <Empty
          title="No service products yet"
          detail="Register the service in Products, then come back here to set casual pay."
        />
      ) : (
        <Table
          columns={["Service", "Selling price", "Pay rule", ""]}
          rows={filtered}
          rowKey={(row) => row.product_code}
          render={(row) => (
            <tr key={row.product_code} className="border-b border-slate-50">
              <td className="px-4 py-3">
                <p className="font-medium">{row.product_name}</p>
                <p className="text-xs text-slate-500">{row.product_code}</p>
              </td>
              <td className="px-4 py-3">{Number(row.unit_price || 0).toFixed(2)}</td>
              <td className="px-4 py-3">{ruleSummary(row.payment_rule)}</td>
              <td className="px-4 py-3 text-right">
                <div className="flex justify-end gap-2">
                  <Button variant="ghost" onClick={() => openRule(row)}>
                    {row.payment_rule ? "Edit pay" : "Set pay"}
                  </Button>
                  {row.payment_rule ? (
                    <Button variant="danger" disabled={saving} onClick={() => removeRule(row)}>
                      Remove
                    </Button>
                  ) : null}
                </div>
              </td>
            </tr>
          )}
        />
      )}

      {ruleOpen ? (
      <Modal title="Set service payment" onClose={() => setRuleOpen(false)} wide>
        <form className="space-y-3" onSubmit={saveRule}>
          <Field label="Service">
            <select
              className={inputClass}
              value={ruleForm.product_code}
              onChange={(event) => setRuleForm((current) => ({ ...current, product_code: event.target.value }))}
              required
            >
              <option value="">Choose a service</option>
              {rows.map((row) => (
                <option key={row.product_code} value={row.product_code}>
                  {row.product_name} · {Number(row.unit_price || 0).toFixed(2)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Apply a pay template">
            <select
              className={inputClass}
              defaultValue=""
              onChange={(event) => {
                const template = SERVICE_PAYMENT_TEMPLATES.find((item) => item.id === event.target.value);
                if (template) applyTemplate(template);
              }}
            >
              <option value="">Choose a template from the sticker, tint, or wrap list</option>
              {SERVICE_PAYMENT_TEMPLATES.map((template) => (
                <option key={template.id} value={template.id}>
                  {template.label}
                </option>
              ))}
            </select>
          </Field>
          {(() => {
            const selected = rows.find((row) => row.product_code === ruleForm.product_code);
            const suggested = matchingServicePaymentTemplate(selected?.product_name);
            return suggested ? (
              <Button variant="ghost" disabled={saving} onClick={() => applyTemplate(suggested)}>
                Use suggested pay: {suggested.label}
              </Button>
            ) : null;
          })()}
          <Field label="How pay is calculated">
            <select
              className={inputClass}
              value={ruleForm.calc_type}
              onChange={(event) => {
                const calcType = event.target.value;
                setRuleForm((current) => ({
                  ...current,
                  calc_type: calcType,
                  lines: current.lines.map((line) => ({
                    ...line,
                    min_price: calcType === "price_band" ? line.min_price || "0" : "",
                  })),
                }));
              }}
            >
              {CALC_TYPES.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </Field>
          {ruleForm.calc_type === "per_unit" ? (
            <Field label="Unit name">
              <input
                className={inputClass}
                value={ruleForm.unit_label}
                onChange={(event) => setRuleForm((current) => ({ ...current, unit_label: event.target.value }))}
                placeholder="mirror"
              />
            </Field>
          ) : null}
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={Boolean(ruleForm.pay_now)}
              onChange={(event) => setRuleForm((current) => ({ ...current, pay_now: event.target.checked }))}
            />
            Pay the casual immediately after this job
          </label>
          <div className="space-y-2">
            {ruleForm.lines.map((line, index) => (
              <div key={`line-${index}`} className="grid gap-2 rounded-lg border border-slate-200 p-3 sm:grid-cols-2">
                {ruleForm.calc_type === "price_band" ? (
                  <>
                    <Field label="From price">
                      <input
                        className={inputClass}
                        type="number"
                        min="0"
                        step="0.01"
                        value={line.min_price}
                        onChange={(event) =>
                          setRuleForm((current) => ({
                            ...current,
                            lines: current.lines.map((row, rowIndex) =>
                              rowIndex === index ? { ...row, min_price: event.target.value } : row,
                            ),
                          }))
                        }
                        required
                      />
                    </Field>
                    <Field label="To price (blank for and above)">
                      <input
                        className={inputClass}
                        type="number"
                        min="0"
                        step="0.01"
                        value={line.max_price}
                        onChange={(event) =>
                          setRuleForm((current) => ({
                            ...current,
                            lines: current.lines.map((row, rowIndex) =>
                              rowIndex === index ? { ...row, max_price: event.target.value } : row,
                            ),
                          }))
                        }
                      />
                    </Field>
                  </>
                ) : null}
                <Field label="Casual level">
                  <select
                    className={inputClass}
                    value={line.level_id}
                    onChange={(event) =>
                      setRuleForm((current) => ({
                        ...current,
                        lines: current.lines.map((row, rowIndex) =>
                          rowIndex === index ? { ...row, level_id: event.target.value } : row,
                        ),
                      }))
                    }
                  >
                    <option value="">Any casual / shared job pay</option>
                    {levels.filter((level) => level.is_active !== false).map((level) => (
                      <option key={level.id} value={level.id}>
                        {level.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Pay amount (KES)">
                  <input
                    className={inputClass}
                    type="number"
                    min="0"
                    step="0.01"
                    value={line.amount}
                    onChange={(event) =>
                      setRuleForm((current) => ({
                        ...current,
                        lines: current.lines.map((row, rowIndex) =>
                          rowIndex === index ? { ...row, amount: event.target.value } : row,
                        ),
                      }))
                    }
                    required
                  />
                </Field>
              </div>
            ))}
            <Button
              variant="ghost"
              onClick={() =>
                setRuleForm((current) => ({
                  ...current,
                  lines: [...current.lines, emptyLine(current.calc_type)],
                }))
              }
            >
              Add pay row
            </Button>
          </div>
          <p className="text-xs text-slate-500">
            Leave the level blank to pay one job amount, split across the casuals who did the work.
            Choose a level when Pro, Installer, or Intern earn different amounts. Quantity multiplies
            the pay, so one side or both sides follows the POS quantity. Sale-price bands use the
            selling price entered at POS. Full tint uses the same casual rates as the matching tint job.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setRuleOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              Save payment
            </Button>
          </div>
        </form>
      </Modal>
      ) : null}
    </div>
  );
}
