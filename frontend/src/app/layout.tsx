import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Umbra Tic-Tac-Toe",
  description: "A game of tic-tac-toe",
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