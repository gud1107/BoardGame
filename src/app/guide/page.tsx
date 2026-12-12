import GameGuide from "@/components/guide/GameGuide";

export const metadata = {
  title: "게임 도감 · 보드게임 허브",
  description: "모든 게임을 장르·인원·난이도·시간으로 찾아보고, 30초 핵심 룰과 입문 코스로 바로 시작하세요.",
};

export default function GuidePage() {
  return (
    <div className="mx-auto max-w-3xl px-3 py-6 sm:px-6 sm:py-8">
      <h1 className="mb-1 text-2xl font-bold text-white light:text-slate-900">📚 게임 도감</h1>
      <p className="mb-5 text-sm break-keep text-white/55 light:text-slate-500">
        처음 보는 게임이 많나요? 장르·인원·난이도·시간으로 골라 보고, 게임을 누르면 30초 핵심 룰이 나와요.
      </p>
      <GameGuide />
    </div>
  );
}
