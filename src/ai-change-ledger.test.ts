import { describe, expect, it, vi } from "vitest";
import { TFile, TFolder } from "obsidian";
import {
  AI_CHANGE_LEDGER_I18N,
  AI_CHANGE_LEDGER_LIMIT,
  AI_CHANGE_SNAPSHOT_MAX_BYTES,
  AiChangeLedger,
  changedPaths,
} from "./ai-change-ledger";

function makeApp(initial: Record<string, string> = {}) {
  const files = new Map<string, Uint8Array>(
    Object.entries(initial).map(([path, text]) => [path, Buffer.from(text)])
  );
  const folders = new Set<string>();
  const storage = new Map<string, string>();
  let renameListeners: ((file: TFile | TFolder, oldPath: string) => void)[] = [];

  const addParents = (path: string) => {
    const parts = path.split("/");
    parts.pop();
    let current = "";
    for (const part of parts) {
      current = current ? `${current}/${part}` : part;
      folders.add(current);
    }
  };
  for (const path of files.keys()) addParents(path);

  const isChildOf = (child: string, parent: string) =>
    child.startsWith(`${parent}/`) && !child.slice(parent.length + 1).includes("/");

  const getAbstractFileByPath = (path: string): TFile | TFolder | null => {
    if (files.has(path)) {
      const file = new TFile();
      file.path = path;
      file.basename = path.split("/").pop()?.replace(/\.[^.]+$/, "") ?? path;
      Object.assign(file.stat, { size: files.get(path)?.byteLength ?? 0 });
      return file;
    }
    if (folders.has(path)) {
      const folder = new TFolder();
      folder.path = path;
      folder.children = [
        ...[...folders].filter((child) => isChildOf(child, path)).map((child) => getAbstractFileByPath(child) as TFolder),
        ...[...files.keys()].filter((child) => isChildOf(child, path)).map((child) => getAbstractFileByPath(child) as TFile),
      ];
      return folder;
    }
    return null;
  };

  const remove = (path: string) => {
    files.delete(path);
    for (const file of [...files.keys()]) if (file.startsWith(`${path}/`)) files.delete(file);
    folders.delete(path);
    for (const folder of [...folders]) if (folder.startsWith(`${path}/`)) folders.delete(folder);
  };

  // 옵시디언처럼 폴더 이름을 바꾸면 폴더와 그 안의 파일마다 rename 이벤트가 난다.
  const rename = (target: TFile | TFolder, to: string) => {
    const from = target.path;
    const moved = [from, ...[...files.keys(), ...folders].filter((path) => path.startsWith(`${from}/`))];
    for (const oldPath of moved) {
      const newPath = to + oldPath.slice(from.length);
      if (files.has(oldPath)) {
        files.set(newPath, files.get(oldPath) as Uint8Array);
        files.delete(oldPath);
      } else {
        folders.delete(oldPath);
        folders.add(newPath);
      }
    }
    addParents(to);
    for (const oldPath of moved) {
      const file = getAbstractFileByPath(to + oldPath.slice(from.length));
      if (file) for (const listener of renameListeners) listener(file, oldPath);
    }
  };

  const app = {
    vault: {
      adapter: {
        exists: async (path: string) => storage.has(path),
        read: async (path: string) => storage.get(path) ?? "",
        write: async (path: string, data: string) => {
          storage.set(path, data);
        },
      },
      getAbstractFileByPath,
      readBinary: async (file: TFile) => {
        const bytes = files.get(file.path) ?? new Uint8Array();
        return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      },
      createBinary: vi.fn(async (path: string, data: ArrayBuffer) => {
        addParents(path);
        files.set(path, new Uint8Array(data));
        return getAbstractFileByPath(path);
      }),
      modifyBinary: vi.fn(async (file: TFile, data: ArrayBuffer) => {
        files.set(file.path, new Uint8Array(data));
      }),
      createFolder: async (path: string) => {
        addParents(`${path}/x`);
        folders.add(path);
      },
      on: (_name: "rename", listener: (file: TFile | TFolder, oldPath: string) => void) => {
        renameListeners = [...renameListeners, listener];
        return listener;
      },
      offref: (ref: unknown) => {
        renameListeners = renameListeners.filter((listener) => listener !== ref);
      },
    },
    // 원복 시 삭제는 사용자 삭제 설정을 따르는 fileManager.trashFile 로 한다.
    fileManager: {
      trashFile: vi.fn(async (target: TFile | TFolder) => remove(target.path)),
      renameFile: vi.fn(async (target: TFile | TFolder, to: string) => rename(target, to)),
    },
  } as any;

  return {
    app,
    text: (path: string) => Buffer.from(files.get(path) ?? []).toString(),
    write: (path: string, text: string) => {
      addParents(path);
      files.set(path, Buffer.from(text));
    },
    exists: (path: string) => files.has(path) || folders.has(path),
    stored: () => JSON.parse(storage.get(".ledger.json") ?? "[]"),
    setStored: (records: unknown) => storage.set(".ledger.json", JSON.stringify(records)),
  };
}

describe("AiChangeLedger", () => {
  it("수정 작업을 기록하고 마지막 상태를 원복한다", async () => {
    const fs = makeApp({ "note.md": "before" });
    const ledger = new AiChangeLedger(fs.app, ".ledger.json");

    await ledger.run("edit_note", ["note.md"], async () => fs.write("note.md", "after"));
    expect(ledger.list()).toHaveLength(1);

    expect((await ledger.undoLast()).ok).toBe(true);
    expect(fs.text("note.md")).toBe("before");
    expect(ledger.list()).toHaveLength(0);
  });

  it("생성된 파일은 되돌릴 때 제거한다", async () => {
    const fs = makeApp();
    const ledger = new AiChangeLedger(fs.app, ".ledger.json");

    await ledger.run("create_note", ["new.md"], async () => fs.write("new.md", "new"));
    await ledger.undoLast();

    expect(fs.exists("new.md")).toBe(false);
  });

  it("작업 뒤 사용자가 다시 편집했으면 덮어쓰지 않는다", async () => {
    const fs = makeApp({ "note.md": "before" });
    const ledger = new AiChangeLedger(fs.app, ".ledger.json");

    await ledger.run("edit_note", ["note.md"], async () => fs.write("note.md", "after"));
    fs.write("note.md", "user edit");

    expect(await ledger.undoLast()).toMatchObject({ ok: false, reason: "conflict" });
    expect(fs.text("note.md")).toBe("user edit");
  });

  it("최근 20건만 유지한다", async () => {
    const fs = makeApp({ "note.md": "0" });
    const ledger = new AiChangeLedger(fs.app, ".ledger.json");

    for (let i = 1; i <= AI_CHANGE_LEDGER_LIMIT + 3; i++) {
      await ledger.run(`edit ${i}`, ["note.md"], async () => fs.write("note.md", String(i)));
    }

    expect(ledger.list()).toHaveLength(AI_CHANGE_LEDGER_LIMIT);
    expect(ledger.list().at(-1)?.label).toBe("edit 4");
  });

  it("쓰기 전에 멈춘 결과는 그사이 사용자가 저장해도 AI 변경으로 기록하지 않는다", async () => {
    const fs = makeApp({ "note.md": "before" });
    const ledger = new AiChangeLedger(fs.app, ".ledger.json");

    const result = await ledger.run(
      "edit_note",
      ["note.md"],
      async () => {
        fs.write("note.md", "user edit");
        return "failed";
      },
      (value) => value === "failed",
    );

    expect(result).toBe("failed");
    expect(ledger.list()).toHaveLength(0);
  });

  it("작업이 예외로 끝나면 부분 변경을 기록하고 원래 예외를 올린다", async () => {
    const fs = makeApp({ "note.md": "before" });
    const ledger = new AiChangeLedger(fs.app, ".ledger.json");

    await expect(
      ledger.run(
        "move_file",
        ["note.md"],
        async () => {
          fs.write("note.md", "partial");
          throw new Error("boom");
        },
        () => true,
      ),
    ).rejects.toThrow("boom");
    expect(ledger.list()).toHaveLength(1);
  });

  it("원장 저장이 실패해도 끝난 작업의 결과를 그대로 돌려준다", async () => {
    const fs = makeApp({ "note.md": "before" });
    fs.app.vault.adapter.write = async () => {
      throw new Error("EACCES");
    };
    const ledger = new AiChangeLedger(fs.app, ".ledger.json");
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await ledger.run("append_to_note", ["note.md"], async () => {
      fs.write("note.md", "before\nadded");
      return "appended";
    });

    expect(result).toBe("appended");
    // 파일에 못 남겨도 메모리 기록은 유지해 이번 세션에서는 되돌릴 수 있다.
    expect(ledger.list()).toHaveLength(1);
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });
});

describe("AiChangeLedger 되돌리기 — 링크와 열린 탭을 지킨다", () => {
  it("편집을 되돌리면 같은 파일의 내용만 바꾼다", async () => {
    // 예전에는 파일을 휴지통에 넣고 새로 만들어, 열린 탭이 닫혔다.
    const fs = makeApp({ "note.md": "before" });
    const ledger = new AiChangeLedger(fs.app, ".ledger.json");
    await ledger.run("edit_note", ["note.md"], async () => fs.write("note.md", "after"));

    expect((await ledger.undoLast()).ok).toBe(true);

    expect(fs.text("note.md")).toBe("before");
    expect(fs.app.vault.modifyBinary).toHaveBeenCalledOnce();
    expect(fs.app.fileManager.trashFile).not.toHaveBeenCalled();
    expect(fs.app.vault.createBinary).not.toHaveBeenCalled();
  });

  it("이동을 되돌리면 이름을 거꾸로 바꿔 다른 노트의 링크도 다시 고친다", async () => {
    // 예전에는 옮긴 파일을 지우고 옛 경로에 새로 만들어, 옮길 때 고쳐진 링크가 깨졌다.
    const fs = makeApp({ "a.md": "본문" });
    const ledger = new AiChangeLedger(fs.app, ".ledger.json");
    await ledger.run("move_file", ["a.md", "b/a.md"], () =>
      fs.app.fileManager.renameFile(fs.app.vault.getAbstractFileByPath("a.md"), "b/a.md"));
    fs.app.fileManager.renameFile.mockClear();

    expect((await ledger.undoLast()).ok).toBe(true);

    expect(fs.app.fileManager.renameFile).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ path: "b/a.md" }), "a.md");
    expect(fs.text("a.md")).toBe("본문");
    expect(fs.exists("b/a.md")).toBe(false);
    expect(fs.app.fileManager.trashFile).not.toHaveBeenCalled();
    expect(fs.app.vault.createBinary).not.toHaveBeenCalled();
  });

  it("폴더 이동은 폴더째 한 번에 이름을 되돌린다", async () => {
    const fs = makeApp({ "old/a.md": "A", "old/sub/b.md": "B" });
    const ledger = new AiChangeLedger(fs.app, ".ledger.json");
    await ledger.run("move_file", ["old", "new"], () =>
      fs.app.fileManager.renameFile(fs.app.vault.getAbstractFileByPath("old"), "new"));
    fs.app.fileManager.renameFile.mockClear();

    await ledger.undoLast();

    expect(fs.app.fileManager.renameFile).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ path: "new" }), "old");
    expect(fs.text("old/sub/b.md")).toBe("B");
    expect(fs.exists("new")).toBe(false);
  });

  it("작업이 폴더 안에 새로 만든 파일만 치우고 나머지는 건드리지 않는다", async () => {
    const fs = makeApp({ "f/a.md": "A" });
    const ledger = new AiChangeLedger(fs.app, ".ledger.json");
    await ledger.run("triage", ["f"], async () => fs.write("f/new.md", "새 파일"));

    await ledger.undoLast();

    expect(fs.exists("f/new.md")).toBe(false);
    expect(fs.text("f/a.md")).toBe("A");
    expect(fs.app.fileManager.trashFile).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ path: "f/new.md" }));
    expect(fs.app.vault.createBinary).not.toHaveBeenCalled();
  });
});

describe("AiChangeLedger 기록 크기 — 되돌릴 때 필요한 내용만 남긴다", () => {
  it("이름만 바꾼 파일은 내용을 복사해 두지 않는다", async () => {
    // 예전에는 폴더 하나를 옮겨도 그 안의 모든 파일을 base64 로 두 번(전·후) 저장했다.
    const fs = makeApp({ "old/a.md": "A", "old/b.md": "B" });
    const ledger = new AiChangeLedger(fs.app, ".ledger.json");
    await ledger.run("move_file", ["old", "new"], () =>
      fs.app.fileManager.renameFile(fs.app.vault.getAbstractFileByPath("old"), "new"));

    expect(JSON.stringify(fs.stored())).not.toContain('"data"');
  });

  it("폴더 안에서 바뀐 파일의 이전 내용만 남긴다", async () => {
    const fs = makeApp({ "f/a.md": "A", "f/b.md": "B" });
    const ledger = new AiChangeLedger(fs.app, ".ledger.json");
    await ledger.run("edit", ["f"], async () => fs.write("f/a.md", "A2"));

    const [record] = fs.stored();
    expect(record.before[0].children).toEqual([
      expect.objectContaining({ path: "f/a.md", data: expect.any(String) }),
      expect.not.objectContaining({ data: expect.anything() }),
    ]);
    expect(JSON.stringify(record.after)).not.toContain('"data"');
  });

  it("아주 큰 파일 묶음은 되돌리기 기록 없이 작업만 한다", async () => {
    const fs = makeApp({ "big.bin": "x".repeat(16) });
    const file = fs.app.vault.getAbstractFileByPath;
    fs.app.vault.getAbstractFileByPath = (path: string) => {
      const target = file(path);
      if (target) Object.assign(target.stat, { size: AI_CHANGE_SNAPSHOT_MAX_BYTES + 1 });
      return target;
    };
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const ledger = new AiChangeLedger(fs.app, ".ledger.json");

    const result = await ledger.run("delete_file", ["big.bin"], async () => "done");

    expect(result).toBe("done");
    expect(ledger.list()).toHaveLength(0);
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });

  it("예전 형식(전후 내용을 모두 담은) 기록도 읽어서 되돌린다", async () => {
    const fs = makeApp({ "note.md": "after" });
    const encode = (text: string) => Buffer.from(text).toString("base64");
    fs.setStored([{
      id: "old", label: "edit_note", createdAt: 1,
      before: [{ path: "note.md", kind: "file", data: encode("before") }],
      after: [{ path: "note.md", kind: "file", data: encode("after") }],
    }]);
    const ledger = new AiChangeLedger(fs.app, ".ledger.json");
    await ledger.load();

    expect((await ledger.undoLast()).ok).toBe(true);
    expect(fs.text("note.md")).toBe("before");
  });
});

describe("AiChangeLedger 되돌리기 실패 문구의 언어", () => {
  async function failMessage(locale?: "en" | "ko"): Promise<string> {
    const fs = makeApp({ "note.md": "after" });
    const encode = (text: string) => Buffer.from(text).toString("base64");
    // 되돌릴 내용(data)이 빠진 기록 — 원복할 수 없다.
    fs.setStored([{
      id: "broken", label: "edit_note", createdAt: 1,
      before: [{ path: "note.md", kind: "file", hash: "nope" }],
      after: [{ path: "note.md", kind: "file", data: encode("after") }],
    }]);
    const ledger = new AiChangeLedger(fs.app, ".ledger.json", locale && (() => locale));
    await ledger.load();
    return ledger.undoLast().then(() => "", (error: Error) => error.message);
  }

  it("locale 이 없으면 영어, ko 면 한국어로 알린다", async () => {
    expect(await failMessage()).toBe(AI_CHANGE_LEDGER_I18N.en.missingSnapshot("note.md"));
    expect(await failMessage("ko")).toBe(AI_CHANGE_LEDGER_I18N.ko.missingSnapshot("note.md"));
  });
});

describe("AiChangeLedger 충돌 — 막힌 기록은 건너뛸 수 있다", () => {
  it("마지막 기록을 빼면 그 이전 기록을 되돌릴 수 있다", async () => {
    // 예전에는 마지막 기록 하나가 충돌하면 그 아래 기록은 영영 되돌릴 수 없었다.
    const fs = makeApp({ "a.md": "a0", "b.md": "b0" });
    const ledger = new AiChangeLedger(fs.app, ".ledger.json");
    await ledger.run("edit a", ["a.md"], async () => fs.write("a.md", "a1"));
    await ledger.run("edit b", ["b.md"], async () => fs.write("b.md", "b1"));
    fs.write("b.md", "사용자가 고침");
    expect(await ledger.undoLast()).toMatchObject({ ok: false, reason: "conflict" });

    expect((await ledger.discardLast())?.label).toBe("edit b");
    expect(await ledger.undoLast()).toMatchObject({ ok: true, record: expect.objectContaining({ label: "edit a" }) });

    expect(fs.text("a.md")).toBe("a0");
    expect(fs.text("b.md")).toBe("사용자가 고침");
    expect(fs.stored()).toEqual([]);
  });
});

describe("AiChangeLedger 환경", () => {
  it("WebCrypto 가 없는 환경에서도 기록하고 되돌린다", async () => {
    // 해시를 못 구해 스냅샷이 실패하면, 파일을 바꾸는 도구가 전부 실행되지 않는다.
    vi.stubGlobal("crypto", { randomUUID: () => "id" });
    try {
      const fs = makeApp({ "note.md": "before" });
      const ledger = new AiChangeLedger(fs.app, ".ledger.json");
      await ledger.run("edit_note", ["note.md"], async () => fs.write("note.md", "after"));

      expect((await ledger.undoLast()).ok).toBe(true);
      expect(fs.text("note.md")).toBe("before");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("AiChangeLedger.runMoves — 이름 바꾸기만 기록한다", () => {
  const move = (fs: ReturnType<typeof makeApp>, from: string, to: string) =>
    fs.app.fileManager.renameFile(fs.app.vault.getAbstractFileByPath(from), to);

  it("파일 내용을 읽지 않고 이동만 기록한다", async () => {
    const fs = makeApp({ "Inbox/a.md": "A", "todo.md": "T" });
    const ledger = new AiChangeLedger(fs.app, ".ledger.json");
    const readBinary = vi.spyOn(fs.app.vault, "readBinary");

    await ledger.runMoves("para-organize", ["Inbox", "P/Inbox", "todo.md", "A/todo.md"], async () => {
      await move(fs, "Inbox", "P/Inbox");
      await move(fs, "todo.md", "A/todo.md");
    });

    expect(readBinary).not.toHaveBeenCalled();
    expect(fs.stored()).toEqual([
      expect.objectContaining({
        label: "para-organize",
        before: [],
        after: [],
        moves: [{ from: "Inbox", to: "P/Inbox" }, { from: "todo.md", to: "A/todo.md" }],
      }),
    ]);
  });

  it("20MB 를 넘는 폴더 이동도 기록하고 되돌린다", async () => {
    // run() 은 이 크기면 기록 없이 실행한다. 폴더째 옮기면 쉽게 넘는다.
    const fs = makeApp({ "Big/a.md": "x".repeat(AI_CHANGE_SNAPSHOT_MAX_BYTES + 1) });
    const ledger = new AiChangeLedger(fs.app, ".ledger.json");
    await ledger.runMoves("para-organize", ["Big", "P/Big"], () => move(fs, "Big", "P/Big"));

    expect((await ledger.undoLast()).ok).toBe(true);
    expect(fs.exists("Big/a.md")).toBe(true);
    expect(fs.exists("P/Big")).toBe(false);
  });

  it("이동이 없으면 기록하지 않는다", async () => {
    const fs = makeApp({ "todo.md": "T" });
    const ledger = new AiChangeLedger(fs.app, ".ledger.json");
    await ledger.runMoves("para-organize", ["todo.md", "A/todo.md"], async () => undefined);
    expect(fs.stored()).toEqual([]);
  });

  it("작업이 예외로 끝나면 그때까지의 이동을 기록하고 원래 예외를 올린다", async () => {
    const fs = makeApp({ "a.md": "A", "b.md": "B" });
    const ledger = new AiChangeLedger(fs.app, ".ledger.json");
    await expect(
      ledger.runMoves("para-organize", ["a.md", "P/a.md", "b.md", "P/b.md"], async () => {
        await move(fs, "a.md", "P/a.md");
        throw new Error("디스크 오류");
      })
    ).rejects.toThrow("디스크 오류");
    expect(fs.stored()[0].moves).toEqual([{ from: "a.md", to: "P/a.md" }]);
  });

  it("되돌리면 이름만 되돌리고 그사이 고친 내용은 남긴다", async () => {
    const fs = makeApp({ "todo.md": "T" });
    const ledger = new AiChangeLedger(fs.app, ".ledger.json");
    await ledger.runMoves("para-organize", ["todo.md", "A/todo.md"], () => move(fs, "todo.md", "A/todo.md"));
    fs.write("A/todo.md", "고침");

    expect((await ledger.undoLast()).ok).toBe(true);
    expect(fs.text("todo.md")).toBe("고침");
  });

  it("옮긴 항목이 그 자리에 없으면 아무것도 되돌리지 않고 충돌로 알린다", async () => {
    const fs = makeApp({ "a.md": "A", "b.md": "B" });
    const ledger = new AiChangeLedger(fs.app, ".ledger.json");
    await ledger.runMoves("para-organize", ["a.md", "P/a.md", "b.md", "P/b.md"], async () => {
      await move(fs, "a.md", "P/a.md");
      await move(fs, "b.md", "P/b.md");
    });
    await move(fs, "P/b.md", "R/b.md"); // 사용자가 다시 옮겼다
    fs.app.fileManager.renameFile.mockClear();

    expect(await ledger.undoLast()).toMatchObject({ ok: false, reason: "conflict" });
    expect(fs.app.fileManager.renameFile).not.toHaveBeenCalled();
    expect(fs.exists("P/a.md")).toBe(true);
  });

  it("원래 자리가 차 있으면 충돌로 알린다", async () => {
    const fs = makeApp({ "todo.md": "T" });
    const ledger = new AiChangeLedger(fs.app, ".ledger.json");
    await ledger.runMoves("para-organize", ["todo.md", "A/todo.md"], () => move(fs, "todo.md", "A/todo.md"));
    fs.write("todo.md", "새 노트");

    expect(await ledger.undoLast()).toMatchObject({ ok: false, reason: "conflict" });
    expect(fs.text("todo.md")).toBe("새 노트");
  });

  it("이동만 한 기록도 다시 불러온 원장에서 되돌린다", async () => {
    const fs = makeApp({ "todo.md": "T" });
    await new AiChangeLedger(fs.app, ".ledger.json").runMoves(
      "para-organize", ["todo.md", "A/todo.md"], () => move(fs, "todo.md", "A/todo.md"));
    const reloaded = new AiChangeLedger(fs.app, ".ledger.json");
    await reloaded.load();

    expect((await reloaded.undoLast()).ok).toBe(true);
    expect(fs.exists("todo.md")).toBe(true);
  });
});

describe("changedPaths", () => {
  it("내용을 기록한 것은 after 경로를, 이동만 한 것은 옮긴 뒤 경로를 돌려준다", () => {
    const base = { id: "1", label: "x", createdAt: 0, before: [] };
    expect(changedPaths({ ...base, after: [{ path: "a.md", kind: "missing" }], moves: [] })).toEqual(["a.md"]);
    expect(changedPaths({ ...base, after: [], moves: [{ from: "a.md", to: "P/a.md" }] })).toEqual(["P/a.md"]);
  });
});

describe("AiChangeLedger.runMoves — 이어진 이동", () => {
  const move = (fs: ReturnType<typeof makeApp>, from: string, to: string) =>
    fs.app.fileManager.renameFile(fs.app.vault.getAbstractFileByPath(from), to);

  it("파일을 옮기고 그 폴더를 다시 옮겨도 되돌린다", async () => {
    const fs = makeApp({ "todo.md": "T", "Inbox/keep.md": "K" });
    const ledger = new AiChangeLedger(fs.app, ".ledger.json");
    await ledger.runMoves("para-organize", ["todo.md", "Inbox", "P"], async () => {
      await move(fs, "todo.md", "Inbox/todo.md");
      await move(fs, "Inbox", "P/Inbox");
    });

    expect((await ledger.undoLast()).ok).toBe(true);
    expect(fs.exists("todo.md")).toBe(true);
    expect(fs.exists("Inbox/keep.md")).toBe(true);
    expect(fs.exists("P/Inbox")).toBe(false);
  });

  it("옮긴 자리를 다른 이동이 다시 채워도 되돌린다", async () => {
    const fs = makeApp({ "A/x.md": "1", "x.md": "2" });
    const ledger = new AiChangeLedger(fs.app, ".ledger.json");
    await ledger.runMoves("para-organize", ["A/x.md", "P/x.md", "x.md"], async () => {
      await move(fs, "A/x.md", "P/x.md");
      await move(fs, "x.md", "A/x.md");
    });

    expect((await ledger.undoLast()).ok).toBe(true);
    expect(fs.text("A/x.md")).toBe("1");
    expect(fs.text("x.md")).toBe("2");
  });
});
