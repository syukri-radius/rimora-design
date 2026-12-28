import React from "react";
import "./globals.css";

export const metadata = {
  title: "RIMORA v1.4 — Enterprise Multi-Agent SDLC Studio",
  description: "Next.js + @xyflow/react workflow designer for LangGraph/DeepAgents and Rust Loco/Rig backends",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="m-0 bg-slate-950 text-slate-100">{children}</body>
    </html>
  );
}
