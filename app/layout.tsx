import { TaskRefresh } from "@/components/task-refresh";
import type { Metadata } from "next";
import "./globals.css";
import { MacSync } from "@/components/mac-reminders";
import { BalanceCheckProvider } from "@/components/balance-check-provider";

export const metadata: Metadata = {
  appleWebApp: { capable: true, title: "LoadLight", statusBarStyle: "default" },
  icons: { apple: { url: "/icons/loadlight-180.png", sizes: "180x180" } },
  title: "LoadLight — Balance Your Load, Lighten Your Mind",
  description: "AI-powered task management with mental health awareness. Know when you're doing too much.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased">
        {children}
        <BalanceCheckProvider />
        <MacSync />
        <TaskRefresh />
      </body>
    </html>
  );
}
