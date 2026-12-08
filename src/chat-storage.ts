// 현재 대화 기록과 세션 목록을 볼트 숨김 파일에 읽고 쓴다.
// 숨김 파일(.으로 시작)은 Vault API 캐시에 없으므로 읽기·존재 확인은 adapter 를 직접 쓴다.

import { Notice, TFile, type App } from "obsidian";
import { BRANDING } from "./branding";
import { upsertSession } from "./chat-sessions";
import { noticeI18n } from "./notice-i18n";
import {
  createSerialWriter,
  loadSessionsWithRecovery,
  saveSessionsWithBackup,
  type FileAdapter,
} from "./session-recovery";
import type { ChatMessage, ChatSession, GeminiAssistantSettings } from "./types";

const CHAT_HISTORY_FILE = BRANDING.files.chatHistory;
const CHAT_SESSIONS_FILE = BRANDING.files.sessions;
const CHAT_SESSIONS_BACKUP_FILE = BRANDING.files.sessionsBackup;

type ChatStorageSettings = Pick<GeminiAssistantSettings, "persistChat" | "language">;

export class ChatStorage {
  // 대화 히스토리 쓰기는 호출 순서를 보존한다. 늦게 끝난 과거 쓰기가 최신 상태를 덮지 못한다.
  private readonly writeChatHistory: (data: string) => Promise<void>;
  private chatHistoryWritePending: Promise<void> = Promise.resolve();

  constructor(
    private readonly app: App,
    private readonly getSettings: () => ChatStorageSettings
  ) {
    this.writeChatHistory = createSerialWriter((data: string) => app.vault.adapter.write(CHAT_HISTORY_FILE, data));
  }

  /** 예약된 대화 기록 쓰기가 끝나면 풀린다. 실패해도 풀린다. */
  whenWritten(): Promise<void> {
    return this.chatHistoryWritePending;
  }

  // 대화 히스토리 로드/저장 (현재 세션 — 하위 호환)
  async loadHistory(): Promise<ChatMessage[]> {
    if (!this.getSettings().persistChat) return [];
    try {
      const adapter = this.app.vault.adapter;
      if (!(await adapter.exists(CHAT_HISTORY_FILE))) return [];
      const parsed: unknown = JSON.parse(await adapter.read(CHAT_HISTORY_FILE));
      return Array.isArray(parsed) ? (parsed as ChatMessage[]) : [];
    } catch {
      // 히스토리 파일 없거나 파싱 실패 시 빈 배열
    }
    return [];
  }

  async saveHistory(messages: ChatMessage[]): Promise<void> {
    if (!this.getSettings().persistChat) return;
    const data = JSON.stringify(messages);
    const pending = this.writeChatHistory(data);
    this.chatHistoryWritePending = pending.catch(() => {});
    try {
      await pending;
    } catch (error) {
      console.error("대화 히스토리 저장 실패:", error);
    }
  }

  // 세션 목록 로드 (session-recovery.ts 모듈 활용)
  async loadSessions(): Promise<ChatSession[]> {
    try {
      const result = await loadSessionsWithRecovery(
        vaultFileAdapter(this.app),
        CHAT_SESSIONS_FILE,
        CHAT_SESSIONS_BACKUP_FILE
      );

      if (result.recovered) {
        new Notice(noticeI18n(this.getSettings().language).sessionRecovered);
      } else if (result.error) {
        new Notice(noticeI18n(this.getSettings().language).sessionRecoverFailed);
      }

      return result.sessions;
    } catch (error) {
      console.error("세션 로드 실패:", error);
      // fallback: 직접 Vault API로 로드 시도
      try {
        const file = this.app.vault.getAbstractFileByPath(CHAT_SESSIONS_FILE);
        if (file && file instanceof TFile) {
          const data = await this.app.vault.read(file);
          return JSON.parse(data) as ChatSession[];
        }
      } catch (fallbackError) {
        console.error("세션 로드 fallback 실패:", fallbackError);
      }
      return [];
    }
  }

  // 세션 목록 저장 (session-recovery.ts 모듈 활용)
  async saveSessions(sessions: ChatSession[]): Promise<void> {
    try {
      await saveSessionsWithBackup(vaultFileAdapter(this.app), sessions, CHAT_SESSIONS_FILE, CHAT_SESSIONS_BACKUP_FILE);
    } catch (error) {
      console.error("세션 저장 실패:", error);
      // fallback: 직접 Vault API로 저장 시도
      try {
        const data = JSON.stringify(sessions);
        const file = this.app.vault.getAbstractFileByPath(CHAT_SESSIONS_FILE);
        if (file && file instanceof TFile) {
          await this.app.vault.modify(file, data);
        } else {
          try {
            await this.app.vault.create(CHAT_SESSIONS_FILE, data);
          } catch {
            const retry = this.app.vault.getAbstractFileByPath(CHAT_SESSIONS_FILE);
            if (retry && retry instanceof TFile) {
              await this.app.vault.modify(retry, data);
            }
          }
        }
      } catch (fallbackError) {
        console.error("세션 저장 fallback 실패:", fallbackError);
      }
    }
  }

  /** 현재 대화를 세션으로 저장한다. 다시 연 대화는 새로 만들지 않고 그 세션을 덮어쓴다. */
  async saveCurrentAsSession(messages: ChatMessage[]): Promise<void> {
    // 대화 저장을 끈 사용자의 대화는 세션 파일에도 남기지 않는다.
    if (!this.getSettings().persistChat || messages.length === 0) return;
    const sessions = await this.loadSessions();
    await this.saveSessions(upsertSession(sessions, messages, Date.now()));
  }

  // 모든 세션 삭제
  async clearAll(): Promise<void> {
    await this.saveSessions([]);
    // 현재 히스토리 파일도 삭제
    try {
      // 파일 존재 확인보다 먼저 예약된 저장이 늦게 끝날 수 있으므로 항상 마지막 쓰기로 넣는다.
      const pending = this.writeChatHistory("[]");
      this.chatHistoryWritePending = pending.catch(() => {});
      await pending;
    } catch { /* 무시 */ }
  }
}

// Obsidian Vault API를 FileAdapter 인터페이스로 감싸는 어댑터 생성
function vaultFileAdapter(app: App): FileAdapter {
  const vault = app.vault;
  return {
    exists: async (path: string): Promise<boolean> => {
      // 숨김 파일(.으로 시작)은 Vault API 캐시에 포함되지 않으므로 adapter를 직접 사용
      return await vault.adapter.exists(path);
    },
    read: async (path: string): Promise<string> => {
      // 숨김 파일(.으로 시작)은 Vault API 캐시에 포함되지 않으므로 adapter를 직접 사용
      return await vault.adapter.read(path);
    },
    write: async (path: string, data: string): Promise<void> => {
      const file = vault.getAbstractFileByPath(path);
      if (file && file instanceof TFile) {
        await vault.modify(file, data);
      } else {
        // 캐시에 없지만 파일은 존재할 수 있으므로 adapter로 직접 쓰기 (숨김 파일 대응)
        await vault.adapter.write(path, data);
      }
    },
    create: async (path: string, data: string): Promise<void> => {
      try {
        await vault.create(path, data);
      } catch {
        // race condition: 다른 호출이 먼저 파일을 생성한 경우
        // getAbstractFileByPath 캐시가 stale할 수 있으므로 adapter를 직접 사용
        const existing = vault.getAbstractFileByPath(path);
        if (existing && existing instanceof TFile) {
          await vault.modify(existing, data);
        } else {
          // 캐시에 없지만 파일은 존재하는 경우 adapter로 직접 쓰기 (숨김 파일 대응)
          await vault.adapter.write(path, data);
        }
      }
    },
  };
}
