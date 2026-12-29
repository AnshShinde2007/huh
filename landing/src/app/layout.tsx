import type { Metadata } from "next";
import "../App.css";

export const metadata: Metadata = {
  title: "huh? — Context-aware explanations",
  description: "Sign in to get your huh? extension token, use Groq credits, and view your saved search history.",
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
