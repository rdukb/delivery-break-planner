import type { Metadata } from "next";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Delivery Break Planner | Smart Break Insertion with Overture Maps",
  description:
    "Plan one break stop across a fixed multi-stop courier itinerary using real Overture Maps Places data and OSRM driving detours.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="bg-slate-50 text-slate-900 font-sans antialiased selection:bg-blue-100 selection:text-blue-900">
        {children}
        <Analytics />
      </body>
    </html>
  );
}
