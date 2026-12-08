import { describe, it, expect } from "vitest";
import {
  normalizeDecision,
  effectiveStatus,
  parseDecisionReport,
  decisionKey,
  mergeLedger,
  buildDecisionPrompt,
  type DecisionEntry,
} from "./decisions";

function decision(overrides: Partial<DecisionEntry> = {}): DecisionEntry {
  return {
    decision: "Bedrock을 기본 백엔드로 쓴다",
    rationale: "임베딩과 채팅을 한 계정에서 쓴다",
    sources: ["Meetings/2026-09-01.md"],
    decidedOn: "2026-09-01",
    owner: "",
    due: "",
    status: "open",
    supersededBy: "",
    ...overrides,
  };
}

describe("normalizeDecision", () => {
  it("결정 문구와 출처가 있으면 유효하다", () => {
    const out = normalizeDecision({ decision: "A로 간다", sources: ["a.md"] });

    expect(out?.decision).toBe("A로 간다");
    expect(out?.sources).toEqual(["a.md"]);
    // 모르는 값은 채우지 않는다.
    expect(out?.owner).toBe("");
    expect(out?.status).toBe("open");
  });

  it("출처가 없으면 무효다", () => {
    // 검증할 수 없는 항목이 쌓이면 원장 전체를 믿을 수 없게 된다.
    expect(normalizeDecision({ decision: "A로 간다", sources: [] })).toBeNull();
    expect(normalizeDecision({ decision: "A로 간다" })).toBeNull();
  });

  it("결정 문구가 없으면 무효다", () => {
    expect(normalizeDecision({ decision: "   ", sources: ["a.md"] })).toBeNull();
    expect(normalizeDecision({ sources: ["a.md"] })).toBeNull();
  });

  it("모르는 상태 값은 open으로 둔다", () => {
    // done으로 접으면 열린 약속이 조용히 사라진다.
    for (const status of ["무엇인가", "", null, 42, undefined]) {
      expect(normalizeDecision({ decision: "d", sources: ["a.md"], status })?.status).toBe("open");
    }
  });

  it("한국어 상태 값도 받는다", () => {
    expect(normalizeDecision({ decision: "d", sources: ["a.md"], status: "Done" })?.status).toBe("done");
    expect(normalizeDecision({ decision: "d", sources: ["a.md"], status: "置換済み" })?.status).toBe(
      "superseded"
    );
    expect(normalizeDecision({ decision: "d", sources: ["a.md"], status: "완료" })?.status).toBe(
      "done"
    );
    expect(
      normalizeDecision({ decision: "d", sources: ["a.md"], status: "대체됨" })?.status
    ).toBe("superseded");
  });

  it("형식이 틀리거나 실제로 존재하지 않는 날짜는 빈 문자열로 둔다", () => {
    for (const bad of [
      "2026-9-1",
      "지난달",
      "2026/09/01",
      20260901,
      "2026-02-29",
      "2026-04-31",
    ]) {
      expect(normalizeDecision({ decision: "d", sources: ["a.md"], due: bad })?.due).toBe("");
    }
    expect(normalizeDecision({ decision: "d", sources: ["a.md"], due: "2026-09-30" })?.due).toBe(
      "2026-09-30"
    );
    expect(normalizeDecision({ decision: "d", sources: ["a.md"], due: "2028-02-29" })?.due).toBe(
      "2028-02-29"
    );
  });

  it("빈 출처 문자열은 버린다", () => {
    expect(normalizeDecision({ decision: "d", sources: ["", "  ", "a.md"] })?.sources).toEqual([
      "a.md",
    ]);
  });
});

describe("parseDecisionReport", () => {
  it("코드펜스로 감싼 응답을 파싱한다", () => {
    const text = '```json\n[{"decision":"A","sources":["a.md"]}]\n```';

    const out = parseDecisionReport(text);
    expect(out.ok).toBe(true);
    expect(out.items).toHaveLength(1);
  });

  it("빈 배열은 정상 응답이고 '결정 없음'이다", () => {
    const out = parseDecisionReport("[]");
    expect(out.ok).toBe(true);
    expect(out.items).toEqual([]);
  });

  it("해석 실패는 '결정 없음'과 구분된다", () => {
    // 잘린 응답을 "발견된 것 없음"으로 보고하면 사용자가 문제를 놓친다.
    for (const bad of ["", "JSON이 아님", "{}", null]) {
      expect(parseDecisionReport(bad).ok).toBe(false);
    }
  });

  it("무효한 원소만 버리고 나머지는 살린다", () => {
    const text = '[{"decision":"A","sources":["a.md"]},{"decision":"출처없음"}]';

    const out = parseDecisionReport(text);
    expect(out.ok).toBe(true);
    expect(out.items).toHaveLength(1);
  });
});

describe("decisionKey", () => {
  it("대소문자·구두점·공백 차이를 무시한다", () => {
    expect(decisionKey("Bedrock을 쓴다!")).toBe(decisionKey("  bedrock을   쓴다  "));
  });
});

describe("mergeLedger", () => {
  it("새 결정을 뒤에 붙인다", () => {
    const out = mergeLedger([decision({ decision: "A" })], [decision({ decision: "B" })]);

    expect(out.map((e) => e.decision)).toEqual(["A", "B"]);
  });

  it("같은 결정은 합치고 빈 칸만 채운다", () => {
    const existing = [decision({ decision: "A로 간다", owner: "", rationale: "기존 이유" })];
    const incoming = [decision({ decision: "A로 간다!", owner: "김", rationale: "새 이유" })];

    const out = mergeLedger(existing, incoming);

    expect(out).toHaveLength(1);
    // 비어 있던 담당은 채운다.
    expect(out[0].owner).toBe("김");
    // 이미 있던 이유는 덮어쓰지 않는다 — 사용자가 다듬었을 수 있다.
    expect(out[0].rationale).toBe("기존 이유");
    // 문구도 기존 것을 유지한다.
    expect(out[0].decision).toBe("A로 간다");
  });

  it("출처를 합집합으로 누적한다", () => {
    const out = mergeLedger(
      [decision({ sources: ["a.md"] })],
      [decision({ sources: ["a.md", "b.md"] })]
    );

    expect(out[0].sources).toEqual(["a.md", "b.md"]);
  });

  it("상태는 진행 방향으로만 바뀐다", () => {
    // LLM이 오래된 노트를 다시 읽어 "아직 열려 있다"고 판단하는 일이 흔하다.
    const done = mergeLedger([decision({ status: "done" })], [decision({ status: "open" })]);
    expect(done[0].status).toBe("done");

    const forward = mergeLedger([decision({ status: "open" })], [decision({ status: "done" })]);
    expect(forward[0].status).toBe("done");

    const superseded = mergeLedger(
      [decision({ status: "superseded" })],
      [decision({ status: "done" })]
    );
    expect(superseded[0].status).toBe("superseded");
  });

  it("supersededBy가 있으면 그 항목을 대체됨으로 표시한다", () => {
    const out = mergeLedger(
      [],
      [decision({ decision: "A로 간다", status: "open", supersededBy: "B로 간다" })]
    );

    expect(out[0].status).toBe("superseded");
  });

  it("자기 자신을 가리키는 supersededBy는 무시한다", () => {
    const out = mergeLedger([], [decision({ decision: "A로 간다", supersededBy: "A로 간다!" })]);

    expect(out[0].status).toBe("open");
  });

  it("빈 결정 문구는 버린다", () => {
    expect(mergeLedger([], [decision({ decision: "   " })])).toEqual([]);
  });

  it("원본 배열을 변형하지 않는다", () => {
    const existing = [decision({ sources: ["a.md"] })];
    const before = JSON.stringify(existing);

    mergeLedger(existing, [decision({ sources: ["b.md"] })]);

    expect(JSON.stringify(existing)).toBe(before);
  });
});

describe("buildDecisionPrompt", () => {
  it("모르면 비우라고 명시한다", () => {
    // 추측해서 채우면 원장이 근거 없는 값으로 오염되고 사용자가 확인할 방법이 없다.
    const prompt = buildDecisionPrompt("배포", [{ path: "a.md", excerpt: "내용" }]);

    expect(prompt).toContain("only when the notes state them explicitly");
    expect(prompt).toContain("Never invent paths");
    expect(prompt).toContain("[]");
  });

  it("노트 경로와 발췌를 문맥에 담는다", () => {
    const prompt = buildDecisionPrompt("배포", [{ path: "Notes/a.md", excerpt: "결정 내용" }]);

    expect(prompt).toContain("Notes/a.md");
    expect(prompt).toContain("결정 내용");
  });

  it("결정 문구를 표시 언어로 쓰라고 지시한다", () => {
    expect(buildDecisionPrompt("t", [], "ja")).toContain("Write all prose in Japanese");
    expect(buildDecisionPrompt("t", [])).toContain("Write all prose in English");
  });

  it("아이디어와 결정을 구분하라고 지시한다", () => {
    expect(buildDecisionPrompt("t", [])).toContain("items still under discussion are not decisions");
  });
});

// ============================================
// 근거 경로 제한
// ============================================
/**
 * 원장의 가치는 "왜 그렇게 결정했나"를 되짚을 수 있다는 것이고, 그건 근거 노트가 실재할
 * 때만 성립한다. LLM은 프롬프트에 없던 경로를 지어내는 일이 흔하다.
 */
describe("normalizeDecision — 근거 경로 제한", () => {
  const raw = {
    decision: "A를 쓴다",
    rationale: "빠르다",
    sources: ["Notes/실재.md", "Notes/지어냄.md"],
  };
  const allowed = new Set(["Notes/실재.md"]);

  it("허용 집합에 없는 근거를 버린다", () => {
    expect(normalizeDecision(raw, allowed)?.sources).toEqual(["Notes/실재.md"]);
  });

  it("남는 근거가 없으면 항목 자체를 버린다", () => {
    // 근거 없는 결정은 검증할 수 없고, 검증할 수 없는 항목이 쌓이면 원장을 못 믿는다.
    expect(normalizeDecision(raw, new Set(["다른.md"]))).toBeNull();
  });

  it("허용 집합을 주지 않으면 제한하지 않는다", () => {
    expect(normalizeDecision(raw)?.sources).toHaveLength(2);
  });
});

describe("parseDecisionReport — 전부 무효인 응답", () => {
  it("모두 버려진 경우를 '결정 없음'과 구분한다", () => {
    // "0건"으로 보고하면 사용자가 LLM의 경로 날조를 눈치채지 못한다.
    const text = JSON.stringify([
      { decision: "A", sources: ["지어냄.md"] },
      { decision: "B", sources: ["또지어냄.md"] },
    ]);

    const out = parseDecisionReport(text, new Set(["실재.md"]));

    expect(out.ok).toBe(true);
    expect(out.items).toEqual([]);
    expect(out.dropped).toBe(2);
  });

  it("정말로 결정이 없으면 dropped도 0이다", () => {
    const out = parseDecisionReport("[]", new Set(["실재.md"]));

    expect(out.ok).toBe(true);
    expect(out.dropped).toBe(0);
  });
});

// ============================================
// 승인 화면과 병합의 상태 판정 일치
// ============================================
/**
 * LLM은 `status: "open"`과 `supersededBy: "B로 간다"`를 같이 돌려주는 일이 흔하다.
 * 승인 화면이 원시 status를 보여주면 사용자는 "열림"으로 보고 승인한 뒤 원장에서
 * "대체됨"을 발견한다 — 보지 않은 상태 전환을 승인한 셈이다.
 */
describe("effectiveStatus", () => {
  it("supersededBy가 다른 결정을 가리키면 대체됨이다", () => {
    const e = decision({ decision: "A로 간다", status: "open", supersededBy: "B로 간다" });
    expect(effectiveStatus(e)).toBe("superseded");
  });

  it("자기 자신을 가리키면 원래 상태를 유지한다", () => {
    const e = decision({ decision: "A로 간다", status: "open", supersededBy: "A로 간다!" });
    expect(effectiveStatus(e)).toBe("open");
  });

  it("supersededBy가 비면 원래 상태다", () => {
    expect(effectiveStatus(decision({ status: "done", supersededBy: "" }))).toBe("done");
  });

  it("mergeLedger가 기록하는 상태와 일치한다", () => {
    // 두 판정이 갈라지면 화면과 원장이 다른 말을 한다.
    const entries = [
      decision({ decision: "A", status: "open", supersededBy: "B" }),
      decision({ decision: "C", status: "open", supersededBy: "" }),
      decision({ decision: "D", status: "done", supersededBy: "E" }),
    ];

    const merged = mergeLedger([], entries);

    for (const entry of entries) {
      const found = merged.find((m) => decisionKey(m.decision) === decisionKey(entry.decision));
      expect(found?.status).toBe(effectiveStatus(entry));
    }
  });
});

// ============================================
// 의미 있는 기호 보존
// ============================================
/**
 * 모든 문장부호를 지우면 `C#를 쓴다`와 `C++를 쓴다`가 같은 키가 되어 mergeLedger가 서로
 * 다른 결정을 하나로 합친다 — 하나가 사라지고 상태·근거까지 섞인다.
 */
describe("decisionKey — 기호", () => {
  it("언어 이름과 비교 연산자를 구분한다", () => {
    expect(decisionKey("C#를 쓴다")).not.toBe(decisionKey("C++를 쓴다"));
    expect(decisionKey("A > B")).not.toBe(decisionKey("A < B"));
    expect(decisionKey("F#로 간다")).not.toBe(decisionKey("F로 간다"));
  });

  it("연산자로 쓰이는 기호는 전부 남긴다", () => {
    // 지울 목록 방식은 빠뜨린 문자가 "남는" 쪽으로 실패한다 — 같은 결정이 두 항목이
    // 되는 것(중복 행)은 서로 다른 결정이 하나로 합쳐지는 것(항목 손실)보다 낫다.
    expect(decisionKey("A > B를 쓴다")).not.toBe(decisionKey("A >= B를 쓴다"));
    expect(decisionKey("A/B 테스트를 한다")).not.toBe(decisionKey("A B 테스트를 한다"));
    expect(decisionKey("모놀리식-마이크로서비스")).not.toBe(decisionKey("모놀리식 마이크로서비스"));
  });

  it("장식용 문장부호 차이는 여전히 합친다", () => {
    expect(decisionKey("Bedrock을 쓴다!")).toBe(decisionKey("  bedrock을   쓴다  "));
    expect(decisionKey("A로 간다.")).toBe(decisionKey("A로 간다"));
    expect(decisionKey("(A)로 간다")).toBe(decisionKey("A 로 간다"));
  });

  it("서로 다른 결정이 병합되지 않는다", () => {
    const out = mergeLedger(
      [],
      [
        decision({ decision: "C#를 쓴다", sources: ["a.md"] }),
        decision({ decision: "C++를 쓴다", sources: ["b.md"] }),
      ]
    );

    expect(out).toHaveLength(2);
  });
});

describe("decisionKey — 등호", () => {
  it("비교 연산자의 등호를 보존한다", () => {
    // 허용 목록 방식에서 빠뜨렸던 문자다. 두 결정이 함께 추출되면 mergeLedger가 하나로
    // 합쳐 문구 하나를 잃고 상태·근거까지 섞는다.
    expect(decisionKey("A > B를 사용")).not.toBe(decisionKey("A >= B를 사용"));
    expect(decisionKey("x = 1로 둔다")).not.toBe(decisionKey("x == 1로 둔다"));
  });

  it("서로 다른 결정이 병합되지 않는다", () => {
    const out = mergeLedger(
      [],
      [
        decision({ decision: "A > B를 사용", sources: ["a.md"] }),
        decision({ decision: "A >= B를 사용", sources: ["b.md"] }),
      ]
    );

    expect(out).toHaveLength(2);
  });
});
