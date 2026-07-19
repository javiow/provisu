# provisu — 화면 명세

작성: 2026-07-19 / product-architect
대응 타입: `src/types/contracts.ts` §10 (`AnalysisViewState`, `MetricTile`), §11 (차트 입력)
소유: frontend-engineer(페이지·훅·레이아웃·타일), dataviz-engineer(`src/components/charts/`)

## 0. 상태 규칙 (모든 데이터 화면에 공통)

**4상태 + 부분 결과를 처음부터 구현한다.** 나중에 채우겠다고 미루면 실전 첫 시도에서 빈 화면이 나온다.

| 상태 | `AnalysisViewState.kind` | 요구사항 |
|------|------|----------|
| 로딩 | `loading` | skeleton + **진행률**. 분석은 수십 초 걸리므로 진행 중임을 반드시 보여준다 |
| 성공 | `success` | — |
| 빈 | `empty` | 커밋 0개·빈 레포는 **에러가 아니다.** 안내 문구를 그린다 |
| 에러 | `error` | `ApiError.message`를 그대로 노출. 스택·토큰·내부 경로 금지 |
| **부분** | `partial` | 성공이되 `notices`/`errors`가 있음. "일부만 표시 중" 배너 + 실패 영역 개별 표기 |

**상태 판정 규칙 (frontend-engineer 구현 기준):**
```
status "queued" | "running"        → loading
status "failed"                    → error
status "done" && repo.isEmpty      → empty
status "done" && (errors.length || notices.some(warning)) → partial
status "done" 그 외                 → success
```
`empty` 판정의 유일한 근거는 `repo.isEmpty`다. 지표군이 `null`인 것은 **실패**이지 빈 상태가 아니다.

---

## 1. `/` — 진입 화면

파일: `src/app/page.tsx`

### 구성 요소
| 요소 | 내용 |
|------|------|
| 제품 헤더 | 제품명 + 한 줄 설명("AI 기여 흔적을 근거와 함께 봅니다") |
| URL 입력 | 단일 텍스트 필드. placeholder `https://github.com/owner/repo` |
| 제출 버튼 | 제출 중 disabled + 스피너 |
| 예시 링크 | 클릭 시 입력 채우는 샘플 레포 2~3개 |
| 토큰 안내 | `GITHUB_TOKEN` 미설정 시 안내(차단이 아니라 안내). "공개 레포는 그대로 분석됩니다" |
| 인라인 에러 | POST 실패 시 필드 아래 `ApiError.message` |

### 입력 검증
클라이언트에서 4형식 정규식으로 1차 검증(즉시 피드백), 서버가 최종 판정.
클라이언트 검증은 UX용이며 **서버 검증을 대체하지 않는다.**

```
https://github.com/{owner}/{repo}[.git]
github.com/{owner}/{repo}
{owner}/{repo}
```

### 상태
| 상태 | 화면 |
|------|------|
| 기본 | 입력 필드 활성 |
| 제출 중 | 버튼 disabled + 스피너. 입력은 잠근다 |
| 에러 | 필드 하단 빨간 문구. 필드 값은 유지(다시 타이핑시키지 않는다) |

### 오류 코드별 문구
| code | 문구 |
|------|------|
| `INVALID_REPO_URL` | "GitHub 레포 주소 형식이 아닙니다. 예: https://github.com/vercel/next.js" |
| `REPO_NOT_FOUND` | "존재하지 않거나 비공개인 레포입니다. 비공개 레포라면 GITHUB_TOKEN이 필요합니다." |
| `REPO_TOO_LARGE` | "레포가 너무 큽니다(1GB 초과). 분석할 수 없습니다." |
| `RATE_LIMITED` | "GitHub 요청 한도를 초과했습니다. {retryAfter} 이후 다시 시도해 주세요." |
| `CLONE_FAILED` / `NETWORK_ERROR` | "레포를 가져오지 못했습니다. 잠시 후 다시 시도해 주세요." |
| `CLONE_TIMEOUT` | "레포 수집이 시간을 초과했습니다(120초). 더 작은 레포로 시도해 주세요." |
| `INTERNAL_ERROR` | "예기치 못한 오류가 발생했습니다. 다시 시도해 주세요." |

### 성공 시
`analysisId` 수신 → `/analysis/{analysisId}`로 라우팅.
**주의:** `(dashboard)`는 route group이므로 URL에 나타나지 않는다. `/dashboard/...`로 링크하면 404다.

---

## 2. `/analysis/[id]` — 대시보드

파일: `src/app/(dashboard)/analysis/[id]/page.tsx` (URL은 `/analysis/{id}`)

### 2.1 레이아웃

```
┌──────────────────────────────────────────────────────┐
│ 헤더: owner/repo · 기본브랜치 · HEAD(7자) · 생성시각    │
│       [캐시됨] 배지 · [다시 분석] 버튼                  │
├──────────────────────────────────────────────────────┤
│ ⚠ 알림 배너 (notices 있을 때만)                        │
├──────────────────────────────────────────────────────┤
│ 지표 타일 4×2                                          │
├───────────────────────────┬──────────────────────────┤
│ 코드 구조 그래프            │ AI 기여도                 │
├───────────────────────────┴──────────────────────────┤
│ 커밋 타임라인                                          │
└──────────────────────────────────────────────────────┘
```

### 2.2 폴링 (frontend-engineer)

- 간격: **2초 시작 → 점증 → 최대 10초**
- 상한: **5분**. 도달 시 폴링 중단 + "분석이 예상보다 오래 걸립니다" + **재시도 버튼**
- 상한 없는 폴링은 "영원히 대기하는 화면"이 되고 사용자는 무엇이 잘못됐는지 알 수 없다
- 폴링 상수는 프론트 모듈에 둔다(`contracts.ts`는 타입 전용이므로 상수를 넣지 않는다)
- 탭 비활성 시 폴링 중단, 복귀 시 재개

### 2.3 로딩 상태

`status: "queued" | "running"`

- 최종 레이아웃과 같은 골격의 skeleton(레이아웃 점프 방지)
- 진행률 바 + `phase` 라벨:

| `phase` | 라벨 | progress 구간 |
|------|------|------|
| `cloning` | "레포 가져오는 중" | 0–25 |
| `structure` | "코드 구조 분석 중" | 25–45 |
| `history` | "커밋 히스토리 분석 중" | 45–65 |
| `aiSignals` | "AI 신호 탐지 중" | 65–85 |
| `graph` | "구조 그래프 생성 중" | 85–95 |
| `finalizing` | "마무리 중" | 95–100 |

- 헤더의 `repo` 정보는 로딩 중에도 표시한다(`AnalysisStatusBase.repo`가 모든 분기에 있는 이유)
- `cached: true`로 접수됐으면 진행률 대신 짧은 전환만

### 2.4 알림 배너 (부분 결과)

`notices`가 비어 있지 않으면 헤더 아래 렌더. `severity`로 색을 가른다(`warning` 강조 / `info` 차분).
`AnalysisNotice.message`는 완성된 문장이므로 **그대로 렌더한다**(프론트에서 재작문하지 않는다 — 문구가 두 벌이 된다).

| `code` | 예시 문구 |
|------|------|
| `COMMITS_TRUNCATED` | "커밋이 5,000개를 초과해 최신 5,000개만 분석했습니다." |
| `FILES_SAMPLED` | "파일이 20,000개를 초과해 디렉토리 단위로 집계했습니다." |
| `GRAPH_COLLAPSED` | "노드가 많아 일부 디렉토리를 접어서 표시합니다." |
| `NO_GITHUB_TOKEN` | "GITHUB_TOKEN이 없어 일부 메타데이터(스타·포크 수)를 가져오지 못했습니다." |
| `PARTIAL_METRICS` | "일부 지표를 계산하지 못했습니다. 아래에서 해당 영역을 확인하세요." |
| `EMPTY_REPOSITORY` | "커밋이 없는 레포입니다." |
| `CACHED_RESULT` | "이전 분석 결과입니다. 최신 상태를 보려면 다시 분석하세요." |

### 2.5 지표 타일 (`MetricTile[]`)

`AnalysisResult`에서 **frontend가 파생**시킨다(API가 타일을 생산하지 않는다).

| `id` | 라벨 | 출처 |
|------|------|------|
| `totalFiles` | 파일 수 | `structure.fileCount` |
| `totalLines` | 코드 라인 | `structure.lineCount` (툴팁에 LOC 정책 명시) |
| `primaryLanguage` | 주 언어 | `structure.languages[0].language` |
| `dependencyCount` | 의존성 | `structure.totalDependencyCount` |
| `totalCommits` | 커밋 | `history.totalCommits` (툴팁: "봇 커밋 N개 제외") |
| `contributorCount` | 기여자 | `history.contributors.length` |
| `repoAgeDays` | 레포 수명 | `history.lifespanDays` |
| `aiAttributedCommits` | AI 기여 커밋 | `aiSignals.attributedCommits` |

**규칙:**
- 지표군이 `null`이면 타일을 **숨기지 말고** `state: "unavailable"`로 두고 사유를 그린다.
  숨기면 사용자는 무엇이 빠졌는지 모른다
- `aiAttributedCommits` 타일은 `estimate`를 채워 근거 배지를 붙인다.
  표기는 "**최소** N개 (M%)" — 하한선임을 문구로 드러낸다. 클릭 시 근거 패널을 연다

### 2.6 코드 구조 그래프 (dataviz)

입력: `StructureGraphInput`(= `GraphData`)

| `nodeCount` | 표현 |
|------|------|
| 0 | 빈 상태 카드 |
| 1–500 | 노드-링크(force/tree) |
| 501–2,000 | treemap 또는 원형 팩 |
| `collapsed: true` | 접힌 디렉토리를 시각적으로 구분 + 배너 |

- 노드 색은 `language` 기준 범주형. 범례 필수
- 툴팁: 경로, 크기, 파일 수, 언어
- `edges`의 `kind: "imports"`는 MVP에서 오지 않는다. 그 가정으로 렌더 로직을 짜지 말고 `kind`로 분기해 둔다

### 2.7 AI 기여도 (dataviz)

입력: `AiContributionInput`(= `AiSignals`)

**절대 하지 않을 것: 직접 신호와 간접 신호를 하나의 게이지·점수로 합치는 것.**
시각적으로도 두 블록을 분리한다.

```
┌─ 탐지된 도구 (high) ─────────────────┐
│ [Claude Code]  흔적 파일 · 커밋 트레일러 │
│   → "도구 사용 확인. 코드 작성 비율과는  │
│      다른 지표입니다."                  │
├─ AI 트레일러 커밋 (high) ──────────────┤
│ 최소 128 / 542 커밋 (23.6%)            │
│ [근거 보기] → 커밋 리스트 + GitHub 링크  │
├─ 참고 지표 (medium) ───────────────────┤
│ 대형 커밋 비율      18.2%  ⓘ            │
│ 메시지 규약 준수율   91.0%  ⓘ            │
│ ...  ⓘ = note 툴팁                     │
└───────────────────────────────────────┘
```

- `hasDirectSignal: false` → "**AI 사용 흔적 없음**" (❌ "사람이 작성함"이라고 쓰지 않는다).
  참고 지표 블록은 여전히 보여주되 "직접 신호가 없어 AI 기여 여부를 판단할 수 없습니다" 문구를 붙인다
- 근거 패널: `Evidence`의 `url`을 새 탭 링크로. 사용자가 GitHub 원본에서 대조할 수 있어야 근거다
- confidence는 배지로 항상 노출. 숨기지 않는다

### 2.8 커밋 타임라인 (dataviz)

입력: `CommitTimelineInput`(= `CommitSeries`)

- 시계열 막대/영역. `bucket` 값(`day`/`week`)을 축 라벨에 반영 — **하드코딩하지 않는다**
- `aiAttributedCommitCount`를 별도 시리즈로 오버레이. 범례에 "AI 트레일러 확인 커밋" 명시
- `points`는 커밋 없는 구간도 0으로 채워져 온다. 빈 구간을 직선으로 잇지 않는다
- `commitsTruncated: true`면 차트 상단에 "최신 5,000개만" 캡션
- 봇 커밋은 이 시리즈에 없다(별도 집계). 캡션에 "봇 커밋 N개 제외" 표기

### 2.9 빈 상태 (`repo.isEmpty === true`)

- 헤더는 정상 렌더
- 본문: "커밋이 없는 레포입니다. 분석할 히스토리가 없습니다."
- 구조 지표가 있으면(파일은 있는데 커밋이 0인 경우) 구조 섹션은 정상 표시
- **에러 화면으로 처리하지 않는다.** 빨간 색·경고 아이콘을 쓰지 않는다

### 2.10 에러 상태 (`status: "failed"` 또는 조회 실패)

- 오류 문구(위 코드별 표 재사용) + **재시도 버튼** + "새 레포 분석" 링크
- `RATE_LIMITED`면 `retryAfter`까지 카운트다운, 그 전엔 재시도 버튼 비활성
- 스택 트레이스, 파일 경로, 토큰을 절대 노출하지 않는다
- `ANALYSIS_NOT_FOUND`(잡 유실, 서버 재시작 등)는 "분석 기록을 찾을 수 없습니다. 다시 분석해 주세요." + 진입 화면 링크

### 2.11 지표군 개별 실패

`errors[]`에 있는 `area`에 해당하는 섹션만 실패 카드로 대체한다. **다른 섹션은 정상 렌더한다.**

```
┌────────────────────────────┐
│ ⚠ 커밋 히스토리를 분석하지    │
│   못했습니다.                │
│   {reason}                  │
│   [다시 분석]                │
└────────────────────────────┘
```

---

## 3. 접근성·반응형 기준선

- 차트 색은 색상만으로 구분되지 않게(패턴/라벨 병행). 범례 필수
- 모든 인터랙티브 요소에 키보드 포커스 링
- 그래프·타임라인 등 넓은 콘텐츠는 자체 `overflow-x: auto` 컨테이너 안에서 스크롤.
  페이지 본문이 가로 스크롤되지 않게 한다
- 타일 그리드: 데스크톱 4열 / 태블릿 2열 / 모바일 1열
- 차트에는 텍스트 대안(요약 문장 또는 표)을 함께 제공한다

## 4. 컴포넌트 소유권

| 경로 | 소유 | 비고 |
|------|------|------|
| `src/app/page.tsx`, `src/app/(dashboard)/**` | frontend | |
| `src/components/ui/**` | frontend | shadcn/ui 기반 |
| `src/components/charts/**` | dataviz | data prop은 §11 별칭 타입 그대로 받는다 |
| `src/hooks/**`, `src/lib/fetch.ts` | frontend | |
| 지표 타일 파생 로직 | frontend | `MetricTile[]` 생성 |

**소유 경로를 침범하지 않는다.** 남의 경로에 수정이 필요하면 리더를 통해 요청한다.
차트 컴포넌트는 `contracts.ts`의 입력 타입을 **그대로** 받는다 — 자체 재가공 타입을 만들면 정의가 두 벌이 된다.
