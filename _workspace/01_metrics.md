# provisu — 지표 정의

작성: 2026-07-19 / product-architect
근거 문서: `.claude/skills/repo-analysis-spec/SKILL.md` (본 문서는 그 정의와 일치해야 한다)
대응 타입: `src/types/contracts.ts` §6~§9

## 0. 대원칙

AI 저작 여부는 원리적으로 확증할 수 없다. 따라서:

- AI 관련 모든 지표는 `Estimate<T> = { value, confidence, evidence[], method }` 로만 노출한다
- `evidence`에는 **사용자가 GitHub 원본에서 대조할 수 있는 것**(커밋 해시, 파일 경로 + 링크)만 담는다.
  "커밋 패턴이 일관됨" 같은 서술만 남기면 검증 불가능하고, 검증 불가능한 주장은 신뢰를 얻지 못한다
- **신뢰도가 다른 신호를 하나의 숫자로 합산하지 않는다.** 계약에 종합 AI 점수 필드가 없는 이유다

---

## 1. AI 신호 — 직접 (confidence: "high")

### 1.1 커밋 트레일러 → `aiSignals.attributedCommits`

`git log`의 커밋 메시지 본문에서 추출한다. **대소문자 구분하지 않는다.**

| 패턴 | 도구 (`AiToolId`) |
|------|------|
| `Co-Authored-By: Claude` | `claudeCode` |
| `Generated with [Claude Code]` | `claudeCode` |
| `Claude-Session:` | `claudeCode` |
| `Co-authored-by: Copilot` | `githubCopilot` |
| `Co-authored-by: Cursor` | `cursor` |

이메일 도메인(`@anthropic.com`, `users.noreply.github.com`)도 함께 본다.
트레일러는 메시지 마지막 블록에 오지만 본문 전체를 검색하되, 인용문(`>` 시작 줄)은 제외한다.

**산출:**
```
attributedCommits: {
  value: <트레일러 발견 커밋 수>,
  totalCommits: <봇 제외 전체 커밋 수>,
  sharePercent: value / totalCommits * 100,   // 소수 1자리
  bound: "lower",
  confidence: "high",
  evidence: [{ kind:"commit", sha, shortSha, subject, committedAt, url, matchedPattern }],
  method: "커밋 메시지에서 AI 도구 트레일러를 검색"
}
```

**⚠ 이 값은 하한선이다.** 트레일러는 지울 수 있고 amend로 사라진다.
"정확히 이만큼"이 아니라 "최소 이만큼"이다. `bound: "lower"`가 이 성격을 타입에 박아둔 것이며,
UI는 반드시 "최소 N개 커밋에서 확인"처럼 표기한다.

**evidence 상한:** 커밋 수가 많으면 evidence 배열이 비대해진다.
지표당 최대 50건까지만 담고, 최신순으로 자른다. 잘렸으면 `method`에 그 사실을 적는다.

### 1.2 도구 흔적 파일 → `aiSignals.tools`

파일 트리에서 존재만 확인한다.

| 경로 패턴 | 도구 |
|------|------|
| `.claude/`, `CLAUDE.md` | `claudeCode` |
| `.cursor/`, `.cursorrules` | `cursor` |
| `.specstory/` | `specStory` |
| `.github/copilot-instructions.md` | `githubCopilot` |
| `.aider*` | `aider` |
| `AGENTS.md` | `codex` |

**⚠ 흔적 파일은 도구 사용을 증명하지만 코드 작성 비율을 말해주지 않는다.**
"이 레포는 Claude Code를 사용했다"와 "이 레포의 코드를 Claude가 썼다"는 다른 주장이다.
그래서 `DetectedTool`에는 비율 필드가 **없다**. UI 문구도 이 구분을 유지한다.

`detectionBasis`에 `"traceFile"` / `"commitTrailer"` 중 해당하는 것을 모두 담아,
증명력의 차이를 화면에서 구분할 수 있게 한다.

### 1.3 `hasDirectSignal`

직접 신호(트레일러 또는 흔적 파일)가 하나라도 있으면 `true`.

**`false`일 때 UI 문구는 "AI 사용 흔적 없음"이다. "사람이 작성함"이 아니다.**
후자는 근거 없는 다른 주장이다. 이 구분을 UI 문구까지 유지한다.

---

## 2. AI 신호 — 간접 (confidence: "medium")

통계적 경향일 뿐 개별 커밋을 판정하지 못한다. **참고 지표로만 제시하고, 직접 신호와 합산하지 않는다.**
직접 신호가 없는 레포에서 간접 신호만으로 AI 기여도를 주장하지 않는다.

| `signalId` | 계산 | unit | 오독 방지 note |
|------|------|------|------|
| `largeCommitRatio` | 변경 라인 수 상위 10분위(P90 초과) 커밋의 비중 | percent | 스캐폴딩·의존성 갱신·마이그레이션도 크다 |
| `messageConventionRate` | Conventional Commits 형식(`type(scope): subject`) 준수 커밋 비율 | percent | 커밋린트나 팀 규칙일 수 있다 |
| `commitIntervalBurstiness` | 연속 커밋 간격의 중앙값 대비 짧은 간격(<10분) 커밋 비율 | percent | 집중 작업 세션은 사람도 만든다 |
| `initialCommitSize` | 첫 커밋의 변경 라인 수 | lines | 템플릿 생성·다른 VCS 마이그레이션과 구분 불가 |

각 신호의 `note`는 **위 표의 문구를 그대로** 담는다. UI는 이 note를 툴팁으로 노출한다.
`evidence`는 지목 가능한 커밋이 있으면 담고(예: `initialCommitSize`의 첫 커밋), 없으면 빈 배열.

---

## 3. 구조 지표 (`StructureMetrics`) — 결정론적, confidence 없음

### 3.1 제외 규칙 (먼저 적용한다)

이걸 빠뜨리면 `node_modules`가 언어 분포를 지배해 모든 지표가 무의미해진다.

```
node_modules/  vendor/  dist/  build/  .next/  out/  target/  .git/  coverage/
*.min.js  *.lock  package-lock.json  yarn.lock  pnpm-lock.yaml  *.svg  바이너리 파일
```

`.gitignore`가 있으면 그 규칙도 함께 적용한다.
적용 내역은 `exclusions: { patterns, gitignoreApplied, excludedFileCount }`로 결과에 남긴다 —
사용자가 수치의 근거를 확인할 수 있어야 한다.

### 3.2 지표

| 지표 | 필드 | 계산 |
|------|------|------|
| 언어 분포 | `languages[]` | 확장자 → 언어 매핑. **파일 수와 바이트 수 양쪽** 비율 제공 |
| 총 파일 수 | `fileCount` | 제외 규칙 적용 후 |
| 총 LOC | `lineCount` | 물리적 줄 수 |
| LOC 정책 | `lineCountPolicy` | `"physicalLinesIncludingBlankAndComments"` 고정 — 빈 줄·주석 포함을 결과에 명시 |
| 디렉토리 수 / 최대 깊이 | `directoryCount`, `maxDepth` | 경로 트리 기준 |
| 의존성 | `dependencies[]` | 매니페스트 파싱, prod/dev 구분 |

언어 분포에서 파일 수 기준과 바이트 기준은 크게 다를 수 있다(예: 짧은 설정 파일 다수 vs 긴 소스 소수).
어느 한쪽만 보여주면 오해를 부르므로 `fileSharePercent`와 `byteSharePercent`를 모두 제공한다.

### 3.3 매니페스트 (MVP 범위)

| 파일 | `ecosystem` | prod / dev |
|------|------|------|
| `package.json` | `npm` | `dependencies` / `devDependencies` |
| `requirements.txt`, `pyproject.toml` | `python` | 전체 / (dev 구분 없으면 빈 배열) |
| `go.mod` | `go` | `require` / — |
| `Cargo.toml` | `rust` | `[dependencies]` / `[dev-dependencies]` |

**언어별 AST 파서를 만들지 않는다.** 확장자 분류 + 매니페스트로 MVP는 충분하며,
tree-sitter 도입은 범위를 폭발시킨다.

---

## 4. 히스토리 지표 (`HistoryMetrics`)

`git log --numstat`에서 계산한다.

| 지표 | 필드 | 비고 |
|------|------|------|
| 총 커밋 수 | `totalCommits` | **봇 제외** |
| 봇 커밋 수 | `botCommits` | 별도 집계 |
| 기여자 | `contributors[]` | 이메일 기준 정규화. 같은 사람의 다중 이메일을 임의로 합치지 않는다 |
| 봇 기여자 | `botContributors[]` | `contributors`에 섞지 않는다 |
| 커밋 시계열 | `series` | 일/주 버킷. 커밋 없는 구간도 0으로 채운다 |
| 변경량 | `totalAdditions/Deletions` | `--numstat` |
| 레포 수명 | `lifespanDays`, `activeDays` | 첫~마지막 커밋 |

**봇 판정:** 이름/이메일에 `[bot]` 접미사, `dependabot`, `renovate`, `github-actions`.
봇을 분리하지 않으면 dependabot이 활발한 레포에서 커밋 지표가 전부 왜곡된다.

**시계열의 `aiAttributedCommitCount`:** 각 버킷에서 트레일러가 확인된 커밋 수.
**직접 신호만** 센다. 타임라인 위에 AI 기여 시점을 겹쳐 그리기 위한 값이다.

---

## 5. 그래프 데이터 (`GraphData`)

- 노드: 디렉토리·파일. `size`는 바이트(디렉토리는 하위 합), `fileCount` 포함
- 엣지: MVP는 `kind: "contains"`(디렉토리 포함 관계)만. `"imports"`는 언어별 파싱이 필요해 후속 범위 —
  계약에 자리는 있으나 MVP에서 산출하지 않는다
- **`nodeCount` 필수.** dataviz가 규모에 따라 표현을 바꾼다(수백: 노드-링크 / 수천: treemap)
- **노드 상한 2,000.** 초과 시 깊은 디렉토리부터 접어(`collapsed: true`) 상한 내로 맞추고,
  `GraphData.collapsed = true` + `GRAPH_COLLAPSED` notice로 표기한다

---

## 6. 신뢰도 등급 기준 요약

| 등급 | 부여 대상 | 타입 수준 강제 |
|------|----------|---------------|
| `high` | 커밋 트레일러, 도구 흔적 파일 | `DetectedTool.confidence: "high"`, `AttributedCommits.confidence: "high"` |
| `medium` | 간접 신호 4종 | `IndirectSignal.confidence: "medium"` |
| `low` | (MVP에서 사용 안 함) | `Confidence` 유니온에는 존재 — 후속 신호 추가 대비 |

리터럴 타입으로 고정했으므로 직접 신호에 `medium`을 넣거나 그 반대는 컴파일 에러가 된다.

---

## 7. 부분 실패

지표군(`structure` / `history` / `aiSignals` / `graph`)은 **독립적으로 계산**한다.
하나가 실패해도 나머지는 정상 산출한다.

```
{ structure: {...}, history: {...}, aiSignals: null, graph: {...},
  errors: [{ area: "aiSignals", code: "ANALYSIS_FAILED", reason: "..." }],
  notices: [{ code: "PARTIAL_METRICS", severity: "warning", message: "..." }] }
```

**불변식 (QA 검증 대상):**
- 지표군이 `null`이면 `errors`에 대응 항목이 **반드시** 있다
- `commitsTruncated` / `filesTruncated` / `graph.collapsed` 중 하나라도 `true`면
  `notices`에 대응 항목이 **반드시** 있다
- 조용히 잘라내지 않는다. 잘린 결과를 전체인 것처럼 보여주면 지표가 거짓이 된다

---

## 8. 상한과 샘플링 (github-ingest 스킬과 동일)

| 항목 | 상한 | 초과 시 |
|------|------|--------|
| 커밋 수 | 5,000 | 최신순 절단 + `COMMITS_TRUNCATED` |
| 파일 수 | 20,000 | 디렉토리 단위 집계 + `FILES_SAMPLED` |
| 그래프 노드 | 2,000 | 디렉토리 접기 + `GRAPH_COLLAPSED` |
| clone 시간 | 120초 | 중단, `CLONE_TIMEOUT` |
| 레포 크기 | 1GB | 사전 거절, `REPO_TOO_LARGE` |

---

## 9. MVP에서 제외한 지표와 이유

| 지표 | 제외 이유 |
|------|----------|
| **모듈 결합도 / 순환 의존** | import 그래프가 필요하고, 이는 언어별 AST 파싱을 요구한다. MVP 범위를 폭발시킨다 |
| **코드 복잡도(순환복잡도 등)** | 동일. 언어별 파서 의존 |
| **AI 세션 로그 기반 기여도** | `.specstory/` 등 내부 포맷이 도구마다 다르고 자주 바뀐다. 존재 여부만 신호로 쓴다 |
| **라인 단위 AI 저작 비율** | `git blame`으로 커밋을 라인에 귀속시킬 수는 있으나, 트레일러 있는 커밋의 라인 ≠ AI가 쓴 라인이다. 사람이 수정한 AI 코드와 AI가 수정한 사람 코드를 구분할 방법이 없어 수치가 근거를 초과한다 |
| **PR / 리뷰 지표** | GitHub API 호출량이 커밋 수에 비례해 레이트리밋이 즉시 고갈된다. clone으로 얻을 수 없다 |
| **테스트 커버리지** | 레포를 실행·빌드해야 얻는 값. 원격 정적 분석 범위 밖 |
| **동일인 다중 이메일 병합** | 휴리스틱 병합은 오귀속 위험이 크다. 이메일 기준으로 분리 표기하고 판단은 사용자에게 맡긴다 |
