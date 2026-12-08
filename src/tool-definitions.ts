// 모델에게 보내는 도구 정의(TOOLS) — 이름·설명·입력 스키마와, 그 스키마로 하는 문자열 인자 검사
//
// 실행은 obsidian-tools.ts 의 ToolExecutor 가 맡는다. 실행과 확인 모달 미리보기(tool-change-preview.ts)가
// 같은 invalidStringArgs 로 인자를 검사한다.

import type { ToolDefinition } from "./types";

// Obsidian 제어 도구 목록
export const TOOLS: ToolDefinition[] = [
  {
    name: "search_vault",
    description:
      "볼트에서 시맨틱 검색을 수행합니다. 사용자의 노트 중 질문과 관련된 내용을 찾습니다. " +
      "folder/tags/수정 기간/프론트매터 속성으로 후보를 좁힐 수 있습니다 — \"지난달 회의록\", " +
      "\"Projects 폴더의 노트\", \"#urgent 태그\", \"status=active\" 같은 요청에 사용하세요. " +
      "날짜는 시스템 프롬프트의 현재 날짜를 기준으로 직접 계산해 YYYY-MM-DD로 넘기세요.",
    input_schema: {
      type: "object",
      properties: {
        query: { type: "string", description: "검색 쿼리" },
        limit: { type: "number", description: "결과 수 (기본값: 10, 1~100)" },
        folder: {
          type: "string",
          description: "이 폴더와 그 하위만 검색 (예: \"Projects\"). 생략하면 볼트 전체.",
        },
        tags: {
          type: "array",
          items: { type: "string" },
          description: "이 태그 중 하나라도 가진 노트만 (OR). 선행 # 유무와 대소문자는 무관.",
        },
        modifiedAfter: {
          type: "string",
          description: "이 날짜(포함) 이후에 수정된 노트만. \"YYYY-MM-DD\".",
        },
        modifiedBefore: {
          type: "string",
          description: "이 날짜(포함)까지 수정된 노트만. \"YYYY-MM-DD\".",
        },
        properties: {
          type: "array",
          items: { type: "string" },
          description:
            "프론트매터 속성 조건(AND). 예: [\"status=active\", \"type=meeting\", \"confidence>=0.8\"]. 지원 연산자: =, !=, >, >=, <, <=, ~.",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "read_note",
    description: "특정 노트의 전체 내용을 읽습니다. 첫 줄의 경로 안내는 메타정보이며, 빈 줄 다음부터가 실제 본문입니다.",
    input_schema: {
      type: "object",
      properties: {
        path: { type: "string", description: "노트 파일 경로 (예: folder/note.md)" },
      },
      required: ["path"],
    },
  },
  {
    name: "create_note",
    description: "새 노트를 생성합니다.",
    input_schema: {
      type: "object",
      properties: {
        path: { type: "string", description: "생성할 파일 경로" },
        content: { type: "string", description: "노트 내용 (마크다운)" },
      },
      required: ["path", "content"],
    },
  },
  {
    name: "edit_note",
    description: "기존 노트의 내용을 수정합니다. 먼저 read_note로 원문을 읽고, 경로 안내를 제외한 본문에서 find를 정확히 복사하세요. find/replace는 일치하는 모든 텍스트를 교체하고, content만 사용하면 전체를 덮어씁니다. 불일치 시 같은 파일을 다시 읽고 재시도하세요.",
    input_schema: {
      type: "object",
      properties: {
        path: { type: "string", description: "수정할 파일 경로" },
        content: { type: "string", description: "전체 교체 시 새 내용 (find/replace 미사용 시)" },
        find: { type: "string", description: "실제 본문에서 줄바꿈·공백까지 정확히 복사한 기존 텍스트 (경로 안내·검색 발췌 제외)" },
        replace: { type: "string", description: "새로 바꿀 텍스트 (부분 수정 시)" },
      },
      required: ["path"],
    },
  },
  {
    name: "append_to_note",
    description: "기존 노트 끝에 내용을 추가합니다.",
    input_schema: {
      type: "object",
      properties: {
        path: { type: "string", description: "파일 경로" },
        content: { type: "string", description: "추가할 내용" },
      },
      required: ["path", "content"],
    },
  },
  {
    name: "list_files",
    description: "볼트의 파일/폴더 목록을 반환합니다.",
    input_schema: {
      type: "object",
      properties: {
        folder: { type: "string", description: "폴더 경로 (비어있으면 루트)" },
      },
    },
  },
  {
    name: "get_active_note",
    description: "현재 열려있는 노트의 경로와 내용을 반환합니다. 첫 줄의 경로 안내는 메타정보이며, 빈 줄 다음부터가 실제 본문입니다.",
    input_schema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "open_note",
    description: "특정 노트를 에디터에서 엽니다.",
    input_schema: {
      type: "object",
      properties: {
        path: { type: "string", description: "열 파일 경로" },
      },
      required: ["path"],
    },
  },
  {
    name: "list_templates",
    description: "설정된 템플릿 폴더에서 사용 가능한 템플릿 목록을 반환합니다.",
    input_schema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "save_template",
    description: "새 템플릿을 생성하여 템플릿 폴더에 저장합니다. 사용자가 원하는 양식을 자연어로 설명하면 마크다운 템플릿을 만들어 저장합니다. 템플릿에는 {{placeholder}} 형식의 치환 변수를 사용하세요.",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string", description: "템플릿 파일명 (.md 확장자 제외)" },
        content: { type: "string", description: "템플릿 내용 (마크다운). {{변수명}} 형식으로 치환할 부분을 표시" },
      },
      required: ["name", "content"],
    },
  },
  {
    name: "apply_template",
    description: "기존 템플릿을 불러와서 내용을 채워 새 노트를 생성합니다. 템플릿의 {{placeholder}}를 실제 값으로 치환합니다.",
    input_schema: {
      type: "object",
      properties: {
        template_name: { type: "string", description: "사용할 템플릿 파일명 (.md 확장자 제외)" },
        output_path: { type: "string", description: "생성할 노트 경로 (예: folder/note.md)" },
        variables: {
          type: "object",
          description: "템플릿 변수 치환 맵 (예: {\"제목\": \"회의록\", \"날짜\": \"2025-01-01\"})",
        },
      },
      required: ["template_name", "output_path"],
    },
  },
  {
    name: "move_file",
    description: "파일 또는 폴더를 다른 위치로 이동하거나 이름을 변경합니다. 대상 폴더가 없으면 자동으로 생성합니다.",
    input_schema: {
      type: "object",
      properties: {
        source_path: { type: "string", description: "이동할 파일/폴더의 현재 경로 (예: inbox/note.md)" },
        destination_path: { type: "string", description: "이동할 목적지 경로 (예: Projects/note.md)" },
      },
      required: ["source_path", "destination_path"],
    },
  },
  {
    name: "delete_file",
    description: "파일 또는 폴더를 삭제합니다. 폴더의 경우 하위 내용도 함께 삭제됩니다. 삭제된 항목은 옵시디언 휴지통(.trash)으로 이동합니다.",
    input_schema: {
      type: "object",
      properties: {
        path: { type: "string", description: "삭제할 파일/폴더 경로 (예: old-notes/draft.md)" },
      },
      required: ["path"],
    },
  },
  // === Second Brain Layer 도구 (옵트인) ===
  {
    name: "create_wiki_note",
    description:
      "Second Brain 위키 폴더에 AI-first 규격 노트를 생성합니다(프론트매터 + '## For future AI' 프리앰블). Second Brain 기능이 활성화되어 있어야 하며, 위키 폴더 밖 경로는 거부됩니다.",
    input_schema: {
      type: "object",
      properties: {
        title: { type: "string", description: "노트 제목 (파일명으로 사용)" },
        body: { type: "string", description: "노트 본문 (마크다운). 다른 노트 참조는 [[노트명]] wikilink 형식 사용" },
        category: {
          type: "string",
          description: "카테고리 (entities | concepts | projects). 그 외 값은 위키 루트에 생성",
        },
        meta: {
          type: "object",
          description: "AI-first 메타데이터 (recency, confidence, valid_from, learned_at, source, tags)",
        },
      },
      required: ["title", "body"],
    },
  },
  {
    name: "update_index",
    description:
      "Second Brain 위키 폴더의 노트를 수집하여 index.md 카탈로그를 갱신합니다. 사용자가 직접 추가한 메모(User_Region)는 보존됩니다. Second Brain 기능이 활성화되어 있어야 합니다.",
    input_schema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "synthesize_topic",
    description:
      "특정 주제로 볼트를 검색해 관련 노트들의 패턴을 하나의 종합 노트로 모읍니다. 검색 결과가 없으면 노트를 생성하지 않습니다. 재실행 시 사용자가 추가한 주석은 보존됩니다(synthesis 블록만 갱신). Second Brain 기능이 활성화되어 있어야 합니다.",
    input_schema: {
      type: "object",
      properties: {
        topic: { type: "string", description: "종합할 주제 또는 태그" },
      },
      required: ["topic"],
    },
  },
  {
    name: "reconcile_topic",
    description:
      "특정 주제로 볼트를 검색해 노트 간 서로 상충하는 진술(모순)을 점검하고 리포트로 제시합니다. 어떤 노트도 수정하지 않으며(비파괴), 정정안은 사용자 승인 전까지 반영되지 않습니다. 검색 결과나 모순이 없으면 안내만 반환합니다. Second Brain 기능이 활성화되어 있어야 합니다.",
    input_schema: {
      type: "object",
      properties: {
        topic: { type: "string", description: "모순을 점검할 주제 또는 태그" },
      },
      required: ["topic"],
    },
  },
  {
    name: "architect",
    description:
      "코드베이스 구조(폴더/모듈/진입점)를 스캔하여 아키텍처 노트(Architecture.md)를 생성/갱신합니다. overview/modules/decisions 섹션을 각각 sentinel 블록으로 기록하므로, 재실행 시 사용자가 추가한 메모는 보존됩니다. 볼트 밖 경로는 거부됩니다. Second Brain 기능이 활성화되어 있어야 합니다.",
    input_schema: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "스캔할 볼트 상대 경로(예: src). 미입력 시 볼트 전체를 스캔",
        },
      },
    },
  },
  {
    name: "challenge",
    description:
      "주장(claim)을 받아 볼트의 과거 노트를 검색하고, 그 노트들을 근거로 주장의 허점·반례·전제를 비판적으로 검토한 반론을 반환합니다. 기본적으로 노트를 생성·수정하지 않습니다(읽기 전용). Second Brain 기능이 활성화되어 있어야 합니다.",
    input_schema: {
      type: "object",
      properties: {
        claim: { type: "string", description: "비판적으로 검토할 현재 주장" },
      },
      required: ["claim"],
    },
  },
  {
    name: "connect",
    description:
      "두 주제(topicA, topicB)를 각각 검색해 노트 집합을 교차 컨텍스트로 묶고, 두 주제를 잇는 공통점·긴장·연결 아이디어를 도출하여 반환합니다. 기본적으로 노트를 생성·수정하지 않습니다(읽기 전용). Second Brain 기능이 활성화되어 있어야 합니다.",
    input_schema: {
      type: "object",
      properties: {
        topicA: { type: "string", description: "연결할 첫 번째 주제" },
        topicB: { type: "string", description: "연결할 두 번째 주제" },
      },
      required: ["topicA", "topicB"],
    },
  },
  {
    name: "emerge",
    description:
      "최근 N일(days) 이내에 수정된 노트들을 인덱스에서 모아, 아직 이름 붙지 않은(미명명) 떠오르는 패턴·주제·연결을 발견하여 제시합니다. 검색이 아니라 인덱스 전체 항목을 사용합니다. 기본적으로 노트를 생성·수정하지 않습니다(읽기 전용). Second Brain 기능이 활성화되어 있어야 합니다.",
    input_schema: {
      type: "object",
      properties: {
        days: { type: "number", description: "최근 일수(0 이하/비정수는 1 이상 정수로 보정)" },
      },
      required: ["days"],
    },
  },
];

/**
 * 스키마가 문자열로 정한 인자 중 빠졌거나(required) 문자열이 아닌 키를 찾는다.
 *
 * 모델 입력은 신뢰할 수 없다. 문자열 자리에 배열이 오면 `split([])`가 빈 구분자로 동작해
 * 빈 find 가드를 우회하고 노트를 글자 단위로 쪼갠다. 빠진 content는 `"\n" + undefined`로
 * 본문에 "undefined"를 남긴다. 문자열이 아닌 인자는 도구별 검증(normalizeSearchFilter 등)에 맡긴다.
 */
export function invalidStringArgs(toolName: string, input: Record<string, unknown>): string[] {
  const schema = TOOLS.find((tool) => tool.name === toolName)?.input_schema as
    | { properties?: Record<string, { type?: string }>; required?: string[] }
    | undefined;
  const required = schema?.required ?? [];
  return Object.entries(schema?.properties ?? {})
    .filter(([, prop]) => prop.type === "string")
    .map(([key]) => key)
    .filter((key) =>
      input[key] === undefined ? required.includes(key) : typeof input[key] !== "string"
    );
}
