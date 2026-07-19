# provisu

GitHub 레포를 분석해 코드 구조와 AI 기여도를 시각화하는 Next.js 대시보드.

## 구조

| 경로 | 역할 |
|------|------|
| `src/types/contracts.ts` | 타입 계약의 단일 진실 공급원 |
| `src/lib/github/` | 레포 수집 계층 |
| `src/lib/analysis/` | 구조·히스토리·AI 신호 분석 엔진 |
| `src/app/api/` | Route Handlers |
| `src/components/charts/` | 시각화 컴포넌트 |
| `_workspace/` | 스펙·지표·화면 정의 문서 |

## 규약

- **계약 우선.** 모듈 간 주고받는 모든 타입은 `src/types/contracts.ts`에 먼저 정의한다. 개별 파일에서 응답 shape을 임의로 정의하지 않는다.
- **camelCase 일관성.** API 응답 필드와 프론트 타입은 동일한 식별자를 쓴다 (`analysisId`이지 `id`나 `analysis_id`가 아니다).
- **경계면 검증.** API 응답과 이를 소비하는 훅은 항상 양쪽을 함께 읽고 대조한다.
