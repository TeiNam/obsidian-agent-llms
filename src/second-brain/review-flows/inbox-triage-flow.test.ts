import { describe, it, expect } from "vitest";
import { INBOX_TRIAGE_FLOW_I18N } from "./inbox-triage-flow";

describe("INBOX_TRIAGE_FLOW_I18N", () => {
  it("버린 제안 수를 각 언어로 알린다", () => {
    expect(INBOX_TRIAGE_FLOW_I18N.en.allDropped(3)).toContain("All 3 suggestions");
    expect(INBOX_TRIAGE_FLOW_I18N.ko.allDropped(3)).toContain("제안 3건");
  });
});
