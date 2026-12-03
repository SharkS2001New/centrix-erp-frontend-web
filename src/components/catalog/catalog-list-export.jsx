"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { SECONDARY_BTN_CLASS } from "@/components/catalog/catalog-shared";
import { useBackgroundTasks } from "@/contexts/background-task-context";
import { queueReportExport, serializeExportMeta, buildReportExportRequest, serializeExportColumns } from "@/lib/report-export-api";
import { reportPrintedAt } from "@/lib/reports/export";
import { ImportExportIcons } from "@/components/catalog/catalog-import-export-shared";

/**
 * Export-only toolbar button for paginated list pages (CSV, PDF).
 *
 * @param {object} props
 * @param {string} props.title
 * @param {string} [props.filename]
 * @param {string} [props.apiPath]
 * @param {Array<{ key: string, label: string, align?: string }>} props.columns
 * @param {() => Record<string, unknown>} [props.getSearchParams]
 * @param {() => Promise<object[]>} [props.getInlineRows]
 * @param {number} [props.totalCount]
 * @param {boolean} [props.disabled]
 * @param {Array<{ title: string, filename?: string, apiPath?: string, columns: Array, totalCount: number, getSearchParams?: () => Record<string, unknown> }>} [props.exportOptions]
 */
export function CatalogListExport({
  title,
  filename,
  apiPath,
  columns,
  getSearchParams,
  getInlineRows,
  totalCount = 0,
  disabled = false,
  exportOptions = [],
}) {
  const [open, setOpen] = useState(false);
  const [selectedExport, setSelectedExport] = useState(null);
  const { runBackgroundTask } = useBackgroundTasks();
  const { ExportIcon } = ImportExportIcons;
  const hasExportChoices = exportOptions.length > 1;
  const activeExport = hasExportChoices ? selectedExport : exportOptions[0] ?? null;
  const activeTitle = activeExport?.title ?? title;
  const activeTotalCount = activeExport?.totalCount ?? totalCount;
  const hasRows = hasExportChoices
    ? exportOptions.some((option) => Number(option.totalCount) > 0)
    : Number(activeTotalCount) > 0;

  function runExport(format) {
    const stamp = new Date().toISOString().slice(0, 10);
    const target = activeExport;
    const exportTitle = target?.title ?? title;
    const exportFilename = target?.filename ?? filename ?? exportTitle ?? "export";
    const exportColumns = target?.columns ?? columns;
    const exportApiPath = target?.apiPath ?? apiPath;
    const exportSearchParams = target?.getSearchParams ?? getSearchParams;
    const exportInlineRows = target?.getInlineRows ?? getInlineRows;
    const exportCount = target?.totalCount ?? totalCount;
    const slug = exportFilename;
    const exportFormat = format === "pdf" ? "pdf" : "csv";
    setOpen(false);
    void runBackgroundTask(
      () => {
        if (exportInlineRows) {
          const body = buildReportExportRequest({
            format: exportFormat,
            filename: `${slug}-${stamp}`,
            title: exportTitle,
            columns: exportColumns,
            meta: {
              title: exportTitle,
              subtitle: `${exportTitle} export`,
              printedAt: reportPrintedAt(),
            },
            getRows: exportInlineRows,
          });
          return queueReportExport(body, exportInlineRows);
        }

        return queueReportExport({
          format: exportFormat,
          source: "api",
          path: exportApiPath,
          filename: `${slug}-${stamp}`,
          columns: serializeExportColumns(exportColumns),
          meta: serializeExportMeta({
            title: exportTitle,
            subtitle: `${exportTitle} export`,
            printedAt: reportPrintedAt(),
          }),
          search_params: exportSearchParams?.() ?? {},
          estimated_row_count: exportCount,
        });
      },
      {
        label: `Exporting ${exportTitle}`,
        message: "Started fetching…",
        downloadOnComplete: true,
        downloadFilename: `${slug}-${stamp}.${exportFormat === "pdf" ? "pdf" : exportFormat}`,
      },
    ).catch(() => {});
  }

  return (
    <>
      <button
        type="button"
        disabled={disabled || !hasRows}
        onClick={() => {
          setSelectedExport(null);
          setOpen(true);
        }}
        className={`${SECONDARY_BTN_CLASS} gap-2 px-3.5 py-2 disabled:opacity-50`}
      >
        <ExportIcon />
        Export
      </button>
      {open
        ? createPortal(
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
              <div className="theme-panel theme-modal w-full max-w-sm rounded-xl border p-5 shadow-xl">
                <h2 className="text-[15px] font-medium text-slate-900">
                  Export {hasExportChoices && !activeExport ? "categories or sub-categories" : activeTitle}
                </h2>
                {hasExportChoices && !activeExport ? (
                  <>
                    <p className="mt-2 text-sm text-slate-500">Choose what you want to export.</p>
                    <div className="mt-4 flex flex-col gap-2">
                      {exportOptions.map((option) => (
                        <button
                          key={option.title}
                          type="button"
                          disabled={Number(option.totalCount) === 0}
                          onClick={() => setSelectedExport(option)}
                          className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2.5 text-left text-sm text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <span>{option.title}</span>
                          <span className="text-xs text-slate-500">
                            {Number(option.totalCount).toLocaleString()} records
                          </span>
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setOpen(false)}
                        className="rounded-lg py-2 text-sm text-slate-500 hover:text-slate-700"
                      >
                        Cancel
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="mt-2 text-sm text-slate-500">
                      Export {Number(activeTotalCount).toLocaleString()} record{activeTotalCount === 1 ? "" : "s"} matching your
                      current filters.
                    </p>
                    <div className="mt-4 flex flex-col gap-2">
                      <button
                        type="button"
                        onClick={() => runExport("csv")}
                        className="rounded-lg bg-[#185FA5] py-2.5 text-sm font-medium text-white hover:bg-[#144f8a]"
                      >
                        CSV (.csv)
                      </button>
                      <button
                        type="button"
                        onClick={() => runExport("pdf")}
                        className="rounded-lg border border-slate-200 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                      >
                        PDF (print)
                      </button>
                      {hasExportChoices ? (
                        <button
                          type="button"
                          onClick={() => setSelectedExport(null)}
                          className="rounded-lg py-2 text-sm text-slate-500 hover:text-slate-700"
                        >
                          Choose different data
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => setOpen(false)}
                        className="rounded-lg py-2 text-sm text-slate-500 hover:text-slate-700"
                      >
                        Cancel
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
