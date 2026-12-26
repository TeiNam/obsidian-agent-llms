# 네트워크 사용과 시스템 접근

[← README로 돌아가기](../README.ko.md)

[English](privacy-en.md) | [한국어](privacy-kr.md) | [日本語](privacy-ja.md)

플러그인이 무엇을 보내고, 읽고, 실행하는지 **1.1.1** 기준으로 정리했습니다.

## 네트워크 사용

이 플러그인은 다음 외부 서비스에 네트워크 요청을 보냅니다:

- **AWS Bedrock API** — Bedrock 백엔드 사용 시 채팅, 임베딩, 모델 목록 조회를 위해 AWS Bedrock 엔드포인트로 요청. 구체적인 리전 엔드포인트는 설정한 AWS Region에 따라 다릅니다(예: `bedrock-runtime.us-east-1.amazonaws.com`). SSO 프로필을 쓰면 AWS SDK가 임시 자격증명을 받으려고 IAM Identity Center에도 요청합니다
- **Google Gemini API** — Gemini 백엔드 사용 시 채팅, 임베딩, 모델 목록 조회를 위해 `generativelanguage.googleapis.com`으로 요청
- **OpenAI API** — OpenAI 백엔드 사용 시 채팅, 임베딩, 모델 목록 조회를 위해 `https://api.openai.com/v1` 또는 설정한 OpenAI 호환 base URL로 요청
- **Ollama** — Ollama 백엔드 사용 시 Ollama 서버(기본 `http://localhost:11434`)로 요청. 다른 곳을 가리키지 않는 한 로컬입니다
- **웹 클리퍼** — 웹 클리퍼 기능 사용 시 요약을 위해 대상 URL을 가져옵니다
- **MCP 서버 (PC 전용)** — MCP 서버가 구성되어 있으면 stdio를 통해 로컬에서 실행된 MCP 서버 프로세스와 통신합니다
- **후원 배너** — 설정 화면이나 업데이트 뒤 한 번 뜨는 안내 창을 열면 `cdn.buymeacoffee.com`에서 후원 버튼 이미지를 불러옵니다

서드파티 분석 또는 추적 서비스로는 데이터를 전송하지 않습니다.

## 시스템 접근

프로세스 실행·볼트 밖 파일 접근·MCP 환경 변수는 PC에서만 사용합니다. API 키는 모든 기기에서 Obsidian 키체인에 보관하며, 볼트·클립보드 접근은 공통입니다. MCP 서버 자체의 권한은 별도로 적용됩니다.

- **프로세스 실행**(`child_process.spawn`) — 저장한 MCP 설정을 시작·재연결할 때 지정한 명령을 `shell: false`로 실행합니다. 플러그인이 셸을 자동으로 끼우지는 않지만, 명령 자체나 인자로 지정한 스크립트의 파일·네트워크 접근을 격리하는 샌드박스는 아닙니다. 서버 설정이 없으면 실행하지 않습니다. 중지 후 3초 동안 종료되지 않은 직접 자식 프로세스에는 강제 종료 신호를 보냅니다.
- **볼트 밖 파일 접근**(Node `fs`) — Bedrock에 AWS 프로필을 입력하면 AWS SDK가 `~/.aws`에서 그 프로필(SSO 캐시 포함)을 읽고, 프로필에 `credential_process`가 있으면 그 명령을 실행합니다. 이전 버전은 AI 백엔드 키를 Electron `userData`의 `agent-llms-credentials.json`에 암호화해 저장했습니다. 플러그인은 이 파일을 볼트마다 한 번 읽어 키를 Obsidian 키체인으로 옮기며, 파일을 고치거나 지우지 않습니다. 구 플러그인 ID의 자격증명 파일은 그 전에 같은 디렉터리 안에서 복사합니다. MCP 실행 파일 검색은 Node의 `spawn`과 `PATH` 처리에 맡깁니다.
- **환경 변수** — MCP에는 `PATH`, `HOME`, `USERPROFILE`, `APPDATA`, `LOCALAPPDATA`, `SYSTEMROOT`, `SYSTEMDRIVE`, `COMSPEC`, `PATHEXT`, `TMPDIR`, `TMP`, `TEMP`, `LANG`, `LC_ALL`, `LC_CTYPE`만 기본 상속합니다. 여기에 서버별 `env`를 덮어씁니다. 그 밖의 토큰·런타임 옵션은 자동 전달하지 않습니다. 서버가 명시적으로 받은 값의 사용·전송은 그 서버에 달려 있습니다.
- **볼트 전체 탐색** — 검색, Graph RAG 인덱싱, Second Brain, 파일 선택기에 Obsidian의 파일 목록 API를 사용합니다. 인덱싱은 대상 노트와 지원 텍스트 첨부를 청크로 나눠 **설정한 임베딩 API에 전송**합니다. 채팅에 첨부하거나 도구로 읽은 내용도 모델 요청에 포함될 수 있습니다. 로컬 Ollama를 제외한 외부 엔드포인트 사용 시 해당 내용은 기기 밖으로 나갑니다.
- **클립보드** — 메시지 복사 버튼을 누를 때 쓰고 채팅 입력창에 붙여넣을 때 읽습니다. 복사가 완료된 뒤에만 성공 표시를 보여주며, 실패하면 알림을 표시합니다.

모바일 지원과 검증 범위는 [모바일 지원 안내](mobile-support.md), 이전 변경은 [변경 이력](../CHANGELOG.md)에 정리했습니다.

## 릴리스 검증

`0.7.6` 이후 릴리스 자산에는 GitHub artifact attestation이 붙습니다. 다음 명령으로 이 저장소의 소스에서 빌드됐는지 확인할 수 있습니다.

```bash
gh attestation verify main.js --repo TeiNam/obsidian-agent-llms
```
