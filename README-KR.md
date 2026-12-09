# Agent LLMs

![TypeScript](https://img.shields.io/badge/TypeScript-6.0-blue.svg)
![Obsidian](https://img.shields.io/badge/Obsidian-1.13.2%2B-7C3AED.svg)
![Platforms](https://img.shields.io/badge/Platforms-Desktop%20%7C%20Mobile-blue.svg)
![AWS Bedrock](https://img.shields.io/badge/AWS-Bedrock-FF9900.svg)
![Google Gemini](https://img.shields.io/badge/Google-Gemini-4285F4.svg)
![OpenAI](https://img.shields.io/badge/OpenAI-GPT-412991.svg)
![Ollama](https://img.shields.io/badge/Ollama-Local-000000.svg)
![GitHub Actions](https://img.shields.io/badge/GitHub_Actions-CI%20%2B%20Release-2088FF.svg)
![License](https://img.shields.io/badge/License-MIT-green.svg)

[![Buy Me A Coffee](https://img.shields.io/badge/Buy%20Me%20A%20Coffee-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black)](https://buymeacoffee.com/teinam)

[English](README.md) | [한국어](README-KR.md) | [日本語](README-JA.md)

이 문서는 **1.0.0** 기준입니다. 버전별 변경 사항은 [변경 이력](CHANGELOG.md)을 참고하세요.

Obsidian용 AI 어시스턴트 사이드바 플러그인. AWS Bedrock, Google Gemini, OpenAI, Ollama 멀티프로바이더 백엔드를 지원합니다.

> **명령 이름 안내**: 명령 팔레트 항목·알림·상태바·도구 실행 결과는 설정에서 고른 UI 언어(English, 한국어, 日本語)를 따릅니다. 옵시디언은 팔레트를 로드 시점에 캐시하므로, 언어를 바꾼 뒤에는 앱을 다시 열어야 새 이름이 보입니다.

## 기능

- **멀티프로바이더 AI 백엔드** — AWS Bedrock(Claude), Google Gemini, OpenAI, Ollama를 설정에서 전환
- **스트리밍 채팅** — 실시간 스트리밍 응답
- **Graph RAG 볼트 검색** — 청크 단위 임베딩 + 링크 순회(아웃링크·백링크) + 최소 관련성 임계값
- **Second Brain 레이어** — 옵트인 지식 레이어(기본 꺼짐). 전용 폴더에 위키 노트를 작성하며, sentinel 블록으로 사용자가 직접 작성한 내용을 보존합니다
- **지식 공백 리포트** — 인덱스 데이터만으로 구조적 공백을 찾습니다(LLM 호출 0회)
- **하이브리드 검색** — 어휘 매치를 벡터 검색과 순위 융합(RRF)으로 합칩니다. 에러 코드·함수명·버전 문자열처럼 정확한 문자열이 임베딩 유사도에 밀려 사라지지 않습니다
- **필터 검색** — AI가 폴더·태그·수정일 범위로 볼트 검색을 좁힐 수 있습니다
- **프론트매터 속성 검색** — 프론트매터의 아무 속성으로 걸러냅니다. `=`, `!=`, `>`, `>=`, `<`, `<=`, `~`(부분 포함)를 쓰고, 점 표기법으로 중첩 키까지 갑니다(`project.status = active`). 잘못된 조건은 조용히 버리지 않고 문제를 알려줍니다 — 조건이 무시된 채 볼트 전체 결과를 받으면 모델도 사용자도 그 사실을 모릅니다
- **AI 변경 원장과 안전한 되돌리기** — 노트를 바꾼 AI 작업마다 변경 전·후 스냅샷을 남깁니다(최근 20건). 되돌리기는 **그 이후 사용자가 파일에 손대지 않았을 때만** 복원합니다. 손댔으면 덮어쓰지 않고, 그 기록을 건너뛰어 이전 변경을 되돌릴 수 있습니다. 이동은 이름을 거꾸로 바꿔 되돌리므로 링크가 깨지지 않습니다
- **첨부 파일 RAG** — 볼트의 `.txt`·`.csv`·`.json`·`.html` 파일을 노트와 함께 색인해 검색합니다. 한 번 읽고 버리지 않습니다
- **출처 추적** — 종합 노트가 출처 청크마다 내용 해시를 기록합니다. 출처가 바뀌면 노트에 오래됨 표시가 붙고, 다시 생성할 때 무엇이 달라졌는지 diff로 보여줍니다
- **Bases 대시보드** — 볼트 데이터로 뷰 4개(결정 원장·미해결 질문·오래된 지식·복습 큐)를 담은 `.base` 파일을 만듭니다. 사용자가 직접 쓴 파일은 덮어쓰지 않습니다
- **인용 검증** — 응답이 인용한 노트 경로와 `#헤딩` 앵커가 실재하는지 확인하고, 찾을 수 없는 인용을 답변 아래에 표시합니다
- **모순 반영 승인** — 모순 점검이 찾은 정정안을 노트별로 승인합니다. Generated_Region만 교체되므로 직접 쓴 내용은 보존됩니다(적용 시 LLM 호출 0회)
- **링크 제안** — 고아·스텁 노트에 붙일 링크 후보를 인덱스 임베딩으로 계산합니다(LLM 호출 0회)
- **위키 전체 링크 제안** — 위키 폴더의 모든 노트에 같은 계산을 해서, 그래프에서 위키 노트끼리, 위키 노트와 내 노트가 이어집니다. 링크는 위키 노트에만, 승인한 것만 씁니다
- **중복 후보** — 같은 대상을 다루는 노트를 찾아 정본과 별칭을 제안합니다. 노트를 지우거나 합치지 않습니다(LLM 호출 0회)
- **결정 원장** — 흩어진 결정을 이유·담당·기한·근거와 함께 모읍니다. 뒤집힌 결정은 지우지 않고 대체 관계로 표시합니다
- **Inbox 검토** — 새로 캡처한 노트에 제목·폴더·태그를 제안합니다. 이름 변경은 링크를 보존하는 옵시디언 API를 거칩니다
- **복습 큐** — 오래 열지 않았지만 연결이 많은 노트 5건을 제시합니다(LLM 호출 0회)
- **대화 결론 수확** — 저장된 대화에서 결론·결정·근거·미해결 질문만 추출해 검색 가능한 노트로 남깁니다
- **추론 강도** — 모델별 추론 깊이 설정. 지원하지 않는 모델에서는 생략됩니다
- **자동 태그 생성** — 노트 내용 분석 및 관련 태그 제안
- **템플릿** — 변수 치환을 지원하는 커스텀 템플릿
- **P.A.R.A 정리** — P.A.R.A 폴더 구조(Projects, Areas, Resources, Archives) 생성, 루트에 있는 노트마다 AI가 폴더를 제안하고 승인한 노트만 이동
- **웹 클리퍼** — 웹 페이지를 마크다운 노트로 가져오기, 번역, 요약
- **MCP 서버 통합 (PC 전용)** — Model Context Protocol 서버(uvx, Docker)
- **파일 관리** — AI를 통한 노트 생성, 편집, 이동, 삭제
- **다국어 UI** — English, 한국어, 日本語. 설정·사이드바·명령 팔레트·알림·상태바·도구 실행 결과·오류 메시지가 모두 선택한 언어를 따릅니다
- **파일 첨부** — 드래그앤드롭, 클립보드, 파일 검색. `.md`·`.txt` 같은 텍스트 파일은 네 백엔드 모두에서 동작하며, 파일마다 앞 8,000자까지 보내고 잘리면 프롬프트와 파일 칩에 표시합니다. 이미지는 네 백엔드 모두, PDF는 Bedrock·Gemini, Office 문서는 Bedrock에서 동작합니다. 지원하지 않는 조합은 조용히 버리지 않고 그 형식을 처리할 수 있는 백엔드 목록과 함께 거절합니다
- **채팅 세션 히스토리** — 과거 대화 저장 및 복원
- **옵시디언 스킬** — 6개 내장 지식 모듈: `obsidian-markdown`, `obsidian-bases`, `json-canvas`, `korean-writing`, `business-english-writing`, `second-brain`
- **채팅 내보내기** — 대화를 마크다운 파일로 내보내기
- **응답 재생성** — 마지막 AI 응답 재생성
- **대화 검색** — 저장된 채팅 세션 검색
- **MCP JSON 편집기** — 실시간 검증, 자동 포매팅, 괄호 매칭, 템플릿
- **노트 변경·MCP 도구 실행 확인** — 파일 변경 도구와 모든 MCP 도구를 실행하기 전에 승인 (기본 켜짐)
- **답변은 웹에서 아무것도 불러오지 않음** — 답변 속 이미지·임베드는 링크로, 자원을 불러오는 HTML 은 글자로, 다른 플러그인이 실행하는 코드 블록(`dataviewjs` 등)은 일반 코드로 보입니다. 숨은 지시가 노트 내용을 이미지 주소에 담아 내보낼 수 없습니다
- **컨텍스트 윈도우 관리** — 자동 토큰 트리밍

## 설치

옵시디언 **1.13.2 이상**에서 PC·휴대폰·태블릿을 지원합니다.

Obsidian 1.13 이상의 설정 검색에서 현재 백엔드에 표시되는 설정을 찾을 수 있습니다. 이전 Obsidian에서는 기존 설정 화면을 사용합니다.

### BRAT (권장)

1. [BRAT](https://github.com/TfTHacker/obsidian42-brat) 플러그인 설치
2. BRAT 설정에서 레포지토리 URL 추가: `https://github.com/teinam/obsidian-agent-llms`
3. 플러그인 활성화

### 수동 설치

1. 최신 [Release](../../releases)에서 `main.js`, `styles.css`, `manifest.json` 다운로드
2. 볼트의 `.obsidian/plugins/agent-llms/` 폴더에 복사
3. 설정 → 커뮤니티 플러그인에서 활성화

### 이전 버전에서 업그레이드

0.4.0에서 플러그인 ID가 `ai-assistant`에서 `agent-llms`로 바뀌었습니다. 구 ID는 옵시디언 커뮤니티 플러그인 목록에 등록된 다른 플러그인(`qgrail/obsidian-ai-assistant`)이 이미 쓰고 있어서, 옵시디언 업데이터가 이 플러그인 폴더를 그쪽으로 착각해 덮어써버렸습니다. 새 ID는 등록된 곳이 없습니다.

- **새 플러그인을 켜기 전에 기존 플러그인을 먼저 비활성화하세요.** 둘이 동시에 켜져 있으면 기존 플러그인이 인덱스를 저장하는 도중 새 플러그인이 같은 파일을 읽어 불완전한 복사가 생길 수 있습니다(재인덱싱으로 복구되지만 시간이 걸립니다).
- **플러그인 폴더가 달라지므로 재설치가 필요합니다.** BRAT을 쓰신다면 기존 항목을 제거하고 다시 추가하세요. 마이그레이션 알림이 뜨기 전까지는 구 폴더를 지우지 마세요 — 설정을 그 폴더에서 복사해 옵니다.
- **설정(`data.json`)**, 볼트 인덱스, 채팅 기록, 세션, MCP 설정, 자격증명은 **첫 실행 시 자동으로 복사됩니다**. 백엔드 선택, 모델, 리전, Second Brain 설정, 커스텀 스킬이 모두 그대로 유지됩니다. 구 파일은 지우지 않고 남겨두므로 이전 버전으로 되돌려도 그대로 동작합니다.
- **사이드바를 한 번 다시 열어야 합니다.** 옵시디언이 워크스페이스 레이아웃에 뷰 식별자를 기록하는데, 이 값은 플러그인이 대신 옮길 수 없습니다.
- 복사가 끝나면 알림이 뜹니다. **그 뒤에 `.obsidian/plugins/ai-assistant/` 폴더를 삭제하세요** — 덮어쓰기 업데이트가 이미 실행됐다면 그 폴더에는 이 플러그인이 아니라 남의 플러그인 코드가 들어 있습니다. 구 데이터 파일(`.ai-assistant-*.json`, `.bedrock-assistant-*.json`)도 더 이상 쓰이지 않으니 볼트 용량이 신경 쓰이면 수동으로 지워도 됩니다. 인덱스 파일은 임베딩 때문에 수십 MB일 수 있습니다.

`kiro-edition`(Assistant Kiro)을 쓰셨다면 같은 절차가 적용됩니다. 이 에디션은 0.3.0에서 main으로 통합되었고, `.assistant-kiro-*.json` 데이터도 자동으로 복사됩니다.

## 빠른 시작

### 1. AI 백엔드 선택

설정 → Agent LLMs → **AI 백엔드**:

- **Bedrock** — AWS Bedrock(Claude 등 Bedrock 호스팅 모델)
- **Gemini** — Google Gemini. [Google AI Studio](https://aistudio.google.com/)에서 API 키 필요
- **OpenAI** — OpenAI 또는 OpenAI 호환 엔드포인트
- **Ollama** — 로컬 Ollama 서버

백엔드를 전환하면 사이드바 아이콘, 모델 목록, 브랜딩이 동적으로 업데이트됩니다.

> **지원 백엔드 기준:** 이 플러그인은 볼트 검색(Graph RAG)에 임베딩을 사용하므로, 임베딩 API를 제공하는 벤더만 백엔드로 지원합니다. Anthropic 직접 API는 임베딩 엔드포인트가 없어 제외했습니다 — Claude 모델은 Bedrock 백엔드로 사용하세요.

### 2. 자격증명 구성

**Bedrock:** AWS Region을 설정하고 인증을 구성합니다. PC는 **인증 방식**에서 **SSO / Roles Anywhere (PC)**(`~/.aws/config` 프로필 이름 입력, Roles Anywhere를 먼저 시도하고 다음에 SSO) 또는 **API 키**(AWS 콘솔 → Bedrock → API keys) 탭을 고릅니다. 고른 방식으로만 인증하고, 실패해도 다른 방식으로 넘어가지 않습니다. 모바일은 **Bedrock API 키**만 씁니다. 플러그인은 API 키를 자동 갱신하지 않으므로 만료되면 비밀의 값을 교체해야 합니다.

키 발급, 모델 접근 확인, 여러 기기에서 사용하기: [Bedrock 설정 가이드](docs/bedrock-setup-kr.md)

> 설정에 입력한 프로필과 키만 사용합니다. `[default]` 프로필·환경변수 같은 AWS SDK 기본 자격증명 체인으로는 넘어가지 않습니다.

필수 IAM 권한:

- `bedrock:InvokeModelWithResponseStream`
- `bedrock:InvokeModel`
- `bedrock:ListFoundationModels`
- `bedrock:ListInferenceProfiles`
- `bedrock:CallWithBearerToken` (API 키 사용 시)

**Gemini:** [Google AI Studio](https://aistudio.google.com/)에서 발급한 API 키를 담은 비밀을 고르거나 새로 만들기

**OpenAI:** API 키를 담은 비밀을 고르거나 새로 만들기. OpenAI 호환 엔드포인트를 사용하려면 `/v1`을 포함한 base URL 설정. 비워두면 공식 API 사용. 공식 API는 모델 목록에 GPT-5.4/5.5 계열만, 호환 엔드포인트는 서버가 알려 주는 모델을 모두 보여 줍니다. 목록에 없는 모델은 옆 칸에 ID를 직접 입력하세요

**Ollama:** 서버 base URL 입력. 비워두면 `http://localhost:11434` 사용. API 키 불필요

> **키 보관:** API 키는 PC·모바일 모두 Obsidian 키체인(설정 → 키체인)에 보관합니다. 키 항목마다 비밀을 고르거나 새로 만들 수 있고, 볼트의 `data.json`에는 비밀의 이름만 저장합니다. 비밀은 볼트·기기별로 따로 저장되므로, 쓰는 기기와 볼트마다 같은 이름의 비밀을 만들어 주세요.

이전 버전이 저장한 키는 볼트를 처음 열 때 키체인으로 옮깁니다. PC의 자격증명 파일(Electron `userData`의 `agent-llms-credentials.json`), 모바일의 SecretStorage 단일 항목, `data.json`에 남은 키가 대상입니다. PC 파일은 같은 PC의 모든 볼트가 함께 쓰므로 지우지 않으며, 키를 옮긴 볼트는 파일을 다시 읽지 않습니다. OS 키체인이 잠겨 있으면 다음 실행에서 다시 시도합니다. 모바일에서 해독할 수 없는 PC 암호문은 PC 마이그레이션을 위해 `data.json`에 보존하며 API 키로 사용하지 않습니다.

### 3. 사이드바 열기

리본 아이콘을 누르거나 명령 팔레트에서 **어시스턴트 열기**를 실행합니다. PC와 모바일 모두 오른쪽 사이드바에서 열립니다.

### 4. 볼트 인덱싱 (선택)

채팅 헤더의 🔍을 클릭하거나 **볼트 인덱싱** 명령 실행. Graph RAG 검색과 볼트를 검색하는 Second Brain 도구에 필요합니다. `emerge`도 인덱스를 열거하므로 인덱스가 필요합니다. `architect`와 `update_index`는 볼트 파일 목록을 직접 읽으므로 인덱스 없이 작동합니다.

## 사용법

### 채팅

PC에서는 Enter로 전송합니다. 모바일에서는 Enter가 줄바꿈이며, 전송 버튼 또는 Ctrl/Cmd+Enter로 보냅니다. AI가 실시간 스트리밍으로 응답합니다. 도구 모음 버튼으로 컨텍스트 노트 첨부:

- 📎 현재 노트 첨부
- 🔍 파일 검색 후 첨부
- 📁 파일 선택기, 입력 영역으로 드래그앤드롭, 클립보드 붙여넣기로 PC의 텍스트 파일(`.md`·`.txt` 등)·이미지·PDF 첨부

입력 도구 모음의 웹 검색 토글(지구본 아이콘)은 검색 MCP(`fetch`, `exa`, `brave`)가 구성되어 있거나 네이티브 Google 검색 그라운딩이 있는 Gemini 백엔드일 때만 켜집니다. 그 외에는 알림이 표시되고 토글이 꺼진 상태로 유지됩니다.

모바일에서는 로컬 MCP를 실행하지 않으므로 이 토글은 Gemini의 네이티브 웹 검색에서만 사용할 수 있습니다.

### 추론 강도

설정 → Agent LLMs → **생성 설정** → **추론 강도**에서 모델의 추론 깊이를 설정합니다.

현재 값은 채팅창 하단 모델명 옆에 표시됩니다(예: `Opus 5.5 · high`). 채팅에서 `/effort high`로 바꾸거나, `/effort`만 입력해 현재 값과 모델이 받는 레벨을 확인할 수 있습니다. 이 명령은 모델에 보내지 않고 대화 기록에도 남지 않으며, 바꾼 값은 다음 요청부터 적용됩니다.

허용 값은 선택한 프로바이더와 모델에 따라 다릅니다(예: Bedrock의 Anthropic 모델은 `xhigh`와 `max` 허용, Gemini Pro 모델은 `low`와 `high`만 허용). 설정은 추론 강도를 지원하는 모델에만 표시되며, 지원하지 않는 모델로 요청 시 프로바이더의 기본 샘플링 동작으로 폴백합니다. 저장된 값이 허용되지 않는 모델로 전환하면 가장 가까운 허용 레벨로 클램프됩니다.

### Graph RAG 볼트 검색

노트를 청크로 나누고 임베딩한 후, 검색 시 최상위 매치의 아웃링크와 백링크를 순회하여 관련 이웃을 함께 가져옵니다. 사이드바 헤더의 검색 아이콘이나 `볼트 인덱싱` 명령으로 시작합니다. 편집된 파일은 자동으로 재인덱싱됩니다.

자세한 내용: [Graph RAG & Second Brain](docs/second-brain-kr.md)

### Second Brain 레이어

기존 노트를 기반으로 위키 노트를 생성하고 유지하는 레이어입니다.
**기본적으로 꺼져 있습니다** — 설정 → Second Brain에서 명시적으로 활성화하세요.

- 읽기 전용 도구(challenge, connect, emerge, reconcile)는 노트를 생성하지 않고 분석만 반환합니다
- 생성 도구(synthesize, architect 등)는 설정한 위키 폴더 내부에만 씁니다
- 생성된 영역은 `<!-- @generated:KEY -->` 마커로 감싸지므로, 재생성해도 **같은 파일에 직접 작성한 노트는 보존됩니다**

**빠르게 시작하기:** 볼트 인덱싱 → Second Brain 활성화 → "주제 종합"이나 채팅 요청으로 위키 노트 만들기 → "위키 전체 링크 제안"으로 엮기 → 스케줄러로 목록·Knowledge Gaps 자동 갱신. 단계별 안내: [빠르게 시작하기](docs/second-brain-kr.md#빠르게-시작하기). 설정 → Second Brain 맨 위에도 같은 순서가 있습니다.

자세한 내용: [Graph RAG & Second Brain](docs/second-brain-kr.md)

### 웹 클리퍼

채팅 입력 위 액션 도구 모음의 지구본 아이콘(🌐) → URL 입력. 페이지를 가져와 번역(필요 시)하고 마크다운 노트로 요약합니다.

생성된 프론트매터는 네 개 필드를 포함합니다: `source`(URL), `created`(날짜), `type: web-clip`, `tags: [web-clip]`

### P.A.R.A 정리

1. 설정 → Agent LLMs → **볼트 관리** 섹션으로 이동
2. **P.A.R.A 설정하기** 버튼 클릭. 볼트 루트에 있는 노트 수를 먼저 보여 주고, **시작**을 누르기 전에는 아무것도 바꾸지 않습니다
3. **시작**을 누르면 없는 루트 폴더(`01. Projects`, `02. Areas`, `03. Resources`, `04. Archives`)를 만들고, 현재 설정된 AI 모델이 루트에 있는 노트마다 옮길 폴더를 제안합니다. 폴더 안에 있는 노트는 건드리지 않고, 이 단계에서는 노트를 옮기지 않습니다
4. **제안 검토**에서 옮길 노트를 체크(또는 **모두 선택**)하고 확인합니다. 링크는 Obsidian 설정에 따라 함께 고쳐집니다
5. 이동을 되돌리려면 **마지막 AI 변경 되돌리기** 명령을 실행합니다

### MCP 서버 (PC 전용)

설정 → MCP Servers → Edit Config:

```json
{
  "mcpServers": {
    "fetch": {
      "command": "docker",
      "args": ["run", "-i", "--rm", "mcp/fetch"]
    }
  }
}
```

`uvx`(Python)와 `docker` 모두 지원됩니다. 도구 결과가 10만 자를 넘으면 앞부분만 넣고, 잘렸다고 결과에 표시합니다.

서버에 필요한 API 키, 프록시, `DOCKER_HOST` 등은 해당 서버의 `env`에 명시하세요. 부모 프로세스의 전체 환경은 상속하지 않습니다. `env` 값은 볼트의 `.obsidian/plugins/agent-llms/mcp.json`에 저장되므로, 이 파일에 입력하는 비밀값의 동기화 범위를 직접 관리해야 합니다. AI 백엔드 키의 로컬 암호화 저장과는 별개입니다.

설정의 **노트 변경·MCP 도구 실행 확인**은 모든 MCP 도구 호출 전에 도구 이름과 입력을 보여 줍니다(기본 켜짐). 클리핑한 웹 페이지처럼 AI 가 읽는 글에 지시가 숨어 있을 수 있으니, 모든 출처를 믿을 때가 아니면 켜 두세요. **다음부터 묻지 않고 실행**은 실행을 눌렀을 때만 적용되고 거부할 때는 적용되지 않습니다. **모두 종료**는 초기화 중인 서버도 취소합니다.

## 네트워크 사용

이 플러그인은 다음 외부 서비스에 네트워크 요청을 보냅니다:

- **AWS Bedrock API** — Bedrock 백엔드 사용 시 채팅, 임베딩, 모델 목록 조회를 위해 AWS Bedrock 엔드포인트로 요청. 구체적인 리전 엔드포인트는 설정한 AWS Region에 따라 다릅니다(예: `bedrock-runtime.us-east-1.amazonaws.com`)
- **Google Gemini API** — Gemini 백엔드 사용 시 채팅, 임베딩, 모델 목록 조회를 위해 `generativelanguage.googleapis.com`으로 요청
- **OpenAI API** — OpenAI 백엔드 사용 시 채팅, 임베딩, 모델 목록 조회를 위해 `https://api.openai.com/v1` 또는 설정한 OpenAI 호환 base URL로 요청
- **Ollama** — Ollama 백엔드 사용 시 Ollama 서버(기본 `http://localhost:11434`)로 요청. 다른 곳을 가리키지 않는 한 로컬입니다
- **웹 클리퍼** — 웹 클리퍼 기능 사용 시 요약을 위해 대상 URL을 가져옵니다
- **MCP 서버 (PC 전용)** — MCP 서버가 구성되어 있으면 stdio를 통해 로컬에서 실행된 MCP 서버 프로세스와 통신합니다
- **후원 배너** — 설정 화면이나 한 번 뜨는 1.0.0 업데이트 안내 창을 열면 `cdn.buymeacoffee.com`에서 후원 버튼 이미지를 불러옵니다

서드파티 분석 또는 추적 서비스로는 데이터를 전송하지 않습니다.

## 시스템 접근

프로세스 실행·볼트 밖 파일 접근·MCP 환경 변수는 PC에서만 사용합니다. API 키는 모든 기기에서 Obsidian 키체인에 보관하며, 볼트·클립보드 접근은 공통입니다. MCP 서버 자체의 권한은 별도로 적용됩니다.

- **프로세스 실행**(`child_process.spawn`) — 저장한 MCP 설정을 시작·재연결할 때 지정한 명령을 `shell: false`로 실행합니다. 플러그인이 셸을 자동으로 끼우지는 않지만, 명령 자체나 인자로 지정한 스크립트의 파일·네트워크 접근을 격리하는 샌드박스는 아닙니다. 서버 설정이 없으면 실행하지 않습니다. 중지 후 3초 동안 종료되지 않은 직접 자식 프로세스에는 강제 종료 신호를 보냅니다.
- **볼트 밖 파일 접근**(Node `fs`) — 이전 버전은 AI 백엔드 키를 Electron `userData`의 `agent-llms-credentials.json`에 암호화해 저장했습니다. 플러그인은 이 파일을 볼트마다 한 번 읽어 키를 Obsidian 키체인으로 옮기며, 파일을 고치거나 지우지 않습니다. 구 플러그인 ID의 자격증명 파일은 그 전에 같은 디렉터리 안에서 복사합니다. MCP 실행 파일 검색은 Node의 `spawn`과 `PATH` 처리에 맡깁니다.
- **환경 변수** — MCP에는 `PATH`, `HOME`, `USERPROFILE`, `APPDATA`, `LOCALAPPDATA`, `SYSTEMROOT`, `SYSTEMDRIVE`, `COMSPEC`, `PATHEXT`, `TMPDIR`, `TMP`, `TEMP`, `LANG`, `LC_ALL`, `LC_CTYPE`만 기본 상속합니다. 여기에 서버별 `env`를 덮어씁니다. 그 밖의 토큰·런타임 옵션은 자동 전달하지 않습니다. 서버가 명시적으로 받은 값의 사용·전송은 그 서버에 달려 있습니다.
- **볼트 전체 탐색** — 검색, Graph RAG 인덱싱, Second Brain, 파일 선택기에 Obsidian의 파일 목록 API를 사용합니다. 인덱싱은 대상 노트와 지원 텍스트 첨부를 청크로 나눠 **설정한 임베딩 API에 전송**합니다. 채팅에 첨부하거나 도구로 읽은 내용도 모델 요청에 포함될 수 있습니다. 로컬 Ollama를 제외한 외부 엔드포인트 사용 시 해당 내용은 기기 밖으로 나갑니다.
- **클립보드** — 메시지 복사 버튼을 누를 때 쓰고 채팅 입력창에 붙여넣을 때 읽습니다. 복사가 완료된 뒤에만 성공 표시를 보여주며, 실패하면 알림을 표시합니다.

모바일 지원과 검증 범위는 [모바일 지원 안내](docs/mobile-support.md), 이전 변경은 [변경 이력](CHANGELOG.md)에 정리했습니다.

### 릴리스 검증

`0.7.6` 이후 릴리스 자산에는 GitHub artifact attestation이 붙습니다. 다음 명령으로 이 저장소의 소스에서 빌드됐는지 확인할 수 있습니다.

```bash
gh attestation verify main.js --repo TeiNam/obsidian-agent-llms
```

## PC·모바일 지원

채팅·볼트 검색·노트 편집·Graph RAG·Second Brain은 PC와 모바일에서 같은 코드를 사용합니다. 로컬 MCP 서버 실행과 MCP 설정은 PC에서만 제공됩니다.

모바일에서 Ollama를 사용하려면 접근 가능한 서버 주소를 입력하세요. `localhost`는 휴대폰·태블릿 자체를 가리킵니다. 장시간 인덱싱·에이전트 작업은 앱을 전면에 둔 상태에서 실행하세요. [기기별 키 설정과 점검 안내](docs/mobile-support.md)를 참고하세요.

## 라이선스

[MIT](LICENSE)
