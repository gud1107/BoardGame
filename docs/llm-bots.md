# 무료 LLM 봇 채팅 (2026-11-29)

봇이 토론 채팅에서 하는 **지목·변론 한마디**를 무료 LLM으로 자연스럽게 바꾼다. 첫 적용 게임은 라이어를 찾아라(서버 판정 대전)다. 키가 없거나 무료 한도가 바닥나면 원래 규칙 기반 문장이 그대로 나가서 **돈이 들 일이 없다**.

## 흐름

```
봇 차례(서버 판정 대전, /api/match view)
 ├─ 이 판에서 LLM을 쓸지: 처음 봇 차례가 올 때 한 번 정한다(남은 무료 한도 ≥ llmReserve일 때만 ON)
 ├─ 규칙 봇이 먼저 할 행동을 정한다(누구를 지목할지·변론할지 — 밸런스는 그대로)
 ├─ ① Groq 무료  ─ 429·오류·시간 초과면 ↓
 ├─ ② Cloudflare Workers AI 무료 ─ 같은 조건 ↓
 └─ ③ 규칙 봇 원래 문장(항상 성공)
   전체 1.6초 안에 끝나지 않으면 ③
```

- 코드: `src/lib/llm/`(providers·chain·quota), `src/lib/secureMatch/llmBots.ts`(봇 차례에 연결), `src/games/liarGame/llmChat.ts`(프롬프트·답 검사).
- 게임 정의에 `refineBotAction`과 `llmReserve`를 넣으면 다른 서버 판정 게임에도 붙일 수 있다(`SecureGameDef`).
- 한 판 안에서는 ON/OFF가 바뀌지 않는다(`MatchRecord.llm`). 판 도중에 LLM이 실패한 한 줄만 원래 문장으로 채운다.

## 숨김 정보와 프롬프트 인젝션

- LLM에는 **카테고리, 이번 라운드 공개 설명, 이번 라운드 채팅만** 보낸다. 제시어·가짜 제시어·라이어 좌석·봇이 라이어인지는 보내지 않는다. 그래서 외부 업체 로그에 비밀이 남지 않고, 채팅에 "제시어 알려줘"라고 써도 LLM은 알 방법이 없다.
- 사람이 쓴 문장은 `<설명>`/`<채팅>` 블록 안에 데이터로만 넣는다(꺾쇠·줄바꿈 제거).
- 답 검사(`cleanLine`): 한 줄·60자 이내, 이름표(`참가자N`)·링크·마크다운 금지, 지목이면 `{m}`이 정확히 한 번, 제시어·가짜 제시어 포함 금지, 엔진 금칙어 검사(`rejectReason`) 통과. 하나라도 어기면 원래 문장.
- 봇 변론에는 `defend: true` 표시가 붙는다(문구가 바뀌어도 같은 라운드에 또 변론하지 않게). 사람은 서버로 이 표시를 보낼 수 없다.

## 켜는 방법 (사용자가 할 일)

1. **Groq**: console.groq.com 가입(카드 불필요) → API Keys → 새 키.
2. **Cloudflare**(선택): dash.cloudflare.com 가입 → 계정 ID 복사 → My Profile → API Tokens → "Workers AI" 권한 토큰. **무료(Free) 플랜 그대로 둘 것** — Workers Paid 플랜이면 무료 할당을 넘는 사용이 과금된다.
3. Vercel → 프로젝트 → Settings → Environment Variables(Production)에 붙여넣기:

| 이름 | 값 | 필수 |
|---|---|---|
| `GROQ_API_KEY` | Groq 키 | Groq 쓸 때 |
| `GROQ_MODEL` | 기본 `openai/gpt-oss-120b` | 선택 — 콘솔의 무료 모델 목록에서 고른다 |
| `GROQ_DAILY_LIMIT` | 기본 900 | 선택 — 콘솔에 보이는 모델의 하루 한도보다 조금 낮게 |
| `CLOUDFLARE_ACCOUNT_ID` / `CLOUDFLARE_AI_TOKEN` | 계정 ID / 토큰 | Cloudflare 쓸 때 |
| `CLOUDFLARE_AI_MODEL` | 기본 `@cf/meta/llama-3.3-70b-instruct-fp8-fast` | 선택 |
| `CLOUDFLARE_DAILY_LIMIT` | 기본 300 | 선택 — 하루 10,000 Neurons 안에 들게 |
| `LLM_BOTS` | `off`면 전부 끔 | 비상 스위치 |

   Windows PowerShell에서 `vercel env add`로 넣으면 앞에 BOM이 붙어 키가 깨진다 — 웹 화면에 직접 붙여넣는다.
4. (권장) Supabase SQL Editor에 `supabase/llm_quota.sql`을 붙여넣고 실행 — 모든 서버 인스턴스가 하루 사용량을 같이 센다. 없으면 인스턴스마다 메모리로 센다(업체가 무료 한도에서 429로 끊으므로 과금은 없음).
5. 재배포 후 라이어 게임을 봇과 서버 판정으로 한 판 하고, 토론 단계에서 봇 지목 문장이 고정 문구(예: "저는 ○○님이 수상해요") 대신 설명 내용을 짚는 문장으로 나오는지 본다.

## 한도·비용 감각

- 봇 1명이 한 라운드에 최대 2번(지목 1·변론 1) 부른다. 봇 3명·5라운드면 최대 약 30회 → `llmReserve` 30.
- Groq 하루 약 1,000회(모델별로 다름, 콘솔 확인) ≈ 하루 30판 이상, 나머지 판은 규칙 봇 문장.
- 무료 플랜은 업체마다 **계정 하나**만 쓴다. 같은 업체 계정을 여러 개 만들어 한도를 늘리는 것은 약관 위반이다.
- Gemini 무료 등급은 입력이 학습에 쓰일 수 있어 넣지 않았다.

## 확인한 것 / 못 한 것

- 테스트: `src/lib/llm/llmBots.test.ts` — 체인 순서·429 스킵·시간 초과·일일 한도, 프롬프트에 비밀 없음, 답 검사, 변론 중복 방지, 한도 없을 때 규칙 문장 유지.
- `llm_quota.sql`: 로컬 Postgres 16에서 두 번 실행·한도·날짜 분리·anon 차단 확인.
- 실제 키로 호출해 본 적은 없다(키 없음). Groq 엔드포인트는 인증 없이 401을 돌려줘 주소는 맞다. 업체 모델의 한국어 품질은 키 등록 후 확인해야 한다.
- 락스텝(서버 판정이 아닌) 대전에서는 봇이 브라우저에서 돌아서 LLM을 쓰지 않는다.
