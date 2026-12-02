import type { MetadataRoute } from "next";

/**
 * Installable web app (2026-12-02): "홈 화면에 추가" / desktop "앱 설치" opens
 * the hub in its own window with no browser address bar — together with the
 * menu sounds (AppUiSounds.tsx) this is what makes it feel like an app.
 * Icons are generated PNGs in public/app-icons/.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "보드게임 허브",
    short_name: "보드게임",
    description: "핸드폰과 데스크톱에서 함께 즐기는 보드게임 모음",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#0b0b12",
    theme_color: "#0b0b12",
    lang: "ko",
    icons: [
      { src: "/app-icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/app-icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/app-icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
