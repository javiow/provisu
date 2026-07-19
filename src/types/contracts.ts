/**
 * provisu — 인터페이스 계약 (단일 진실 공급원)
 *
 * 이 파일은 계층 간 경계를 넘는 모든 타입의 유일한 출처다.
 * 구현 에이전트 4인(analysis / backend / frontend / dataviz)은 경계면 타입을
 * 여기서만 import 한다. 자체 재정의는 금지.
 *
 *   import type { AnalysisResult, ApiResult } from "@/types/contracts";
 *
 * ── 파일 규칙 ────────────────────────────────────────────────────────────
 * 1. 타입 전용. 런타임 값(const / enum / 함수)을 넣지 않는다.
 *    상수(폴링 간격, 노드 상한 등)는 각 소유 계층의 모듈에 둔다.
 * 2. 경계를 넘는 모든 필드는 camelCase. GitHub API의 snake_case 변환 책임은
 *    수집 계층(src/lib/github/)에 있으며, 그 밖으로 새면 계약 위반이다.
 * 3. 모든 시각 값은 ISO-8601 문자열(UTC). Date 객체를 경계에 실어보내지 않는다
 *    (JSON 직렬화 시 문자열이 되므로 타입과 런타임이 어긋난다).
 * 4. 계약 변경은 product-architect만 수행한다. 필드가 필요하면 코드를 먼저
 *    고치지 말고 리더에게 에스컬레이션한다.
 *
 * ── 스킬 문서와의 의도적 차이 ─────────────────────────────────────────────
 * - nextjs-app-conventions의 예시 `{ id: string }`은 본 계약에서 `analysisId`로
 *   확정한다(응답 본문에서 `id` 단독은 무엇의 id인지 불명확). 라우트 세그먼트는
 *   `app/api/analyze/[id]/route.ts`로 유지하되, 본문 필드명은 `analysisId`다.
 * - 그 외 스킬이 명시한 이름(`reason`, `retryAfter` 등)은 그대로 따른다.
 */

/* ══════════════════════════════════════════════════════════════════════════
 * 0. 원시 별칭
 * 생산: 전 계층 / 소비: 전 계층
 * ═══════════════════════════════════════════════════════════════════════ */

/** ISO-8601 UTC 일시. 예: "2026-07-19T08:21:00.000Z" */
export type IsoDateTime = string;

/** ISO-8601 날짜(일 단위). 예: "2026-07-19" */
export type IsoDate = string;

/** 40자 git 커밋 SHA */
export type CommitSha = string;

/** 레포 루트 기준 POSIX 상대 경로. 선행 "/" 없음. 예: "src/lib/analysis/ai.ts" */
export type RepoPath = string;

/* ══════════════════════════════════════════════════════════════════════════
 * 1. API 봉투(envelope)
 * 생산: backend (src/app/api/**) / 소비: frontend (src/hooks/**, src/lib/fetch.ts)
 * ═══════════════════════════════════════════════════════════════════════ */

/**
 * 모든 라우트 핸들러의 응답은 예외 없이 이 형태로 감싼다.
 *
 * 라우트:  const body: ApiResult<AnalysisStatusResponse> = { data: x };
 *          return NextResponse.json(body, { status: 200 });
 * 훅:      if ("error" in res) throw new ApiCallError(res.error);
 *          return res.data;
 *
 * "감싸지 않는 라우트"를 하나라도 만들면 프론트는 매 엔드포인트마다 추측해야 한다.
 */
export type ApiResult<T> = { data: T } | { error: ApiError };

/**
 * 요청 자체가 실패했을 때의 오류(HTTP 4xx/5xx와 함께 반환).
 * 분석 잡의 실패는 이것이 아니라 AnalysisStatusResponse의 "failed" 분기로 표현한다.
 * 두 경로의 구분은 아래 ApiErrorCode 주석 참조.
 */
export type ApiError = {
  code: ApiErrorCode;
  /** 사용자에게 그대로 보여줄 수 있는 한국어 문장. 스택·토큰·내부 경로 금지. */
  message: string;
  /** RATE_LIMITED일 때만. 재시도 가능 시각(ISO-8601). GitHub X-RateLimit-Reset 변환값. */
  retryAfter?: IsoDateTime;
};

/**
 * 오류 코드와 HTTP 상태의 대응. backend가 이 표대로 매핑하고,
 * frontend가 이 표대로 사용자 문구를 고른다.
 *
 * | code                | HTTP | 발생 계층      | 사용자 대응        |
 * |---------------------|------|---------------|-------------------|
 * | INVALID_REPO_URL    | 400  | backend       | 입력 수정          |
 * | REPO_NOT_FOUND      | 404  | github        | 비공개면 토큰 필요  |
 * | REPO_TOO_LARGE      | 413  | github        | 분석 불가          |
 * | RATE_LIMITED        | 429  | github        | retryAfter까지 대기 |
 * | CLONE_FAILED        | 502  | github        | 재시도             |
 * | CLONE_TIMEOUT       | 504  | github        | 재시도             |
 * | NETWORK_ERROR       | 502  | github        | 재시도             |
 * | ANALYSIS_NOT_FOUND  | 404  | backend       | 새로 분석 요청      |
 * | ANALYSIS_FAILED     | 200* | analysis      | 재시도             |
 * | INTERNAL_ERROR      | 500  | 전 계층        | 재시도             |
 *
 * (*) ANALYSIS_FAILED는 조회 요청 자체는 성공한 것이므로 HTTP 200 +
 *     { data: { status: "failed", error } }로 반환한다. ApiResult의 error 분기가
 *     아니다. 이 구분을 어기면 프론트가 "분석 실패"와 "조회 실패"를 못 가른다.
 */
export type ApiErrorCode =
  | "INVALID_REPO_URL"
  | "REPO_NOT_FOUND"
  | "REPO_TOO_LARGE"
  | "RATE_LIMITED"
  | "CLONE_FAILED"
  | "CLONE_TIMEOUT"
  | "NETWORK_ERROR"
  | "ANALYSIS_NOT_FOUND"
  | "ANALYSIS_FAILED"
  | "INTERNAL_ERROR";

/* ══════════════════════════════════════════════════════════════════════════
 * 2. 엔드포인트 계약
 * ═══════════════════════════════════════════════════════════════════════ */

/**
 * POST /api/analyze — 분석 접수
 * 생산: frontend (진입 화면 폼) / 소비: backend (route.ts)
 */
export type AnalyzeRequest = {
  /**
   * 허용 형식(github-ingest 스킬과 동일):
   *   https://github.com/{owner}/{repo}
   *   https://github.com/{owner}/{repo}.git
   *   github.com/{owner}/{repo}
   *   {owner}/{repo}
   * 그 외는 INVALID_REPO_URL로 거절한다.
   */
  repoUrl: string;
  /** true면 캐시를 무시하고 재분석한다. 생략 시 false. */
  refresh?: boolean;
};

/**
 * POST /api/analyze 응답 — 접수 확인 전용
 * 생산: backend / 소비: frontend
 *
 * 여기에는 result가 없다. 의도적이다.
 * 캐시 적중이어도 status는 항상 "queued"이며, 결과는 GET으로만 가져온다.
 * (분기를 하나로 유지해야 프론트에 "가끔만 실행되는 경로"가 생기지 않는다.)
 * cached=true는 UI가 긴 진행률 스켈레톤 대신 짧은 전환을 쓰라는 힌트일 뿐이다.
 *
 * 전체 응답 형태: ApiResult<AnalyzeAcceptedResponse>
 */
export type AnalyzeAcceptedResponse = {
  analysisId: string;
  status: "queued";
  /** 결과 조회 경로. 예: "/api/analyze/a1b2c3". frontend는 이 값을 신뢰해 폴링한다. */
  pollUrl: string;
  /** 캐시 적중 여부. true면 첫 폴링에서 즉시 done이 돌아올 가능성이 높다. */
  cached: boolean;
  repo: RepoRef;
};

/**
 * GET /api/analyze/[id] 응답 — 상태/결과 조회
 * 생산: backend / 소비: frontend (usePolling 훅)
 *
 * status로 좁히기 전에는 result에도 error에도 접근할 수 없다.
 * 컴파일러가 "접수 응답에서 결과 꺼내기" 류의 실수를 막는 지점이다.
 *
 * 전체 응답 형태: ApiResult<AnalysisStatusResponse>
 */
export type AnalysisStatusResponse =
  | (AnalysisStatusBase & { status: "queued" })
  | (AnalysisStatusBase & {
      status: "running";
      /** 0~100 정수. 단조 증가만 허용(감소하면 UI가 뒤로 간다). */
      progress: number;
      phase: AnalysisPhase;
    })
  | (AnalysisStatusBase & { status: "done"; result: AnalysisResult })
  | (AnalysisStatusBase & { status: "failed"; error: ApiError });

/** 모든 상태 분기가 공통으로 갖는 필드. 실행 중에도 헤더를 그릴 수 있게 한다. */
export type AnalysisStatusBase = {
  analysisId: string;
  repo: RepoRef;
  requestedAt: IsoDateTime;
  updatedAt: IsoDateTime;
};

/** 분석 잡의 상태. */
export type AnalysisStatus = "queued" | "running" | "done" | "failed";

/**
 * 허용되는 상태 전이. done/failed는 종착 상태다(never).
 * backend의 잡 스토어가 이 표를 벗어난 전이를 만들지 않는지 QA가 대조한다.
 */
export type AllowedStatusTransition = {
  queued: "running" | "failed";
  running: "done" | "failed";
  done: never;
  failed: never;
};

/**
 * 진행 단계. progress 하한값을 함께 고정해 두어야
 * backend가 임의 숫자를 넣고 frontend가 다른 구간을 기대하는 일이 없다.
 *
 * cloning 0-25 / structure 25-45 / history 45-65 / aiSignals 65-85 / graph 85-95 / finalizing 95-100
 */
export type AnalysisPhase =
  | "cloning"
  | "structure"
  | "history"
  | "aiSignals"
  | "graph"
  | "finalizing";

/* ══════════════════════════════════════════════════════════════════════════
 * 3. 레포 식별자
 * 생산: backend(파싱) / analysis(수집 후 보강) / 소비: frontend, dataviz
 * ═══════════════════════════════════════════════════════════════════════ */

/** URL 파싱 직후 알 수 있는 것. 접수 시점에 확정된다. */
export type RepoRef = {
  owner: string;
  name: string;
  /** "{owner}/{name}" */
  fullName: string;
  /** 정규화된 https URL. 토큰을 절대 포함하지 않는다. */
  url: string;
};

/** clone 이후에야 알 수 있는 것까지 포함한 스냅샷. */
export type RepoSnapshot = RepoRef & {
  defaultBranch: string;
  /** 분석 대상 커밋. 캐시 키의 구성 요소다. */
  headSha: CommitSha;
  /** 커밋 0개인 레포. 에러가 아니라 정상 결과이며, UI는 빈 상태를 그린다. */
  isEmpty: boolean;
  /** GitHub API로만 얻을 수 있는 값. 토큰/네트워크 사정으로 없을 수 있다. */
  sizeKb?: number;
  stars?: number;
  forks?: number;
};

/* ══════════════════════════════════════════════════════════════════════════
 * 4. 분석 결과 루트
 * 생산: analysis (src/lib/analysis/) → backend가 캐시 후 그대로 반환
 * 소비: frontend, dataviz
 * ═══════════════════════════════════════════════════════════════════════ */

/** 지표군 단위. 부분 실패는 이 단위로 표기된다. */
export type AnalysisArea = "structure" | "history" | "aiSignals" | "graph";

/**
 * 대시보드 한 장을 그리는 데 필요한 전부.
 *
 * ── null의 의미 ──
 * 지표군 필드가 null이면 "계산 실패"다. "데이터 없음"이 아니다.
 * 빈 레포는 모든 지표군이 0으로 채워진 값으로 오며 null이 아니다.
 * (repo.isEmpty === true 가 빈 상태의 유일한 판정 근거다.)
 * null인 지표군은 반드시 errors에 대응 항목이 있다 — QA 검증 대상 불변식.
 */
export type AnalysisResult = {
  /** 캐시 무효화용. 계약이 깨지는 변경이 있으면 올린다. 값이 다르면 캐시를 버린다. */
  schemaVersion: 1;
  analysisId: string;
  repo: RepoSnapshot;
  generatedAt: IsoDateTime;
  durationMs: number;
  /** 캐시에서 복원된 결과인지. UI 배지로 표시한다. */
  fromCache: boolean;
  /** "{owner}/{repo}@{headSha}" — 표시 및 디버깅용. */
  cacheKey: string;

  structure: StructureMetrics | null;
  history: HistoryMetrics | null;
  aiSignals: AiSignals | null;
  graph: GraphData | null;

  /**
   * 결과가 완전하지 않다는 사실을 UI에 전달하는 단일 채널.
   * 샘플링·절단·토큰 부재·부분 실패는 모두 여기에 항목이 생긴다.
   * 불변식: commitsTruncated/filesTruncated/graph.collapsed 중 하나라도 true면
   *        대응하는 notice가 반드시 존재한다.
   */
  notices: AnalysisNotice[];

  /** 실패한 지표군 목록. 비어 있으면 완전한 결과다. */
  errors: AnalysisAreaError[];
};

/** 지표군 단위 실패. 전체 실패로 번지지 않게 하는 장치. */
export type AnalysisAreaError = {
  area: AnalysisArea;
  code: ApiErrorCode;
  /** 사용자에게 보여줄 수 있는 사유. 예: "커밋 히스토리를 읽지 못했습니다." */
  reason: string;
};

export type AnalysisNotice = {
  code: AnalysisNoticeCode;
  severity: "info" | "warning";
  /** 사용자 언어의 완성된 문장. frontend는 이 문자열을 그대로 렌더한다. */
  message: string;
  area?: AnalysisArea;
};

export type AnalysisNoticeCode =
  /** 커밋 수 상한 초과로 최신순 절단 */
  | "COMMITS_TRUNCATED"
  /** 파일 수 상한 초과로 디렉토리 단위 집계 */
  | "FILES_SAMPLED"
  /** 그래프 노드 상한 초과로 디렉토리 접힘 */
  | "GRAPH_COLLAPSED"
  /** GITHUB_TOKEN 미설정 — 공개 레포는 정상 동작하나 일부 메타데이터 누락 */
  | "NO_GITHUB_TOKEN"
  /** 일부 지표군 계산 실패 (errors 참조) */
  | "PARTIAL_METRICS"
  /** 커밋 0개 레포 */
  | "EMPTY_REPOSITORY"
  /** 캐시된 결과 */
  | "CACHED_RESULT";

/* ══════════════════════════════════════════════════════════════════════════
 * 5. 추정과 근거 — AI 지표의 공통 골격
 * 생산: analysis / 소비: dataviz, frontend
 * ═══════════════════════════════════════════════════════════════════════ */

export type Confidence = "high" | "medium" | "low";

/**
 * AI 관련 값은 반드시 이 형태로만 노출한다. 맨 숫자를 내보내지 않는다.
 * "AI가 코드를 썼는가"는 원리적으로 확증 불가이므로, provisu는 판정기가 아니라
 * 증거 제시기로 동작한다. UI는 value 옆에 confidence와 evidence 접근 경로를
 * 항상 함께 제공해야 한다(근거 없는 숫자를 렌더하지 않는다).
 */
export type Estimate<TValue> = {
  value: TValue;
  confidence: Confidence;
  /** 사용자가 원본 레포에서 직접 대조할 수 있는 것만 담는다. */
  evidence: Evidence[];
  /** 계산 방식 한 줄 요약. UI 툴팁에 그대로 노출된다. */
  method: string;
};

/**
 * 검증 가능한 근거. 서술만 남기지 않는 것이 요점이다.
 * url은 사용자가 GitHub에서 원본을 확인할 수 있는 링크이며 analysis 계층이 만든다.
 */
export type Evidence =
  | {
      kind: "commit";
      sha: CommitSha;
      /** 표시용 7자 축약 */
      shortSha: string;
      subject: string;
      committedAt: IsoDateTime;
      /** https://github.com/{owner}/{repo}/commit/{sha} */
      url: string;
      /** 매칭된 신호 문자열. 예: "Co-Authored-By: Claude" */
      matchedPattern: string;
    }
  | {
      kind: "file";
      path: RepoPath;
      /** https://github.com/{owner}/{repo}/blob/{ref}/{path} */
      url: string;
      /** 매칭된 규칙. 예: ".claude/" */
      matchedPattern: string;
    };

/* ══════════════════════════════════════════════════════════════════════════
 * 6. AI 신호
 * 생산: analysis / 소비: dataviz (기여도 차트), frontend (타일)
 *
 * ⚠ 이 계약에는 "종합 AI 점수" 필드가 의도적으로 없다.
 *   직접 신호(high)와 간접 신호(medium)를 하나의 숫자로 합산하면
 *   확증된 증거와 약한 추측이 구분되지 않는다. 추가하지 마라.
 * ═══════════════════════════════════════════════════════════════════════ */

export type AiToolId =
  | "claudeCode"
  | "githubCopilot"
  | "cursor"
  | "specStory"
  | "aider"
  | "codex"
  | "unknown";

/**
 * 탐지된 AI 도구.
 *
 * ⚠ 도구 탐지는 "이 레포가 그 도구를 썼다"만 말한다.
 *   "이 레포 코드의 몇 %를 그 도구가 썼다"는 말하지 않는다.
 *   그래서 이 타입에는 비율 필드가 없다. UI 문구도 이 구분을 유지해야 한다.
 */
export type DetectedTool = {
  toolId: AiToolId;
  /** 화면 표기명. 예: "Claude Code" */
  displayName: string;
  /** 무엇을 보고 탐지했는지. 흔적 파일과 커밋 트레일러는 증명력이 다르다. */
  detectionBasis: DetectionBasis[];
  /** 직접 신호이므로 항상 high로 고정된다. */
  confidence: "high";
  evidence: Evidence[];
};

export type DetectionBasis = "traceFile" | "commitTrailer";

/**
 * 트레일러가 발견된 커밋 수.
 *
 * ⚠ 이 값은 하한선이다(bound: "lower"). 트레일러는 지울 수 있으므로
 *   "정확히 이만큼"이 아니라 "최소 이만큼"이다.
 *   UI는 이 성격을 문구로 반드시 드러낸다("최소 N개 커밋에서 확인").
 */
export type AttributedCommits = Estimate<number> & {
  /** 분석 대상 커밋 총수(봇 제외). sharePercent의 분모. */
  totalCommits: number;
  /** value / totalCommits * 100. 소수 1자리. */
  sharePercent: number;
  bound: "lower";
  confidence: "high";
};

export type IndirectSignalId =
  | "largeCommitRatio"
  | "messageConventionRate"
  | "commitIntervalBurstiness"
  | "initialCommitSize";

/**
 * 간접 신호. 통계적 경향일 뿐 개별 커밋을 판정하지 못한다.
 * confidence가 "medium"으로 고정되어 있어 직접 신호와 타입 수준에서 구분된다.
 */
export type IndirectSignal = {
  signalId: IndirectSignalId;
  label: string;
  value: number;
  unit: "percent" | "count" | "lines" | "hours";
  confidence: "medium";
  /** 오독 방지 주석. 예: "스캐폴딩·의존성 갱신도 대형 커밋을 만든다." */
  note: string;
  /** 비어 있을 수 있다. 간접 신호는 특정 커밋을 지목하지 못하는 경우가 있다. */
  evidence: Evidence[];
};

export type AiSignals = {
  tools: DetectedTool[];
  attributedCommits: AttributedCommits;
  indirect: IndirectSignal[];
  /**
   * 직접 신호가 하나라도 있었는지.
   * false일 때 UI는 "AI 사용 흔적 없음"이라고 쓴다.
   * "사람이 작성함"이라고 쓰지 않는다 — 그건 다른 주장이고 근거가 없다.
   */
  hasDirectSignal: boolean;
};

/* ══════════════════════════════════════════════════════════════════════════
 * 7. 구조 지표 — 결정론적 계산이므로 confidence 없음
 * 생산: analysis / 소비: frontend (타일), dataviz (언어 분포 차트)
 * ═══════════════════════════════════════════════════════════════════════ */

/** LOC 집계 정책. 결과에 명시해야 사용자가 다른 도구 수치와 비교할 수 있다. */
export type LineCountPolicy = "physicalLinesIncludingBlankAndComments";

export type LanguageStat = {
  /** 표시명. 예: "TypeScript" */
  language: string;
  fileCount: number;
  byteCount: number;
  /** 파일 수 기준 비율. 소수 1자리. */
  fileSharePercent: number;
  /** 바이트 기준 비율. 소수 1자리. 두 기준은 크게 다를 수 있어 둘 다 제공한다. */
  byteSharePercent: number;
};

export type DependencyEcosystem = "npm" | "python" | "go" | "rust";

export type DependencyGroup = {
  ecosystem: DependencyEcosystem;
  manifestPath: RepoPath;
  prodCount: number;
  devCount: number;
  /** 패키지명 목록. 생태계가 dev 구분을 지원하지 않으면 devNames는 빈 배열. */
  prodNames: string[];
  devNames: string[];
};

export type StructureMetrics = {
  fileCount: number;
  directoryCount: number;
  lineCount: number;
  byteCount: number;
  lineCountPolicy: LineCountPolicy;
  maxDepth: number;
  languages: LanguageStat[];
  dependencies: DependencyGroup[];
  totalDependencyCount: number;
  /** 제외 규칙 적용 내역. 사용자가 수치의 근거를 확인할 수 있어야 한다. */
  exclusions: {
    /** 적용된 glob 패턴. 예: ["node_modules/", "dist/", "*.lock"] */
    patterns: string[];
    gitignoreApplied: boolean;
    excludedFileCount: number;
  };
  /** 파일 수 상한 초과로 개별 파일 목록을 생략했는지. */
  filesTruncated: boolean;
};

/* ══════════════════════════════════════════════════════════════════════════
 * 8. 히스토리 지표
 * 생산: analysis / 소비: dataviz (커밋 타임라인), frontend (타일)
 * ═══════════════════════════════════════════════════════════════════════ */

export type Contributor = {
  name: string;
  /** 정규화된 이메일. 식별 키. */
  email: string;
  commitCount: number;
  additions: number;
  deletions: number;
  /** "[bot]" 접미사, dependabot, renovate 등. */
  isBot: boolean;
  firstCommitAt: IsoDateTime;
  lastCommitAt: IsoDateTime;
};

export type CommitBucket = "day" | "week";

export type CommitSeriesPoint = {
  /** 버킷 시작일. */
  date: IsoDate;
  commitCount: number;
  additions: number;
  deletions: number;
  /**
   * 이 버킷에서 AI 트레일러가 확인된 커밋 수(직접 신호만).
   * 타임라인에 오버레이해 "언제 AI 기여가 있었는지"를 보여주는 용도.
   */
  aiAttributedCommitCount: number;
};

export type CommitSeries = {
  bucket: CommitBucket;
  /** 시간 오름차순. 커밋이 없는 구간도 0으로 채워 넣는다(빈 구간을 잇지 않기 위해). */
  points: CommitSeriesPoint[];
  from: IsoDate;
  to: IsoDate;
};

export type HistoryMetrics = {
  /** 사람 커밋 수. 봇 제외. */
  totalCommits: number;
  /** 봇 커밋 수. 사람 지표와 절대 합산하지 않는다. */
  botCommits: number;
  /** 상한 적용 후 실제로 분석한 커밋 수. */
  analyzedCommits: number;
  commitsTruncated: boolean;
  /** 적용된 커밋 상한. 예: 5000 */
  commitLimit: number;
  contributors: Contributor[];
  /** 봇은 별도 배열로 분리. contributors에 섞지 않는다. */
  botContributors: Contributor[];
  series: CommitSeries;
  totalAdditions: number;
  totalDeletions: number;
  /** 커밋 0개면 null. */
  firstCommitAt: IsoDateTime | null;
  lastCommitAt: IsoDateTime | null;
  /** 커밋이 하나라도 있는 날의 수. */
  activeDays: number;
  /** 첫 커밋~마지막 커밋 일수. */
  lifespanDays: number;
};

/* ══════════════════════════════════════════════════════════════════════════
 * 9. 그래프 데이터
 * 생산: analysis / 소비: dataviz (구조 그래프)
 *
 * MVP는 kind: "contains"만 산출한다. "imports"는 언어별 파싱이 필요하므로
 * 후속 범위이며, 계약에 자리만 두고 edges에는 넣지 않는다(빈 상태 유지).
 * ═══════════════════════════════════════════════════════════════════════ */

export type GraphNodeType = "dir" | "file";

export type GraphNode = {
  /** 경로 기반 안정 식별자. 루트는 "". 재분석해도 같은 경로면 같은 id다. */
  id: string;
  path: RepoPath;
  /** 경로 마지막 세그먼트. 라벨용. */
  name: string;
  type: GraphNodeType;
  /** 루트는 null. */
  parentId: string | null;
  /** 루트가 0. */
  depth: number;
  /** 바이트. dir이면 하위 전체 합. */
  size: number;
  /** dir이면 하위 파일 수, file이면 1. */
  fileCount: number;
  /** file일 때 확장자 기반 언어. dir이거나 미상이면 null. */
  language: string | null;
  /** 상한 때문에 하위가 접힌 dir인지. true면 자식 노드가 배열에 없다. */
  collapsed: boolean;
};

export type GraphEdge = {
  source: string;
  target: string;
  kind: "contains" | "imports";
};

export type GraphData = {
  nodes: GraphNode[];
  edges: GraphEdge[];
  /**
   * nodes.length와 항상 같다. 중복이 아니라 계약상 필수 필드다 —
   * dataviz가 규모에 따라 표현 형태를 바꾸므로(수백: 노드-링크, 수천: treemap)
   * 배열을 순회하지 않고 규모를 알 수 있어야 한다.
   */
  nodeCount: number;
  edgeCount: number;
  maxDepth: number;
  /** 적용된 노드 상한. 예: 2000 */
  nodeLimit: number;
  /** 상한 초과로 일부 디렉토리를 접었는지. true면 화면에 그 사실을 표기한다. */
  collapsed: boolean;
  /** 루트 노드 id. 관례상 "". */
  rootId: string;
};

/* ══════════════════════════════════════════════════════════════════════════
 * 10. 프론트 파생 타입 — API가 생산하지 않는다
 * 생산: frontend (src/hooks/, src/lib/) / 소비: frontend, dataviz
 * ═══════════════════════════════════════════════════════════════════════ */

/**
 * 대시보드 훅이 컴포넌트에 노출하는 뷰 상태.
 * 폴링·에러·부분 결과를 하나의 유니온으로 접어 컴포넌트가 분기 하나만 보게 한다.
 * "partial"은 성공이되 notices/errors가 있는 경우다 — 빈 상태나 에러와 다르다.
 */
export type AnalysisViewState =
  | { kind: "idle" }
  | { kind: "loading"; progress: number; phase: AnalysisPhase; repo: RepoRef }
  | { kind: "empty"; result: AnalysisResult }
  | { kind: "partial"; result: AnalysisResult }
  | { kind: "success"; result: AnalysisResult }
  | { kind: "error"; error: ApiError; canRetry: boolean };

export type MetricTileId =
  | "totalFiles"
  | "totalLines"
  | "primaryLanguage"
  | "dependencyCount"
  | "totalCommits"
  | "contributorCount"
  | "repoAgeDays"
  | "aiAttributedCommits";

/**
 * 지표 타일 한 칸. AnalysisResult에서 frontend가 파생시킨다(API 응답 아님).
 * 지표군이 null이면 state를 "unavailable"로 두고 값 자리에 사유를 그린다 —
 * 타일을 통째로 숨기면 사용자는 무엇이 빠졌는지 모른다.
 */
export type MetricTile = {
  id: MetricTileId;
  label: string;
  value: string | number | null;
  unit?: string;
  /** 툴팁 문구. 추정 지표면 confidence와 근거 접근 안내를 담는다. */
  hint?: string;
  state: "ok" | "unavailable";
  /** aiAttributedCommits처럼 추정인 타일만 채운다. 있으면 UI가 근거 배지를 붙인다. */
  estimate?: Estimate<number>;
};

/* ══════════════════════════════════════════════════════════════════════════
 * 11. 차트 입력 별칭
 * 생산: analysis / 소비: dataviz
 *
 * 차트 컴포넌트의 data prop은 아래 타입을 그대로 받는다. 자체 재가공 타입을
 * 만들지 않는다(그 순간 두 벌의 정의가 생긴다). 스타일·크기·인터랙션 관련
 * prop은 dataviz가 자유롭게 정의한다.
 * ═══════════════════════════════════════════════════════════════════════ */

export type StructureGraphInput = GraphData;
export type CommitTimelineInput = CommitSeries;
export type AiContributionInput = AiSignals;
export type LanguageBreakdownInput = LanguageStat[];
