import { describe, expect, it, vi } from "vitest";
import { readLocalAttachment } from "./chat-attachments";
import { VIEW_I18N } from "./chat-view-i18n";

const t = VIEW_I18N.en;
const localFile = (name: string) => ({
  name,
  text: vi.fn(async () => "본문"),
  arrayBuffer: vi.fn(async () => new ArrayBuffer(4)),
});

describe("readLocalAttachment", () => {
  it("백엔드가 받지 못하는 형식과 모르는 형식은 읽지 않고 거절한다", async () => {
    // Gemini 는 PDF 는 받지만 docx 는 받지 못한다.
    const docx = localFile("report.docx");
    expect(await readLocalAttachment(docx as unknown as File, "gemini", t)).toBeNull();
    expect(docx.arrayBuffer).not.toHaveBeenCalled();

    const exe = localFile("setup.exe");
    expect(await readLocalAttachment(exe as unknown as File, "bedrock", t)).toBeNull();
    expect(exe.text).not.toHaveBeenCalled();
  });

  it("텍스트 형식은 글자로, 바이너리 형식은 바이트로 읽는다", async () => {
    expect(await readLocalAttachment(localFile("Note.MD") as unknown as File, "gemini", t))
      .toEqual({ kind: "text", text: "본문" });

    const pdf = await readLocalAttachment(localFile("paper.pdf") as unknown as File, "gemini", t);
    expect(pdf?.kind).toBe("binary");
  });
});
