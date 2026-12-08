// edit_note 의 새 본문 계산 — 실제 수정(ToolExecutor.editNote)과 확인 모달 미리보기가 같이 쓴다
//
// 둘이 따로 계산하면 미리보기가 실제로 일어날 일과 어긋난다. 읽기·쓰기·Notice·반환 문구는 호출자 몫이다.

export interface NoteEditInput {
  content?: string;
  find?: string;
  replace?: string;
}

/** 지금 본문에 edit_note 를 적용한 결과. count 는 find/replace 로 바꾼 곳 수다(전체 교체는 1). */
export type NoteEditPlan =
  | { status: "changed"; content: string; count: number }
  | { status: "unchanged" }
  | { status: "notFound" }
  | { status: "invalid"; error: "findReplacePairRequired" | "findEmpty" | "editParamsRequired" };

/**
 * 모델이 LF로 보낸 find/replace를 CRLF 노트의 줄바꿈에 맞춘다.
 *
 * 디스크 원문이 CRLF(Windows, git autocrlf)면 LF로 복사한 여러 줄 find가 한 번도 일치하지
 * 않아, 불일치 안내대로 다시 읽고 재시도해도 계속 실패한다. find가 그대로 일치하면 건드리지
 * 않는다 — 줄바꿈이 섞인 노트에서 원래 맞던 입력을 깨지 않기 위해서다.
 */
function matchLineEndings(
  text: string,
  find: string,
  replace: string
): { find: string; replace: string } {
  if (!text.includes("\r\n")) return { find, replace };
  const toCrlf = (value: string) => value.replace(/\r?\n/g, "\r\n");
  return { find: text.includes(find) ? find : toCrlf(find), replace: toCrlf(replace) };
}

/** find/replace 는 일치하는 모든 텍스트를 바꾸고, content 만 오면 본문 전체를 바꾼다. */
export function planNoteEdit(current: string, { content, find, replace }: NoteEditInput): NoteEditPlan {
  if (find === undefined && replace === undefined) {
    if (content === undefined) return { status: "invalid", error: "editParamsRequired" };
    // 내용이 같으면 쓰지 않는다 — 성공으로 보고하면 모델이 고쳤다고 말한다.
    return content === current ? { status: "unchanged" } : { status: "changed", content, count: 1 };
  }
  // 한쪽만 오면 거부한다. 전체 교체로 떨어지면 content에 담긴 조각이 노트 전체를 대신한다.
  if (find === undefined || replace === undefined) {
    return { status: "invalid", error: "findReplacePairRequired" };
  }
  // 빈 find는 거부한다. `"abc".includes("")`가 항상 true라 아래 가드를 통과하고,
  // `split("").join(replace)`가 모든 문자 사이에 replace를 삽입해 노트를 파괴한다.
  if (find === "") return { status: "invalid", error: "findEmpty" };
  const edit = matchLineEndings(current, find, replace);
  if (!current.includes(edit.find)) return { status: "notFound" };
  if (edit.find === edit.replace) return { status: "unchanged" };
  const parts = current.split(edit.find);
  return { status: "changed", content: parts.join(edit.replace), count: parts.length - 1 };
}
