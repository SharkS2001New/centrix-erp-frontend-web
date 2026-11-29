import { saleLineProductLabel } from "@/lib/sale-line-items";

export function SaleLineProductName({ line, productByCode }) {
  const label = saleLineProductLabel(line, productByCode);
  const displayName = line?._mixture_summary
    ? label.replace(/^Mixture:\s*/i, "")
    : label;
  const serialUnit = line?.serial_unit ?? line?.serialUnit ?? null;
  const imei = String(serialUnit?.imei ?? line?.imei ?? "").trim();
  const imei2 = String(
    serialUnit?.imei_2 ?? serialUnit?.imei2 ?? line?.imei_2 ?? "",
  ).trim();

  return (
    <span>
      {line?._mixture_summary ? (
        <span className="relative -top-px mr-1 inline-block rounded bg-red-600 px-1.5 py-0.5 align-middle text-[9px] font-bold uppercase tracking-wide text-white">
          Mixture
        </span>
      ) : null}
      {displayName}
      {!line?._mixture_summary && (imei || imei2) ? (
        <>
          <br />
          <span className="text-xs font-normal text-slate-500">
            {imei ? `IMEI: ${imei}` : ""}
            {imei && imei2 ? " · " : ""}
            {imei2 ? `IMEI 2: ${imei2}` : ""}
          </span>
        </>
      ) : null}
    </span>
  );
}
