"use client";

import { useMemo, useState } from "react";
import {
  imeiCsvSample,
  parseImeiRows,
  readSerializedImeiExcelFile,
} from "@/lib/serialized-imei-import";
import { downloadBlob } from "@/components/catalog/catalog-import-export-shared";

export function SerializedImeiInput({
  label = "Device IMEIs",
  value,
  onChange,
  disabled = false,
}) {
  const [entry, setEntry] = useState("");
  const [fileError, setFileError] = useState("");
  const [entryError, setEntryError] = useState("");
  const parsedValue = useMemo(() => {
    try {
      return { rows: parseImeiRows(value), error: "" };
    } catch (error) {
      return {
        rows: [],
        error: error instanceof Error ? error.message : "The saved IMEI list is invalid.",
      };
    }
  }, [value]);

  function addDevice(event) {
    event.preventDefault();
    try {
      const parsedEntry = parseImeiRows(entry);
      if (parsedEntry.length !== 1) {
        throw new Error("Enter one device IMEI, then add the device.");
      }
      if (parsedValue.rows.some((row) => row.imei === parsedEntry[0].imei)) {
        throw new Error("This IMEI is already in the device list.");
      }

      onChange([...parsedValue.rows, parsedEntry[0]].map((row) => row.imei).join("\n"));
      setEntry("");
      setEntryError("");
      setFileError("");
    } catch (error) {
      setEntryError(error instanceof Error ? error.message : "Check the device IMEI.");
    }
  }

  function removeDevice(imei) {
    onChange(parsedValue.rows
      .filter((row) => row.imei !== imei)
      .map((row) => row.imei)
      .join("\n"));
    setEntryError("");
    setFileError("");
  }

  async function importFile(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    try {
      const text = await readSerializedImeiExcelFile(file);
      const rows = parseImeiRows(text);
      onChange(rows.map((row) => row.imei).join("\n"));
      setEntry("");
      setEntryError("");
      setFileError("");
    } catch (error) {
      setFileError(error instanceof Error ? error.message : "Could not read the IMEI file.");
    }
  }

  function downloadSampleCsv() {
    downloadBlob(
      new Blob([imeiCsvSample()], { type: "text/csv;charset=utf-8" }),
      "imei-import-sample.csv",
    );
  }

  return (
    <div className="space-y-2">
      <label className="block text-xs font-medium text-slate-700">{label}</label>
      <div className="flex items-start gap-2">
        <input
          type="text"
          inputMode="numeric"
          maxLength={18}
          className="min-w-0 flex-1 rounded-md border border-slate-300 px-2.5 py-2 font-mono text-sm"
          value={entry}
          onChange={(event) => {
            setEntry(event.target.value);
            setEntryError("");
            setFileError("");
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") addDevice(event);
          }}
          onPaste={(event) => {
            event.preventDefault();
            setEntryError("Enter or scan one device IMEI at a time. Use CSV / Excel for bulk import.");
          }}
          disabled={disabled}
          placeholder="Scan or enter one 15-digit IMEI"
          aria-label={`${label} — one device IMEI`}
        />
        <button
          type="button"
          disabled={disabled || !entry.trim()}
          onClick={addDevice}
          className="shrink-0 rounded-md bg-[#185FA5] px-3 py-2 text-xs font-medium text-white disabled:opacity-50"
        >
          Add device
        </button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] text-slate-500">
          {parsedValue.rows.length} device{parsedValue.rows.length === 1 ? "" : "s"} entered.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={downloadSampleCsv}
            disabled={disabled}
            className="text-xs font-medium text-slate-600 hover:underline disabled:opacity-50"
          >
            Download sample CSV
          </button>
          <label className="cursor-pointer text-xs font-medium text-[#185FA5] hover:underline">
            Import CSV / Excel
            <input
              type="file"
              accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="sr-only"
              onChange={importFile}
              disabled={disabled}
            />
          </label>
        </div>
      </div>
      <p className="text-[11px] text-slate-500">
        CSV needs an <code>IMEI</code> column and one 15-digit IMEI per row. Replace the sample value with a real device IMEI before importing.
      </p>
      {parsedValue.rows.length > 0 ? (
        <ul className="max-h-36 space-y-1 overflow-y-auto rounded-md border border-slate-200 bg-white p-2">
          {parsedValue.rows.map(({ imei }) => (
            <li key={imei} className="flex items-center justify-between gap-2 font-mono text-xs">
              <span>{imei}</span>
              <button
                type="button"
                className="text-slate-500 hover:text-red-700 disabled:opacity-50"
                onClick={() => removeDevice(imei)}
                disabled={disabled}
                aria-label={`Remove device ${imei}`}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {parsedValue.error ? <p role="alert" className="text-xs text-red-700">{parsedValue.error}</p> : null}
      {entryError ? <p role="alert" className="text-xs text-red-700">{entryError}</p> : null}
      {fileError ? <p role="alert" className="text-xs text-red-700">{fileError}</p> : null}
    </div>
  );
}
