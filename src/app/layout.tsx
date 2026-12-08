import type { Metadata, Viewport } from "next";
import { Instrument_Sans, JetBrains_Mono } from "next/font/google";
import { connection } from "next/server";
import "./globals.css";

const ui = Instrument_Sans({ variable: "--font-ui", subsets: ["latin"], display: "swap" });
const id = JetBrains_Mono({ variable: "--font-id", subsets: ["latin"], weight: ["400", "600"], display: "swap" });

export const metadata: Metadata = {
  title: { default: "Aura Multi Hospitality", template: "%s · Aura Multi Hospitality" },
  description: "Aura Multi Hospitality — Hospital Information System",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#0b2f29" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Every page is rendered per request so it receives the request's CSP nonce
  // (and per-user data is never served from a build-time snapshot).
  await connection();
  return (
    <html lang="en" className={`${ui.variable} ${id.variable} h-full antialiased`}>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
