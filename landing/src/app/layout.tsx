import type { Metadata } from "next";
import localFont from "next/font/local";
import "../App.css";

const comicMono = localFont({
  src: [
    { path: "./fonts/comic-mono-400.woff2", weight: "400" },
    { path: "./fonts/comic-mono-700.woff2", weight: "700" },
  ],
});

export const metadata: Metadata = {
  title: "Huh? — Context-aware explanations",
  description: "Select a word on any page and get a short explanation without leaving the tab.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={comicMono.className}>
      <body>{children}</body>
    </html>
  );
}
