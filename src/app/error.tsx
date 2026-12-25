"use client";

import ErrorScreen from "@/components/common/ErrorScreen";

export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <ErrorScreen
      error={error}
      retry={retry}
      title="화면을 불러오다 문제가 생겼어요"
      hint="잠시 후 다시 시도해 주세요. 계속되면 버그 신고를 남겨 주시면 빠르게 고칠게요."
    />
  );
}
