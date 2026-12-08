// 승인 흐름과 Second Brain 명령이 플러그인에서 쓰는 것. 플러그인이 이 모양을 그대로 만족한다.
// 흐름이 플러그인 전체가 아니라 이것만 받으면, 테스트에서 가짜로 바꿔 끼울 수 있다.

import type { App, Command, EventRef } from "obsidian";
import type { AiChangeLedger } from "../../ai-change-ledger";
import type { KeyedTaskQueue } from "../../keyed-task-queue";
import type { ToolExecutor } from "../../obsidian-tools";
import type { GeminiAssistantSettings, IAiClient } from "../../types";
import type { VaultIndexer } from "../../vault-indexer";
import type { SecondBrainContext, SecondBrainScheduler } from "../scheduler";

export interface ReviewFlowHost {
  readonly app: App;
  readonly settings: GeminiAssistantSettings;
  readonly indexer: VaultIndexer;
  readonly aiClient: IAiClient;
  readonly aiChangeLedger: AiChangeLedger;
  /** 같은 파일의 색인 작업을 한 줄로 세우는 큐. 승인 뒤 재색인도 여기에 넣는다. */
  readonly indexQueue: KeyedTaskQueue;
  buildSecondBrainContext(): SecondBrainContext;
  registerEvent(eventRef: EventRef): void;
}

export interface SecondBrainCommandHost extends ReviewFlowHost {
  readonly toolExecutor: ToolExecutor;
  readonly secondBrainScheduler: SecondBrainScheduler;
  saveSettings(): Promise<void>;
  addCommand(command: Command): Command;
}
