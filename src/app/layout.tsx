import type { Metadata } from "next";
import { Geist, Geist_Mono, Noto_Serif_KR } from "next/font/google";
import "./globals.css";
import SiteHeader from "@/components/SiteHeader";
import SiteNoticeBanner from "@/components/siteNotice/SiteNoticeBanner";
import BettingSidebar from "@/components/betting/BettingSidebar";
import AnalyticsVisitTracker from "@/components/AnalyticsVisitTracker";
import PlayerStatsSync from "@/components/stats/PlayerStatsSync";
import HostedRoomControls from "@/components/lobby/HostedRoomControls";
import RoomEntryToasts from "@/components/lobby/RoomEntryToasts";
import AppUiSounds from "@/components/audio/AppUiSounds";
import { ThemeProvider, THEME_INIT_SCRIPT } from "@/contexts/ThemeContext";
import { KAKAO_INAPP_ESCAPE_SCRIPT } from "@/lib/kakaoInAppEscape";
import { SITE_NAME, SITE_URL } from "@/lib/site/siteUrl";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// Hub display serif (wordmark, lobby headings) — exposed as the `font-display`
// utility only, so the games' own `font-serif` usages keep their look.
// Korean glyphs come as unicode-range slices, so preloading is off.
const displaySerif = Noto_Serif_KR({
  variable: "--font-display-serif",
  weight: ["500", "700"],
  subsets: ["latin"],
  display: "swap",
  preload: false,
});

export const metadata: Metadata = {
  // Absolute base for share-preview images/URLs (games/[gameId]/layout.tsx).
  metadataBase: new URL(SITE_URL),
  title: SITE_NAME,
  description: "핸드폰과 데스크톱에서 함께 즐기는 보드게임 모음 + 내기 정산 시스템",
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    locale: "ko_KR",
    title: SITE_NAME,
    description: "설치 없이 폰·PC에서 친구들과 바로 하는 보드게임 100여 종",
    images: [{ url: "/posters/art/five-cucumbers.webp", width: 480, height: 640, alt: SITE_NAME }],
  },
  // Home-screen install on iOS (Android/desktop read app/manifest.ts).
  appleWebApp: { capable: true, title: "보드게임", statusBarStyle: "black" },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="ko"
      className={`${geistSans.variable} ${geistMono.variable} ${displaySerif.variable} h-full antialiased`}
    >
      <head>
        {/* Sets data-theme="light" (if that's what's saved) before hydration
            so a light-mode revisit never flashes the dark default first (and
            injects the matching <meta name="theme-color"> for mobile chrome) —
            see ThemeContext.tsx's THEME_INIT_SCRIPT doc comment. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        {/* KakaoTalk in-app browser → reopen in the default browser so its
            bottom toolbar doesn't cover games — see kakaoInAppEscape.ts. */}
        <script dangerouslySetInnerHTML={{ __html: KAKAO_INAPP_ESCAPE_SCRIPT }} />
      </head>
      <body className="flex min-h-full flex-col text-zinc-100 light:text-slate-900">
        <ThemeProvider>
          <AnalyticsVisitTracker />
          <PlayerStatsSync />
          <SiteHeader />
          <SiteNoticeBanner />
          <main className="flex-1">{children}</main>
          <BettingSidebar />
          <HostedRoomControls />
          <RoomEntryToasts />
          <AppUiSounds />
        </ThemeProvider>
      </body>
    </html>
  );
}
