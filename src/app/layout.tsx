import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { ToastProvider } from "@/components/ToastProvider";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Building Billing & Collections",
  description:
    "Property-management electricity metering, maintenance billing, collections, cash book, and INR management reports.",
  applicationName: "Building Billing",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Building Billing",
  },
};

export const viewport: Viewport = {
  themeColor: "#16856B",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-[#F5F7FA] text-[#172033] font-sans selection:bg-[#16856B]/15 selection:text-[#101B2D]">
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
