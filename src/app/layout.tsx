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
  title: "Neli's Story",
  description: "A personal interactive story.",
  robots: {
    index: false,
    follow: false,
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#000000",
  colorScheme: "dark",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${cormorantGaramond.variable} bg-black text-[#f5ede4] antialiased`}
    >
      <body className="min-h-screen min-h-[100svh] bg-black text-[#f5ede4] overflow-x-hidden selection:bg-[#d96b8c]/30 selection:text-[#fff6f8]">
        {children}
      </body>
    </html>
  );
}
