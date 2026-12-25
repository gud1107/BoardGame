import type { Metadata } from "next";
import { getGameMeta } from "@/games/registry";
import { getPosterImage } from "@/constants/posterImages";
import { getPosterTagline } from "@/constants/posterTaglines";
import { SITE_NAME } from "@/lib/site/siteUrl";

/**
 * Server-side share preview for every game page (2026-12-25). The page itself
 * is a client component, so without this an invite link pasted into KakaoTalk
 * or Discord showed only the site-wide "보드게임 허브" card. Title, a one-line
 * hook and the game's in-game capture (`public/posters/<id>.webp`, 480×600)
 * now go into the card. Invite links are `/games/<id>?room=CODE`, which this
 * layout covers as-is (it ignores the query).
 */
type Params = { params: Promise<{ gameId: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { gameId } = await params;
  const game = getGameMeta(gameId);
  if (!game) return { title: `게임을 찾을 수 없어요 · ${SITE_NAME}`, robots: { index: false } };
  const players = game.players.min === game.players.max ? `${game.players.min}인` : `${game.players.min}~${game.players.max}인`;
  const description = `${getPosterTagline(game)} · ${players} · 설치 없이 폰·PC에서 바로 함께 플레이`;
  const poster = getPosterImage(game.id);
  const images = poster ? [{ url: poster, width: 480, height: 600, alt: `${game.name} 게임 화면` }] : undefined;
  const title = `${game.name} · ${SITE_NAME}`;
  return {
    title,
    description,
    alternates: { canonical: `/games/${game.id}` },
    openGraph: { type: "website", siteName: SITE_NAME, locale: "ko_KR", title, description, url: `/games/${game.id}`, images },
    twitter: { card: poster ? "summary_large_image" : "summary", title, description, images: poster ? [poster] : undefined },
  };
}

export default function GameLayout({ children }: { children: React.ReactNode }) {
  return children;
}
