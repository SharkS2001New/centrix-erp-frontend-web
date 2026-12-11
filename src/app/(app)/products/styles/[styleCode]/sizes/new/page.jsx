"use client";

import { use } from "react";
import { StyleProductForm } from "@/components/products/style-product-form";

export default function AddStyleSizePage({ params }) {
  const resolved = typeof params?.then === "function" ? use(params) : params;
  const styleCode = decodeURIComponent(resolved?.styleCode || "");
  return <StyleProductForm styleCode={styleCode} addSizeOnly />;
}
