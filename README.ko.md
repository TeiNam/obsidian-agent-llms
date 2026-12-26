<div align="center">

# Agent LLMs

**내 노트를 근거로 답하고, 고치기 전에 먼저 묻는 Obsidian AI 비서**

[![CI](https://github.com/TeiNam/obsidian-agent-llms/actions/workflows/ci.yml/badge.svg)](https://github.com/TeiNam/obsidian-agent-llms/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/TeiNam/obsidian-agent-llms)](https://github.com/TeiNam/obsidian-agent-llms/releases)
[![Obsidian](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2FTeiNam%2Fobsidian-agent-llms%2Fmain%2Fmanifest.json&query=%24.minAppVersion&prefix=v&suffix=%2B&label=Obsidian&logo=obsidian&logoColor=white&color=7C3AED)](https://community.obsidian.md/plugins/agent-llms)
[![License](https://img.shields.io/github/license/TeiNam/obsidian-agent-llms)](LICENSE)

![TypeScript](https://img.shields.io/badge/TypeScript-6.0-3178C6?logo=typescript&logoColor=white)
![Amazon Bedrock](https://img.shields.io/badge/Amazon_Bedrock-FF9900)
![Google Gemini](https://img.shields.io/badge/Google_Gemini-8E75B2?logo=googlegemini&logoColor=white)
![OpenAI](https://img.shields.io/badge/OpenAI-412991)
![Ollama](https://img.shields.io/badge/Ollama-000000?logo=ollama&logoColor=white)

[![Buy Me A Coffee](https://img.shields.io/badge/Buy%20Me%20A%20Coffee-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black)](https://buymeacoffee.com/teinam)

[빠른 시작](#빠른-시작) · [사용 안내](docs/guide-kr.md) · [개인정보](#개인정보와-네트워크-사용) · [플러그인 페이지](https://community.obsidian.md/plugins/agent-llms) · [변경 이력](CHANGELOG.md)

[English](README.md) · **한국어** · [日本語](README.ja.md)

<img src="docs/assets/demo.gif" alt="사이드바에서 백업을 어떻게 정했는지 묻자 비서가 볼트의 노트를 근거로 링크와 함께 답한다. 할 일을 추가해 달라고 하면 바뀔 내용을 먼저 보여 주고, Execute 를 누른 뒤에야 열린 노트에 할 일이 생긴다" width="800">

</div>

Agent LLMs는 Obsidian에 채팅 사이드바를 더한다. 볼트를 찾아 읽고, 근거로 쓴 노트를 밝히고, 부탁하면 노트도 고친다.
답이 이미 볼트 어딘가에 있는 사람, 그 노트를 어디로 보낼지 직접 고르고 싶은 사람을 위해 만들었다. Amazon Bedrock, Google Gemini, OpenAI, 내 컴퓨터의 Ollama 서버 중에서 고른다.

## 무엇이 좋은가

- **답을 확인할 수 있다.** 의미, 정확한 단어, 노트 사이의 링크를 함께 써서 찾는다. 답에는 노트 경로가 붙고, 맞는 노트가 없는 인용은 따로 표시한다.
- **채팅이 노트를 몰래 고치지 않는다.** 기본 설정에서는 바뀔 내용을 먼저 보여 주고 승인을 기다린다. 최근 AI 변경 20건은 그 뒤에 파일을 직접 고치지 않았다면 되돌릴 수 있다.
- **모델을 고를 수 있다.** 설정에서 네 가지 백엔드를 바꿔 쓴다. 내 컴퓨터의 Ollama를 쓰면 채팅과 인덱싱 요청이 컴퓨터 밖으로 나가지 않는다.
- **노트가 위키로 쌓인다.** 원할 때 켜는 Second Brain이 주제 요약, 결정 목록, 지식 공백 리포트를 한 폴더에 쓴다. 거기에 직접 덧붙인 글은 그대로 둔다.
- **볼트가 정돈된다.** P.A.R.A 정리가 폴더와 노트를 둘 자리를 제안하고, 체크한 것만 옮긴다.
- **PDF, 이미지, 웹 페이지도 다룬다.** 볼트의 PDF를 읽고, 첨부 파일을 받고, 웹 페이지를 요약 노트로 저장한다.
- **PC와 모바일에서 쓴다.** 채팅, 검색, 편집은 양쪽에서 된다. 로컬 MCP 서버는 PC에서만 된다.

## 빠른 시작

Obsidian **1.13.2 이상**과 AI 백엔드 하나가 필요하다. 플러그인은 무료지만 백엔드 사용료가 따로 나올 수 있다.

| 백엔드 | 필요한 것 | 요금 청구 |
|---|---|---|
| Amazon Bedrock | AWS 계정과 Bedrock API 키 또는 AWS 프로필([설정 가이드](docs/bedrock-setup-kr.md)) | AWS |
| Google Gemini | [Google AI Studio](https://aistudio.google.com/) API 키 | Google |
| OpenAI | API 키, 또는 OpenAI 호환 서버의 주소와 키 | OpenAI 또는 해당 서버 |
| Ollama | 채팅 모델과 임베딩 모델을 받아 둔 [Ollama](https://ollama.com/) 서버 | 내 컴퓨터에서 돌리면 없음 |

1. Obsidian에서 **설정 → 커뮤니티 플러그인 → 탐색**을 열고 **Agent LLMs**를 찾아 설치하고 활성화한다.
2. **설정 → Agent LLMs**를 연다. 처음에는 영어로 나오므로 **Language**에서 한국어를 고르고 Obsidian을 다시 시작한다. **AI 백엔드**를 고르고 키나 서버 주소를 넣은 뒤, 채팅 모델과 임베딩 모델을 고른다.
3. 명령 팔레트에서 **볼트 인덱싱**을 실행한다. 임베딩 모델에 노트를 몇 개 보내는지 보여 주고 확인을 기다린다.
4. **어시스턴트 열기**를 실행하고 직접 쓴 내용을 물어본다. 예: `내 노트에서 백업 계획을 어떻게 정했는지 찾아줘`

오른쪽 사이드바에 답이 실시간으로 나오고, 근거로 쓴 노트 경로가 함께 보인다.

<details>
<summary>BRAT이나 수동으로 설치하기</summary>

**BRAT**: [BRAT](https://github.com/TfTHacker/obsidian42-brat)을 설치하고 설정에 `https://github.com/TeiNam/obsidian-agent-llms`를 추가한 뒤 플러그인을 활성화한다.

**수동**: [최신 릴리스](https://github.com/TeiNam/obsidian-agent-llms/releases/latest)에서 `main.js`, `styles.css`, `manifest.json`을 받아 볼트의 `.obsidian/plugins/agent-llms/`에 넣고, **설정 → 커뮤니티 플러그인**에서 활성화한다.

예전 플러그인 ID `ai-assistant`(0.4.0 이전)를 쓰고 있었다면 [이전 버전에서 업그레이드](docs/guide-kr.md#이전-버전에서-업그레이드)를 먼저 읽는다.

</details>

## 요청이 처리되는 흐름

<div align="center">

<img src="docs/assets/workflow.ko.svg" alt="사이드바에서 요청하면 AI 모델이 필요한 것을 판단한다. 내 기록에 관한 질문이면 볼트에서 노트를 찾아 읽고, 일반 질문이면 바로 결과를 쓴다. 노트를 바꾸는 결과면 내가 승인하거나 거부한다. 승인하면 되돌릴 사본을 남기고 노트를 바꾸고, 거부하면 바꾸지 않는다. 마지막으로 근거 노트 경로가 붙은 답변을 확인한다." width="800">

</div>

답 하나에 이 과정을 최대 10번까지 되풀이한다. MCP 도구도 똑같이 승인을 받는다. **주제 종합**처럼 명령 팔레트에서 직접 실행한 명령은 다시 묻지 않고 위키 폴더에 쓴다.

## 이렇게 물어본다

| 요청 | 하는 일 |
|---|---|
| `이번 달 일일 노트를 요약해줘` | 날짜로 노트를 찾아 통째로 읽는다. 한 번에 50개까지 읽는다 |
| `status가 active이고 2026-12-01 이후인 노트는?` | 프론트매터 속성으로 거른다 |
| `이 할 일들을 열린 노트에 추가해줘` | 바뀔 내용을 보여 주고, 승인하면 쓴다 |
| `캐시 관련 결정을 위키 노트로 정리해줘` | 관련 노트를 모아 한 장으로 만든다(Second Brain 필요) |

## 개인정보와 네트워크 사용

분석이나 추적 기능은 없다. 보내고 읽는 것은 다음과 같다.

- **내가 고른 AI 백엔드로**: 메시지, 첨부 파일, 비서가 읽은 노트 내용을 보낸다. 열어 둔 노트는 기본으로 첨부되며 **현재 노트 자동 첨부**에서 끌 수 있다. 인덱싱할 때는 노트와 `.txt`, `.csv`, `.json`, `.html` 파일의 글을 같은 백엔드의 임베딩 모델로 보낸다.
- **그 밖의 주소로**: 클리핑하는 웹 페이지, 그리고 설정 화면과 업데이트 안내에 나오는 후원 버튼 이미지를 주는 `cdn.buymeacoffee.com`에 접속한다. 직접 추가한 MCP 서버는 따로 외부에 접속할 수 있다.
- **볼트 밖(PC만)**: AWS 프로필을 입력하면 AWS SDK가 `~/.aws`를 읽고, 그 프로필의 `credential_process`를 실행할 수 있다. 0.8.0 이전 버전이 Obsidian 앱 데이터 폴더에 저장한 키 파일을 볼트마다 한 번 읽고, 설정한 MCP 서버 명령을 실행한다.
- **키**: AI 백엔드 키는 볼트가 아니라 Obsidian 키체인에 보관한다. MCP 서버의 `env`에 넣은 값은 볼트의 `.obsidian/plugins/agent-llms/mcp.json`에 평문으로 저장된다.

클립보드와 환경 변수까지 포함한 전체 목록은 [네트워크 사용과 시스템 접근](docs/privacy-kr.md)에 있다.

## 문서

- [사용 안내](docs/guide-kr.md): 전체 기능, 백엔드별 설정, 추론 강도, 채팅이 볼트를 읽는 방식, MCP 서버
- [Graph RAG & Second Brain](docs/second-brain-kr.md): 검색이 노트 순위를 매기는 방식과 위키 도구
- [Bedrock 설정](docs/bedrock-setup-kr.md): 키, 모델 접근, IAM 권한
- [모바일 지원](docs/mobile-support.md)

버그나 제안은 [이슈](https://github.com/TeiNam/obsidian-agent-llms/issues)로 남긴다.

## 라이선스

[MIT](LICENSE)
