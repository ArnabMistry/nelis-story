import type { Metadata, Viewport } from "next";
import { Cormorant_Garamond } from "next/font/google";
import "./globals.css";

const cormorantGaramond = Cormorant_Garamond({
  variable: "--font-story-serif",
  subsets: ["latin"],
  weight: ["300", "400", "500"],
  style: ["normal", "italic"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "Strangers Until October — Neli's Story",
  description: "A personal interactive story dedicated to Neli.",
  robots: {
    index: false,
    follow: false,
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#050505",
  colorScheme: "dark",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${cormorantGaramond.variable} bg-[#050505] text-[#f5ede4] antialiased`}
    >
      <body className="min-h-story bg-[#050505] text-[#f5ede4] overflow-x-hidden selection:bg-[#b21f3b]/35 selection:text-[#f5ede4]">
        {children}
      </body>
    </html>
  );
}
