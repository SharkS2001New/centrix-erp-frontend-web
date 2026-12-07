"use client";

import { AuthGuard } from "@/components/auth-guard";

export default function ChangePinLayout({ children }) {
  return <AuthGuard>{children}</AuthGuard>;
}
