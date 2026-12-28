import React from "react";

export const metadata = {
  title: "RIMORA v1.5 — Next.js Backend API Docs",
  description: "OpenAPI / Swagger UI documentation for RIMORA v1.5 Next.js Backend",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body style={{ margin: 0, padding: 0 }}>{children}</body>
    </html>
  );
}
