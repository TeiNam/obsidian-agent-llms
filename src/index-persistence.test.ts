import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadIndexFile, saveIndexFile } from "./index-persistence";

const MAIN = ".index.json";
const BACKUP = ".index.json.bak";

/** 메모리 파일 시스템. `interrupted` 에 넣은 경로는 절반만 쓰고 실패한다(쓰는 중 종료). */
function memoryAdapter(initial: Record<string, string> = {}) {
  const files = new Map(Object.entries(initial));
  const interrupted = new Set<string>();
  return {
    files,
    interrupted,
    exists: vi.fn(async (path: string) => files.has(path)),
    read: vi.fn(async (path: string) => {
      const data = files.get(path);
      if (data === undefined) throw new Error(`ENOENT: ${path}`);
      return data;
    }),
    write: vi.fn(async (path: string, data: string) => {
      if (interrupted.has(path)) {
        files.set(path, data.slice(0, Math.floor(data.length / 2)));
        throw new Error(`write interrupted: ${path}`);
      }
      files.set(path, data);
    }),
  };
}

/** JSON 으로 읽히는 데이터만 받아들이고, 받아들인 데이터를 기록한다. */
function jsonApplier() {
  const applied: string[] = [];
  const apply = (data: string): boolean => {
    try {
      JSON.parse(data);
    } catch {
      return false;
    }
    applied.push(data);
    return true;
  };
  return { applied, apply };
}

const OLD = JSON.stringify({ entries: ["old"] });
const NEW = JSON.stringify({ entries: ["new"] });

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("loadIndexFile", () => {
  it("원본이 없으면 missing 이고 백업은 읽지 않는다", async () => {
    const adapter = memoryAdapter({ [BACKUP]: OLD });
    const { applied, apply } = jsonApplier();

    await expect(loadIndexFile(adapter, MAIN, BACKUP, apply)).resolves.toBe("missing");
    expect(applied).toEqual([]);
    expect(adapter.read).not.toHaveBeenCalled();
  });

  it("원본이 온전하면 원본을 적용한다", async () => {
    const adapter = memoryAdapter({ [MAIN]: NEW, [BACKUP]: OLD });
    const { applied, apply } = jsonApplier();

    await expect(loadIndexFile(adapter, MAIN, BACKUP, apply)).resolves.toBe("loaded");
    expect(applied).toEqual([NEW]);
    expect(adapter.write).not.toHaveBeenCalled();
  });

  it("원본이 깨졌으면 백업을 적용하고 원본을 백업 내용으로 되돌린다", async () => {
    const adapter = memoryAdapter({ [MAIN]: "{\"entries\": [", [BACKUP]: OLD });
    const { applied, apply } = jsonApplier();

    await expect(loadIndexFile(adapter, MAIN, BACKUP, apply)).resolves.toBe("recovered");
    expect(applied).toEqual([OLD]);
    expect(adapter.files.get(MAIN)).toBe(OLD);
  });

  it("원본을 읽다 예외가 나도 백업으로 복구한다", async () => {
    const adapter = memoryAdapter({ [MAIN]: NEW, [BACKUP]: OLD });
    adapter.read.mockRejectedValueOnce(new Error("EIO"));
    const { applied, apply } = jsonApplier();

    await expect(loadIndexFile(adapter, MAIN, BACKUP, apply)).resolves.toBe("recovered");
    expect(applied).toEqual([OLD]);
  });

  it("원본과 백업이 모두 깨졌으면 failed 이고 어느 파일도 쓰지 않는다", async () => {
    const adapter = memoryAdapter({ [MAIN]: "깨짐", [BACKUP]: "{" });
    const { applied, apply } = jsonApplier();

    await expect(loadIndexFile(adapter, MAIN, BACKUP, apply)).resolves.toBe("failed");
    expect(applied).toEqual([]);
    expect(adapter.write).not.toHaveBeenCalled();
  });

  it("원본이 깨졌고 백업이 없으면 failed 다", async () => {
    const adapter = memoryAdapter({ [MAIN]: "깨짐" });
    const { apply } = jsonApplier();

    await expect(loadIndexFile(adapter, MAIN, BACKUP, apply)).resolves.toBe("failed");
  });
});

describe("saveIndexFile", () => {
  it("백업과 원본에 같은 내용을 백업부터 쓴다", async () => {
    const adapter = memoryAdapter({ [MAIN]: OLD, [BACKUP]: OLD });

    await saveIndexFile(adapter, MAIN, BACKUP, NEW);

    expect(adapter.write.mock.calls).toEqual([[BACKUP, NEW], [MAIN, NEW]]);
  });

  it("원본을 쓰다 끊겨도 다음 로드는 백업에서 새 내용을 되살린다", async () => {
    const adapter = memoryAdapter({ [MAIN]: OLD, [BACKUP]: OLD });
    adapter.interrupted.add(MAIN);

    await expect(saveIndexFile(adapter, MAIN, BACKUP, NEW)).rejects.toThrow("interrupted");

    adapter.interrupted.clear();
    const { applied, apply } = jsonApplier();
    await expect(loadIndexFile(adapter, MAIN, BACKUP, apply)).resolves.toBe("recovered");
    expect(applied).toEqual([NEW]);
  });

  it("백업을 쓰다 끊기면 원본을 건드리지 않아 이전 내용이 남는다", async () => {
    const adapter = memoryAdapter({ [MAIN]: OLD, [BACKUP]: OLD });
    adapter.interrupted.add(BACKUP);

    await expect(saveIndexFile(adapter, MAIN, BACKUP, NEW)).rejects.toThrow("interrupted");

    adapter.interrupted.clear();
    const { applied, apply } = jsonApplier();
    await expect(loadIndexFile(adapter, MAIN, BACKUP, apply)).resolves.toBe("loaded");
    expect(applied).toEqual([OLD]);
  });
});
