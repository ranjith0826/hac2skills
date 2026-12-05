import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "PauseKYC — Check Bank & KYC Messages Before You Act",
  description:
    "Calm, fast check for urgent bank or KYC SMS and WhatsApp messages. Spot scam hooks before sharing an OTP, PIN, or clicking a link.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
