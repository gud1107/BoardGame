"use client";

import ErrorScreen from "@/components/common/ErrorScreen";

/** A crash inside one game keeps the site header and offers a way back (2026-12-25). */
export default function GameError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <ErrorScreen
      error={error}
      retry={retry}
      title="게임 화면에 문제가 생겼어요"
      hint="방에 있었다면 같은 초대 링크로 다시 들어가면 이어서 할 수 있어요. 다시 시도를 먼저 눌러 보세요."
    />
  );
}
