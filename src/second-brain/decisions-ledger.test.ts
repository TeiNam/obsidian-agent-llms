import { describe, it, expect } from "vitest";
import fc from "fast-check";
import {
  mergeLedger,
  formatLedger,
  parseLedger,
  parseLedgerDetailed,
  type DecisionEntry,
} from "./decisions";
import { TOOL_I18N } from "../tool-result-i18n";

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

describe("formatLedger", () => {
  it("열린 결정을 먼저 보여준다", () => {
    const md = formatLedger([
      decision({ decision: "완료된 것", status: "done" }),
      decision({ decision: "열린 것", status: "open" }),
    ]);

    // 열린 약속을 먼저 보는 것이 원장을 여는 주된 이유다.
    expect(md.indexOf("### Open")).toBeLessThan(md.indexOf("### Done"));
  });

  it("표 구조를 깨는 문자를 이스케이프한다", () => {
    const md = formatLedger([
      decision({ decision: "A | B 중 A", rationale: "여러\n줄\n이유" }),
    ]);

    // 파이프와 줄바꿈이 그대로 들어가면 표가 깨져 원장 전체가 읽히지 않는다.
    expect(md).toContain("A \\| B 중 A");
    expect(md).toContain("여러 줄 이유");
  });

  it("빈 칸은 — 로 채운다", () => {
    expect(formatLedger([decision({ owner: "", due: "" })])).toContain("—");
  });

  it("출처를 위키링크로 만든다", () => {
    const md = formatLedger([decision({ sources: ["Meetings/2026-09-01.md"] })]);
    expect(md).toContain("[[Meetings/2026-09-01]]");
  });

  it("대체 대상을 별 칸에 적는다", () => {
    const md = formatLedger([
      decision({ decision: "A", status: "superseded", supersededBy: "B" }),
    ]);

    // 결정 칸에 화살표로 붙이지 않는다 — 문구에 " → "가 있으면 되읽기가 깨진다.
    expect(md).toContain("| Decision | Rationale | Owner | Due | Superseded by | Sources |");
    expect(md).not.toContain("A → B");
    expect(md).toContain("| A |");
    expect(md).toContain("| B |");
  });

  it("빈 원장은 안내 문구다", () => {
    expect(formatLedger([])).toBe(TOOL_I18N.en.ledgerEmpty);
  });
});

describe("parseLedger — formatLedger와의 왕복", () => {
  it("상태·결정·이유·담당·기한·출처를 되읽는다", () => {
    const entries = [
      decision({
        decision: "Bedrock을 쓴다",
        rationale: "한 계정에서 임베딩과 채팅",
        owner: "김",
        due: "2026-10-01",
        sources: ["Meetings/a.md", "Notes/b.md"],
        status: "open",
      }),
    ];

    const back = parseLedger(formatLedger(entries));

    expect(back).toHaveLength(1);
    expect(back[0].decision).toBe("Bedrock을 쓴다");
    expect(back[0].rationale).toBe("한 계정에서 임베딩과 채팅");
    expect(back[0].owner).toBe("김");
    expect(back[0].due).toBe("2026-10-01");
    expect(back[0].sources).toEqual(["Meetings/a.md", "Notes/b.md"]);
    expect(back[0].status).toBe("open");
  });

  it("상태별 섹션을 각각 되읽는다", () => {
    const entries = [
      decision({ decision: "A", status: "open" }),
      decision({ decision: "B", status: "done" }),
      decision({ decision: "C", status: "superseded", supersededBy: "D" }),
    ];

    const back = parseLedger(formatLedger(entries));

    expect(back.map((e) => [e.decision, e.status])).toEqual([
      ["A", "open"],
      ["B", "done"],
      ["C", "superseded"],
    ]);
    expect(back.find((e) => e.decision === "C")?.supersededBy).toBe("D");
  });

  it("이스케이프된 파이프를 칸 구분자로 오인하지 않는다", () => {
    const entries = [decision({ decision: "A | B 중 A", rationale: "이유 | 추가" })];

    const back = parseLedger(formatLedger(entries));

    expect(back).toHaveLength(1);
    expect(back[0].decision).toBe("A | B 중 A");
    expect(back[0].rationale).toBe("이유 | 추가");
  });

  it("빈 칸 표시(—)를 빈 문자열로 되읽는다", () => {
    const back = parseLedger(formatLedger([decision({ owner: "", due: "" })]));

    expect(back[0].owner).toBe("");
    expect(back[0].due).toBe("");
  });

  it("표가 아닌 내용은 무시한다", () => {
    const md = ["# 결정 원장", "", "사용자가 직접 쓴 메모입니다.", "", formatLedger([decision()])].join(
      "\n"
    );

    expect(parseLedger(md)).toHaveLength(1);
  });

  it("출처가 없는 행은 버린다", () => {
    // 검증 불가한 항목이 되읽기로 다시 들어오면 안 된다.
    const md = ["### 열림 (1)", "", "| 결정 | 이유 | 담당 | 기한 | 근거 |", "| --- | --- | --- | --- | --- |", "| A | 이유 | — | — | — |"].join("\n");

    expect(parseLedger(md)).toEqual([]);
  });

  it("빈 원장 안내 문구에서는 아무것도 읽지 않는다", () => {
    expect(parseLedger(formatLedger([]))).toEqual([]);
  });

  it("왕복 후 병합해도 항목이 늘어나지 않는다", () => {
    // 이게 축적의 핵심 성질이다 — 매 실행마다 같은 결정이 중복 기록되면 원장이 망가진다.
    const entries = [decision({ decision: "A" }), decision({ decision: "B", status: "done" })];
    const ledger = formatLedger(entries);

    const merged = mergeLedger(parseLedger(ledger), parseLedger(ledger));

    expect(merged).toHaveLength(2);
    expect(formatLedger(merged)).toBe(ledger);
  });
});

describe("parseLedger — 문구에 화살표가 있는 경우", () => {
  it("열린 결정 문구의 ' → '를 대체 관계로 오인하지 않는다", () => {
    // "모놀리식 → 마이크로서비스로 전환한다" 같은 문구가 잘려나가고 대체됨으로
    // 잘못 표시되던 결함. formatLedger는 대체됨 항목에만 화살표를 붙이므로
    // 그 섹션에서만 해석해야 한다.
    const e = decision({ decision: "모놀리식 → 마이크로서비스로 전환한다", status: "open" });

    const back = parseLedger(formatLedger([e]));

    expect(back[0].decision).toBe("모놀리식 → 마이크로서비스로 전환한다");
    expect(back[0].supersededBy).toBe("");
    expect(mergeLedger([], back)[0].status).toBe("open");
  });

  it("완료 섹션에서도 화살표를 해석하지 않는다", () => {
    const e = decision({ decision: "A → B 순서로 배포한다", status: "done" });

    expect(parseLedger(formatLedger([e]))[0].decision).toBe("A → B 순서로 배포한다");
  });

  it("대체됨 섹션에서는 여전히 대체 대상을 되읽는다", () => {
    const e = decision({ decision: "구 방식", status: "superseded", supersededBy: "신 방식" });

    const back = parseLedger(formatLedger([e]));
    expect(back[0].decision).toBe("구 방식");
    expect(back[0].supersededBy).toBe("신 방식");
  });

  it("대체됨 항목의 문구에 화살표가 있어도 대체 대상과 섞이지 않는다", () => {
    const e = decision({
      decision: "A → B 전환",
      status: "superseded",
      supersededBy: "C로 직행",
    });

    const back = parseLedger(formatLedger([e]));
    expect(back[0].decision).toBe("A → B 전환");
    expect(back[0].supersededBy).toBe("C로 직행");
  });

  it("대체 대상이 없는 대체됨 항목의 문구도 보존된다", () => {
    // 속성 테스트가 찾은 경우: "가 → 가"가 대체됨 상태이고 대체 대상이 비어 있으면
    // 화살표 인코딩에서는 문구가 "가"로 잘려 다른 결정과 합쳐졌다.
    const e = decision({ decision: "가 → 가", status: "superseded", supersededBy: "" });

    const back = parseLedger(formatLedger([e]));
    expect(back[0].decision).toBe("가 → 가");
    expect(back[0].supersededBy).toBe("");
  });

  it("손으로 적은 5칸 행도 읽는다(대체 칸 없음)", () => {
    const md = [
      "### 열림 (1)",
      "",
      "| 결정 | 이유 | 담당 | 기한 | 근거 |",
      "| --- | --- | --- | --- | --- |",
      "| 직접 적은 결정 | 이유 | — | — | [[a]] |",
    ].join("\n");

    const back = parseLedger(md);
    expect(back).toHaveLength(1);
    expect(back[0].decision).toBe("직접 적은 결정");
    expect(back[0].sources).toEqual(["a.md"]);
    expect(back[0].supersededBy).toBe("");
  });
});

// ============================================
// Property: 원장 왕복 안정성
// ============================================
/**
 * 화살표 결함(문구의 " → "가 대체 관계로 오인됨)은 구체적 예시를 떠올려야 발견되는
 * 종류였다. 같은 부류(표 구조를 흔드는 문자가 문구에 들어오는 경우)를 통째로 잡기 위해
 * 적대적 문자를 섞은 무작위 입력으로 왕복 안정성을 확인한다.
 *
 * 문서화된 손실은 생성기에서 제외한다 — rationale의 줄바꿈은 공백으로 접히고,
 * "—"는 빈 칸 표시라 빈 문자열로 되읽히며, decidedOn은 표에 실리지 않는다.
 */
describe("Property: formatLedger → parseLedger 왕복 안정성", () => {
  /** 표 구조와 파서를 흔들 만한 문자를 섞은 텍스트 생성기. */
  const adversarialText = fc
    .array(
      fc.constantFrom(
        "가",
        "A",
        "|",
        " → ",
        "[[링크]]",
        "###",
        "#태그",
        "\\|",
        "-",
        "  ",
        "0"
      ),
      { minLength: 1, maxLength: 6 }
    )
    .map((parts) => parts.join(""))
    // 앞뒤 공백만 남거나 빈 칸 표시와 같아지는 입력은 문서화된 손실이라 제외한다.
    .filter((t) => t.trim() !== "" && t.trim() !== "—");

  const entryArb = fc.record({
    decision: adversarialText,
    rationale: adversarialText,
    owner: adversarialText,
    due: fc.constantFrom("", "2026-09-30"),
    status: fc.constantFrom("open" as const, "done" as const, "superseded" as const),
    supersededBy: fc.constantFrom("", "다른 결정"),
  });

  it("결정 문구가 왕복에서 보존된다", () => {
    fc.assert(
      fc.property(entryArb, (raw) => {
        const e = decision({ ...raw, sources: ["a.md"], decidedOn: "" });
        const back = parseLedger(formatLedger([e]));

        // 문구가 잘리거나 다른 칸으로 새지 않는다.
        expect(back).toHaveLength(1);
        expect(back[0].decision).toBe(e.decision.trim());
        expect(back[0].rationale).toBe(e.rationale.trim());
        expect(back[0].owner).toBe(e.owner.trim());
      }),
      { numRuns: 300 }
    );
  });

  it("왕복 후 다시 포맷해도 같은 문서가 된다(멱등)", () => {
    fc.assert(
      fc.property(fc.array(entryArb, { minLength: 1, maxLength: 4 }), (raws) => {
        // 같은 결정 문구가 중복 생성될 수 있으므로 먼저 병합해 정본 상태를 만든다.
        const seeded = mergeLedger(
          [],
          raws.map((raw) => decision({ ...raw, sources: ["a.md"], decidedOn: "" }))
        );
        const once = formatLedger(seeded);
        const twice = formatLedger(mergeLedger(parseLedger(once), []));

        expect(twice).toBe(once);
      }),
      { numRuns: 200 }
    );
  });

  it("왕복 후 재병합해도 항목 수가 늘지 않는다", () => {
    fc.assert(
      fc.property(fc.array(entryArb, { minLength: 1, maxLength: 4 }), (raws) => {
        const seeded = mergeLedger(
          [],
          raws.map((raw) => decision({ ...raw, sources: ["a.md"], decidedOn: "" }))
        );
        const back = parseLedger(formatLedger(seeded));

        expect(mergeLedger(back, back)).toHaveLength(back.length);
      }),
      { numRuns: 200 }
    );
  });
});

describe("parseLedger — 구분선·헤더 오인", () => {
  it("`---`로 시작하는 결정이 구분선으로 오인되지 않는다", () => {
    // 속성 테스트가 찾은 결함: 접두어 "| ---"로 구분선을 판정해 이 행이 통째로
    // 버려졌고, 병합에서 항목이 사라졌다.
    const e = decision({ decision: "--- 임시 방편으로 A를 쓴다" });

    const back = parseLedger(formatLedger([e]));
    expect(back).toHaveLength(1);
    expect(back[0].decision).toBe("--- 임시 방편으로 A를 쓴다");
  });

  it("'결정'이라는 결정 문구가 헤더로 오인되지 않는다", () => {
    const e = decision({ decision: "결정", rationale: "짧은 이유" });

    expect(parseLedger(formatLedger([e]))).toHaveLength(1);
  });

  it("실제 구분선과 헤더는 여전히 건너뛴다", () => {
    const md = [
      "### 열림 (1)",
      "",
      "| 결정 | 이유 | 담당 | 기한 | 대체 | 근거 |",
      "| --- | --- | --- | --- | --- | --- |",
      "| :--- | ---: | :---: | --- | --- | --- |",
      "| 실제 결정 | 이유 | — | — | — | [[a]] |",
    ].join("\n");

    const back = parseLedger(md);
    expect(back).toHaveLength(1);
    expect(back[0].decision).toBe("실제 결정");
  });
});

// ============================================
// 해석하지 못한 행 보존
// ============================================
/**
 * 사용자가 상태 헤딩을 바꾸거나 근거 칸을 일반 텍스트로 고치면 그 행을 항목으로 만들 수
 * 없다. 그냥 버리면 다음 승인이 생성 블록을 교체할 때 그 행이 삭제된다 — 사용자가 손으로
 * 쓴 것을 도구가 지우는 것이므로 최악의 실패다.
 */
describe("parseLedgerDetailed — 보존", () => {
  it("근거가 위키링크가 아닌 행을 원문으로 남긴다", () => {
    const md = [
      "### 열림 (2)",
      "",
      "| 결정 | 이유 | 담당 | 기한 | 대체 | 근거 |",
      "| --- | --- | --- | --- | --- | --- |",
      "| 정상 결정 | 이유 | — | — | — | [[a]] |",
      "| 손으로 쓴 결정 | 이유 | 김 | — | — | 회의에서 들음 |",
    ].join("\n");

    const out = parseLedgerDetailed(md);

    expect(out.entries.map((e) => e.decision)).toEqual(["정상 결정"]);
    expect(out.unparsed).toHaveLength(1);
    expect(out.unparsed[0]).toContain("손으로 쓴 결정");
  });

  it("상태 헤딩을 못 읽은 표의 행도 남긴다", () => {
    const md = [
      "### 내가 바꾼 제목",
      "",
      "| 결정 | 이유 | 담당 | 기한 | 대체 | 근거 |",
      "| --- | --- | --- | --- | --- | --- |",
      "| 어떤 결정 | 이유 | — | — | — | [[a]] |",
    ].join("\n");

    const out = parseLedgerDetailed(md);

    expect(out.entries).toEqual([]);
    expect(out.unparsed).toHaveLength(1);
    expect(out.unparsed[0]).toContain("어떤 결정");
  });

  it("다른 상위 섹션으로 넘어가면 이전 상태를 이어받지 않는다", () => {
    const md = [
      "### 열림 (1)",
      "| 결정 | 이유 | 담당 | 기한 | 대체 | 근거 |",
      "| --- | --- | --- | --- | --- | --- |",
      "| A | 이유 | — | — | — | [[a]] |",
      "",
      "## 부록",
      "| 결정 | 이유 | 담당 | 기한 | 대체 | 근거 |",
      "| --- | --- | --- | --- | --- | --- |",
      "| B | 이유 | — | — | — | [[b]] |",
    ].join("\n");

    const out = parseLedgerDetailed(md);

    expect(out.entries.map((entry) => entry.decision)).toEqual(["A"]);
    expect(out.unparsed).toHaveLength(1);
    expect(out.unparsed[0]).toContain("| B |");
  });

  it("헤더와 구분선은 보존 대상이 아니다", () => {
    // formatLedger가 다시 만든다.
    const md = [
      "### 내가 바꾼 제목",
      "| 결정 | 이유 | 담당 | 기한 | 대체 | 근거 |",
      "| --- | --- | --- | --- | --- | --- |",
    ].join("\n");

    expect(parseLedgerDetailed(md).unparsed).toEqual([]);
  });

  it("formatLedger가 보존 행을 다시 쓴다", () => {
    const raw = "| 손으로 쓴 결정 | 이유 | 김 | — | — | 회의에서 들음 |";
    const out = formatLedger([decision({ decision: "정상" })], [raw]);

    expect(out).toContain("정상");
    expect(out).toContain("손으로 쓴 결정");
    expect(out).toContain("### Unparsed rows");
  });

  it("왕복해도 보존 행이 사라지지 않는다", () => {
    const raw = "| 손으로 쓴 결정 | 이유 | 김 | — | — | 회의에서 들음 |";
    let block = formatLedger([decision({ decision: "정상" })], [raw]);

    // 다음 승인: 되읽어 병합하고 다시 쓴다.
    for (let i = 0; i < 3; i++) {
      const parsed = parseLedgerDetailed(block);
      block = formatLedger(mergeLedger(parsed.entries, []), parsed.unparsed);
    }

    expect(block).toContain("손으로 쓴 결정");
    expect(block).toContain("정상");
    // 중복되지 않는다.
    expect(block.match(/손으로 쓴 결정/g)).toHaveLength(1);
  });

  it("항목이 없고 보존 행만 있어도 그것을 쓴다", () => {
    const raw = "| 손으로 쓴 결정 | 이유 | 김 | — | — | 회의 |";
    expect(formatLedger([], [raw])).toContain("손으로 쓴 결정");
  });
});

// ============================================
// Property: 원장 왕복 불변식
// ============================================
/**
 * 보존 행을 도입하면서 왕복이 깨지기 쉬워졌다. 항목 수와 보존 행 수가 왕복마다
 * 달라지면 사용자가 쓴 것이 사라지거나 중복된다.
 */
/** 임의 결정 항목. */
const entryArb = fc.record({
  decision: fc.stringMatching(/^[가-힣A-Za-z0-9 ]{1,20}$/),
  rationale: fc.constantFrom("", "이유", "파이프|포함"),
  sources: fc.array(fc.constantFrom("a.md", "폴더/b.md"), { minLength: 1, maxLength: 2 }),
  decidedOn: fc.constant(""),
  owner: fc.constantFrom("", "김"),
  due: fc.constantFrom("", "2026-01-01"),
  status: fc.constantFrom("open" as const, "done" as const, "superseded" as const),
  supersededBy: fc.constant(""),
});

/** 해석 불가 행(사용자 수동 편집). */
const rawArb = fc.constantFrom(
  "| 손으로 쓴 결정 | 이유 | 김 | — | — | 회의에서 들음 |",
  "| 다른 수동 행 | | | | | 그냥 텍스트 |"
);

describe("원장 왕복 불변식", () => {
  it("왕복을 반복해도 항목·보존 행이 늘거나 줄지 않는다", () => {
    fc.assert(
      fc.property(
        fc.array(entryArb, { minLength: 1, maxLength: 4 }),
        fc.array(rawArb, { maxLength: 2 }),
        (entries, raws) => {
          const unique = [...new Set(raws)];
          let block = formatLedger(mergeLedger([], entries as DecisionEntry[]), unique);
          const first = parseLedgerDetailed(block);

          for (let i = 0; i < 3; i++) {
            const p = parseLedgerDetailed(block);
            block = formatLedger(mergeLedger(p.entries, []), p.unparsed);
          }

          const last = parseLedgerDetailed(block);
          expect(last.entries.length).toBe(first.entries.length);
          expect(last.unparsed.length).toBe(first.unparsed.length);
        }
      ),
      { numRuns: 300 }
    );
  });

  it("두 번째 왕복부터 블록이 고정된다", () => {
    fc.assert(
      fc.property(
        fc.array(entryArb, { minLength: 1, maxLength: 4 }),
        fc.array(rawArb, { maxLength: 2 }),
        (entries, raws) => {
          const unique = [...new Set(raws)];
          let block = formatLedger(mergeLedger([], entries as DecisionEntry[]), unique);
          const p1 = parseLedgerDetailed(block);
          const b2 = formatLedger(mergeLedger(p1.entries, []), p1.unparsed);
          const p2 = parseLedgerDetailed(b2);
          const b3 = formatLedger(mergeLedger(p2.entries, []), p2.unparsed);
          expect(b3).toBe(b2);
        }
      ),
      { numRuns: 300 }
    );
  });
});

// ============================================
// 근거 링크의 별칭·앵커
// ============================================
describe("parseLedger — 근거 링크", () => {
  /** 근거 칸에 주어진 링크로 원장 표 한 줄을 만든다. */
  function ledgerWith(sourceCell: string): string {
    return [
      "### 열림 (1)",
      "",
      "| 결정 | 이유 | 담당 | 기한 | 대체 | 근거 |",
      "| --- | --- | --- | --- | --- | --- |",
      `| 어떤 결정 | 이유 | — | — | — | ${sourceCell} |`,
    ].join("\n");
  }

  it("별칭을 경로에 섞지 않는다", () => {
    // 표 안의 파이프는 `\|`로 이스케이프된 형태로 저장된다(formatLedger의 cell).
    // 그대로 두면 `Meetings/a|회의.md`가 근거가 되고, 다음 병합에서 정상 경로와 중복된다.
    expect(parseLedger(ledgerWith("[[Meetings/a\\|회의]]"))[0].sources).toEqual([
      "Meetings/a.md",
    ]);
  });

  it("헤딩 앵커를 경로에 섞지 않는다", () => {
    expect(parseLedger(ledgerWith("[[Meetings/a#결론]]"))[0].sources).toEqual(["Meetings/a.md"]);
    expect(parseLedger(ledgerWith("[[Meetings/a#결론\\|회의]]"))[0].sources).toEqual([
      "Meetings/a.md",
    ]);
  });

  it("이스케이프하지 않은 파이프는 표를 깨므로 보존 행으로 간다", () => {
    // 옵시디언의 표 렌더러도 그 행을 7칸으로 읽는다. 해석하지 않고 원문을 남기는 것이
    // 맞다 — 추측해서 고치면 사용자가 쓴 것과 달라진다.
    const out = parseLedgerDetailed(ledgerWith("[[Meetings/a|회의]]"));
    expect(out.entries).toEqual([]);
    expect(out.unparsed).toHaveLength(1);
  });

  it("이미 .md가 붙어 있으면 다시 붙이지 않는다", () => {
    expect(parseLedger(ledgerWith("[[Meetings/a.md]]"))[0].sources).toEqual(["Meetings/a.md"]);
    expect(parseLedger(ledgerWith("[[Meetings/a.MD]]"))[0].sources).toEqual(["Meetings/a.MD"]);
  });

  it("별칭만 있고 경로가 비면 버린다", () => {
    // 근거가 하나도 남지 않으면 항목 자체가 보존 행으로 간다.
    const out = parseLedgerDetailed(ledgerWith("[[|회의]]"));
    expect(out.entries).toEqual([]);
    expect(out.unparsed).toHaveLength(1);
  });
});

describe("parseLedgerDetailed — 칸 수", () => {
  /** 지정한 칸으로 원장 표 한 줄을 만든다. */
  function rowWith(cells: string[]): string {
    return [
      "### 열림 (1)",
      "",
      "| 결정 | 이유 | 담당 | 기한 | 대체 | 근거 |",
      "| --- | --- | --- | --- | --- | --- |",
      `| ${cells.join(" | ")} |`,
    ].join("\n");
  }

  it("6칸은 정상 항목이다", () => {
    const out = parseLedgerDetailed(rowWith(["결정A", "이유", "—", "—", "—", "[[a]]"]));
    expect(out.entries).toHaveLength(1);
    expect(out.unparsed).toEqual([]);
  });

  it("5칸도 정상 항목이다(대체 칸 없음)", () => {
    const out = parseLedgerDetailed(rowWith(["결정A", "이유", "—", "—", "[[a]]"]));
    expect(out.entries).toHaveLength(1);
  });

  it("7칸 이상은 원문으로 보존한다", () => {
    // 사용자가 추가한 열을 이해할 수 없다. 정상 행으로 처리하면 다음 승인에서
    // formatLedger가 표를 다시 쓸 때 그 열이 조용히 삭제된다.
    const out = parseLedgerDetailed(
      rowWith(["결정A", "이유", "—", "—", "—", "[[a]]", "내가 추가한 열"])
    );

    expect(out.entries).toEqual([]);
    expect(out.unparsed).toHaveLength(1);
    expect(out.unparsed[0]).toContain("내가 추가한 열");
  });

  it("짝수 개 백슬래시 뒤 파이프는 칸 구분자로 읽는다", () => {
    const out = parseLedgerDetailed(
      rowWith(["A\\\\", "이유", "김", "2026-09-03", "—", "[[a]]"])
    );

    expect(out.entries[0]).toMatchObject({
      decision: "A\\",
      rationale: "이유",
      owner: "김",
      due: "2026-09-03",
    });
  });

  it("백슬래시 바로 뒤 파이프가 있는 값도 포맷 후 되읽을 수 있다", () => {
    const original = decision({ decision: "A\\|B" });
    expect(parseLedger(formatLedger([original]))[0].decision).toBe(original.decision);
  });
});

describe("parseLedgerDetailed — 헤더 오인", () => {
  it("결정 문구가 '결정'이고 이유가 '이유'인 행을 헤더로 오인하지 않는다", () => {
    // 앞 두 칸만 보면 이 행이 헤더로 처리되고, 다음 승인에서 표를 다시 쓸 때 조용히
    // 삭제된다. 전체 칸 이름과 칸 수가 모두 맞을 때만 헤더다.
    const md = [
      "### 열림 (1)",
      "",
      "| 결정 | 이유 | 담당 | 기한 | 대체 | 근거 |",
      "| --- | --- | --- | --- | --- | --- |",
      "| 결정 | 이유 | — | — | — | [[a]] |",
    ].join("\n");

    const out = parseLedgerDetailed(md);

    expect(out.entries).toHaveLength(1);
    expect(out.entries[0].decision).toBe("결정");
    expect(out.unparsed).toEqual([]);
  });

  it("실제 헤더는 여전히 건너뛴다", () => {
    const md = [
      "### 열림 (0)",
      "",
      "| 결정 | 이유 | 담당 | 기한 | 대체 | 근거 |",
      "| --- | --- | --- | --- | --- | --- |",
    ].join("\n");

    const out = parseLedgerDetailed(md);
    expect(out.entries).toEqual([]);
    expect(out.unparsed).toEqual([]);
  });
});

// ============================================
// 표시 언어 — 이전 버전의 한국어 원장 되읽기와 en/ja 왕복
// ============================================

describe("원장 표시 언어", () => {
  it("이전 버전이 한국어로 쓴 원장을 그대로 읽는다", () => {
    const md = [
      "### 열림 (1)",
      "",
      "| 결정 | 이유 | 담당 | 기한 | 대체 | 근거 |",
      "| --- | --- | --- | --- | --- | --- |",
      "| A를 쓴다 | 빠르다 | 김 | 2026-01-31 | — | [[Notes/a]] |",
      "",
      "### 대체됨 (1)",
      "",
      "| 결정 | 이유 | 담당 | 기한 | 대체 | 근거 |",
      "| --- | --- | --- | --- | --- | --- |",
      "| 구 방식 | — | — | — | 신 방식 | [[Notes/b]] |",
      "",
      "### 해석하지 못한 행",
      "",
      "아래 행은 형식이 달라 자동 병합 대상이 아닙니다. 직접 정리하거나 그대로 두세요.",
      "",
      "| 결정 | 이유 | 담당 | 기한 | 대체 | 근거 |",
      "| --- | --- | --- | --- | --- | --- |",
      "| 손으로 쓴 결정 | 이유 | 김 | — | — | 회의에서 들음 |",
    ].join("\n");

    const out = parseLedgerDetailed(md);
    expect(out.entries.map((e) => [e.decision, e.status])).toEqual([
      ["A를 쓴다", "open"],
      ["구 방식", "superseded"],
    ]);
    expect(out.entries[0]).toMatchObject({ owner: "김", due: "2026-01-31", sources: ["Notes/a.md"] });
    // 헤더 행은 보존 대상이 아니다 — 손으로 쓴 행만 남는다.
    expect(out.unparsed).toEqual(["| 손으로 쓴 결정 | 이유 | 김 | — | — | 회의에서 들음 |"]);

    // 영어로 다시 써도 항목과 보존 행이 그대로 남는다.
    const rewritten = parseLedgerDetailed(formatLedger(out.entries, out.unparsed, "en"));
    expect(rewritten.entries).toEqual(out.entries);
    expect(rewritten.unparsed).toEqual(out.unparsed);
  });

  for (const locale of ["en", "ja", "ko"] as const) {
    it(`${locale} 원장을 왕복한다`, () => {
      const entries = [
        decision({ decision: "열린 결정", status: "open", owner: "김", due: "2026-02-01" }),
        decision({ decision: "끝난 결정", status: "done" }),
        decision({ decision: "옛 결정", status: "superseded", supersededBy: "새 결정" }),
      ];
      const raw = "| 손으로 쓴 결정 | 이유 | 김 | — | — | 회의에서 들음 |";

      const md = formatLedger(entries, [raw], locale);
      const back = parseLedgerDetailed(md);

      expect(back.entries.map((e) => [e.decision, e.status, e.supersededBy])).toEqual(
        entries.map((e) => [e.decision, e.status, e.supersededBy])
      );
      expect(back.unparsed).toEqual([raw]);
      // 같은 언어로 다시 쓰면 바이트까지 같다 — 승인마다 원장이 흔들리지 않는다.
      expect(formatLedger(back.entries, back.unparsed, locale)).toBe(md);
    });
  }

  it("ja 라벨과 헤더로 쓴다", () => {
    const md = formatLedger([decision({ status: "done" })], [], "ja");
    expect(md).toContain("### 完了 (1)");
    expect(md).toContain("| 決定 | 理由 | 担当 | 期限 | 置換先 | 根拠 |");
  });
});
