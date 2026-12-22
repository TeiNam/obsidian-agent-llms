import type { Locale } from "../types";
import { MIN_GROUP_NOTES } from "./neighbors";
import { PARA_MAX_CLASSIFICATIONS } from "./planner";

const MAX_CALLS = PARA_MAX_CLASSIFICATIONS;

const en = {
  title: "Organize with P.A.R.A",
  intro:
    "This finds your Projects, Areas, Resources and Archives folders, or creates them if they are missing. " +
    "It then suggests moves for folders outside P.A.R.A, notes that have no place, and notes that do not fit where they are. " +
    "Folders that plugins use are left alone, and nothing is moved into Archives. " +
    "To decide, these are sent to the AI you configured: the note path, title and first 1,500 characters; candidate folder paths with the titles of their closest notes (up to 5); " +
    `and, for a folder, its name and recent note titles (up to 10). The AI is called at most ${MAX_CALLS} times per run. ` +
    "Only the moves you approve are applied.",
  start: "Start",
  stop: "Stop",
  stopping: "Stopping... If an AI call is in progress, this waits for it to finish.",
  close: "Close",
  phaseNeighbors: (done: number, total: number) => `Finding similar notes: ${done} / ${total}`,
  phaseFolders: (done: number, total: number) => `Checking folders: ${done} / ${total}`,
  phaseNotes: (done: number, total: number) => `Checking notes: ${done} / ${total}`,
  stopped: "Stopped. No suggestions were made.",
  duplicateRoots: "There is more than one root folder for the same category. Merge them into one, then run this again.",
  duplicateRootLine: (category: string, folders: string) => `${category}: ${folders}`,
  categoryNames: { projects: "Projects", areas: "Areas", resources: "Resources", archives: "Archives" },
  nothingToMove: "No moves to suggest.",
  createRoots: "Create P.A.R.A folders",
  rootsCreated: (names: string) => `Created folders: ${names}`,
  failed: (message: string) => `Could not organize: ${message}`,
  reviewTitle: "Review suggested moves",
  reviewIntro: "Check the moves you want. Nothing is moved until you apply.",
  selectAll: "Select all",
  cancel: "Cancel",
  sectionFolders: (n: number) => `Folders (${n})`,
  sectionNotes: (n: number) => `Notes (${n})`,
  folderWarning:
    "Some folders that other plugins use may not have been detected. Do not check a folder that a plugin uses.",
  rootsToCreate: (names: string) => `Applying will create these folders: ${names}`,
  apply: (n: number) => `Apply ${n} move${n === 1 ? "" : "s"}`,
  applying: "Applying...",
  applied: (moved: number, skipped: number, failed: number) =>
    [
      `Moved ${moved}.`,
      skipped > 0 ? `Skipped ${skipped} because the vault changed after the suggestion.` : "",
      failed > 0 ? `${failed} could not be moved. See the developer console for the paths.` : "",
    ]
      .filter(Boolean)
      .join(" "),
  applyFailed: (message: string) => `Could not apply the moves: ${message}`,
  protectedHeading: (n: number) => `Protected folders (${n})`,
  protectedFiles: (source: string, n: number) => `Protected notes (${source}): ${n}`,
  sourceSelf: "this plugin",
  sourceCore: {
    templates: "Obsidian templates",
    "daily-notes": "Obsidian daily notes",
    "zk-prefixer": "Obsidian unique notes",
    attachments: "Obsidian attachments",
  },
  sourceNameMatch: (name: string) => `name matches ${name}`,
  skipNoVector: (n: number) => `Skipped ${n} notes that have no index vector. Update the index to check more.`,
  skipSmallGroup: (n: number) => `Skipped ${n} notes in folders with fewer than ${MIN_GROUP_NOTES} notes, which is too few to judge.`,
  skipNameTaken: (n: number) => `Skipped ${n} moves because the name is already taken.`,
  skipLlmFailed: (n: number) => `Skipped ${n} items because the AI call failed or its answer could not be used.`,
  skipOverLimit: (limit: number, n: number) => `Skipped ${n} items over the limit of ${limit} AI calls.`,
  kept: (n: number) => `Left in place by the AI: ${n}`,
  unreadablePlugins: (n: number) =>
    n === 1
      ? "Could not read the settings of 1 plugin, so its folders may not be protected."
      : `Could not read the settings of ${n} plugins, so their folders may not be protected.`,
  backendStopped: (failures: number, unchecked: number) =>
    `Stopped after ${failures} errors in a row. ${unchecked} items were not checked.`,
  errorsHeading: (n: number) => `Errors (${n})`,
};

export type ParaText = typeof en;

const ko: ParaText = {
  title: "P.A.R.A로 정리",
  intro:
    "Projects, Areas, Resources, Archives 폴더를 찾고, 없으면 만듭니다. " +
    "그다음 P.A.R.A 밖의 폴더, 자리가 없는 노트, 지금 자리에 맞지 않는 노트를 어디로 옮길지 제안합니다. " +
    "플러그인이 쓰는 폴더는 건드리지 않고, Archives 로는 옮기지 않습니다. " +
    "판단을 위해 설정한 AI에 다음을 보냅니다. 노트의 경로, 제목, 본문 앞 1,500자, 후보 폴더 경로와 그 안의 가까운 노트 제목(최대 5개), " +
    `폴더를 판단할 때는 폴더 이름과 최근 노트 제목(최대 10개)입니다. AI 호출은 한 번 실행에 ${MAX_CALLS}번 이하입니다. ` +
    "승인한 것만 옮깁니다.",
  start: "시작",
  stop: "중지",
  stopping: "중지하는 중... AI 호출이 진행 중이면 그 호출이 끝날 때까지 기다립니다.",
  close: "닫기",
  phaseNeighbors: (done, total) => `비슷한 노트 찾는 중: ${done} / ${total}`,
  phaseFolders: (done, total) => `폴더 확인 중: ${done} / ${total}`,
  phaseNotes: (done, total) => `노트 확인 중: ${done} / ${total}`,
  stopped: "중지했습니다. 제안은 만들지 않았습니다.",
  duplicateRoots: "같은 분류의 루트 폴더가 여러 개입니다. 하나로 합친 뒤 다시 실행해 주세요.",
  duplicateRootLine: (category, folders) => `${category}: ${folders}`,
  categoryNames: { projects: "Projects", areas: "Areas", resources: "Resources", archives: "Archives" },
  nothingToMove: "제안할 이동이 없습니다.",
  createRoots: "P.A.R.A 폴더 만들기",
  rootsCreated: (names) => `폴더를 만들었습니다: ${names}`,
  failed: (message) => `정리하지 못했습니다: ${message}`,
  reviewTitle: "제안한 이동 검토",
  reviewIntro: "옮기고 싶은 것을 체크하세요. 적용하기 전에는 아무것도 옮기지 않습니다.",
  selectAll: "모두 선택",
  cancel: "취소",
  sectionFolders: (n) => `폴더 (${n})`,
  sectionNotes: (n) => `노트 (${n})`,
  folderWarning: "다른 플러그인이 쓰는 폴더를 모두 알아내지 못했을 수 있습니다. 플러그인이 쓰는 폴더라면 체크하지 마세요.",
  rootsToCreate: (names) => `적용하면 이 폴더를 새로 만듭니다: ${names}`,
  apply: (n) => `${n}개 이동 적용`,
  applying: "적용하는 중...",
  applied: (moved, skipped, failed) =>
    [
      `${moved}개를 옮겼습니다.`,
      skipped > 0 ? `제안 뒤 볼트가 바뀌어 ${skipped}개는 건너뛰었습니다.` : "",
      failed > 0 ? `${failed}개는 옮기지 못했습니다. 경로는 개발자 콘솔에서 볼 수 있습니다.` : "",
    ]
      .filter(Boolean)
      .join(" "),
  applyFailed: (message) => `이동을 적용하지 못했습니다: ${message}`,
  protectedHeading: (n) => `보호 폴더 (${n})`,
  protectedFiles: (source, n) => `보호 노트 (${source}): ${n}개`,
  sourceSelf: "이 플러그인",
  sourceCore: {
    templates: "Obsidian 템플릿",
    "daily-notes": "Obsidian 일일 노트",
    "zk-prefixer": "Obsidian 고유 노트",
    attachments: "Obsidian 첨부 파일",
  },
  sourceNameMatch: (name) => `이름 일치: ${name}`,
  skipNoVector: (n) => `색인 벡터가 없어 노트 ${n}개를 건너뛰었습니다. 색인을 갱신하면 더 볼 수 있습니다.`,
  skipSmallGroup: (n) => `노트가 ${MIN_GROUP_NOTES}개 미만이라 판단할 수 없는 폴더에 있는 노트 ${n}개를 건너뛰었습니다.`,
  skipNameTaken: (n) => `같은 이름이 이미 있어 ${n}개 이동을 건너뛰었습니다.`,
  skipLlmFailed: (n) => `AI 호출이 실패했거나 답을 쓸 수 없어 ${n}개를 건너뛰었습니다.`,
  skipOverLimit: (limit, n) => `AI 호출 한도(${limit}번)를 넘어 ${n}개를 건너뛰었습니다.`,
  kept: (n) => `AI가 그대로 두기로 한 것 ${n}개`,
  unreadablePlugins: (n) => `${n}개 플러그인의 설정을 읽지 못해 그 폴더는 보호되지 않을 수 있습니다.`,
  backendStopped: (failures, unchecked) => `오류가 ${failures}번 연속 나서 멈췄습니다. ${unchecked}개는 확인하지 못했습니다.`,
  errorsHeading: (n) => `오류 (${n})`,
};

const ja: ParaText = {
  title: "P.A.R.A で整理",
  intro:
    "Projects、Areas、Resources、Archives のフォルダーを探し、なければ作成します。" +
    "そのうえで、P.A.R.A の外にあるフォルダー、置き場所のないノート、今の場所に合わないノートの移動先を提案します。" +
    "プラグインが使うフォルダーには触れず、Archives へは移動しません。" +
    "判断のため、設定した AI に次の内容を送ります。ノートのパス、タイトル、本文の先頭 1,500 文字、候補フォルダーのパスとその中の近いノートのタイトル(最大 5 件)、" +
    `フォルダーを判断するときはフォルダー名と最近のノートのタイトル(最大 10 件)です。AI の呼び出しは 1 回の実行につき ${MAX_CALLS} 回までです。` +
    "承認したものだけを移動します。",
  start: "開始",
  stop: "中止",
  stopping: "中止しています... AIの呼び出し中は、その呼び出しが終わるまで待ちます。",
  close: "閉じる",
  phaseNeighbors: (done, total) => `似たノートを探しています: ${done} / ${total}`,
  phaseFolders: (done, total) => `フォルダーを確認しています: ${done} / ${total}`,
  phaseNotes: (done, total) => `ノートを確認しています: ${done} / ${total}`,
  stopped: "中止しました。提案は作成していません。",
  duplicateRoots: "同じ分類のルートフォルダーが複数あります。1 つにまとめてから、もう一度実行してください。",
  duplicateRootLine: (category, folders) => `${category}: ${folders}`,
  categoryNames: { projects: "Projects", areas: "Areas", resources: "Resources", archives: "Archives" },
  nothingToMove: "提案する移動はありません。",
  createRoots: "P.A.R.A フォルダーを作成",
  rootsCreated: (names) => `フォルダーを作成しました: ${names}`,
  failed: (message) => `整理できませんでした: ${message}`,
  reviewTitle: "提案された移動の確認",
  reviewIntro: "移動したいものにチェックを入れてください。適用するまで何も移動しません。",
  selectAll: "すべて選択",
  cancel: "キャンセル",
  sectionFolders: (n) => `フォルダー (${n})`,
  sectionNotes: (n) => `ノート (${n})`,
  folderWarning: "他のプラグインが使うフォルダーをすべて検出できていない可能性があります。プラグインが使うフォルダーならチェックしないでください。",
  rootsToCreate: (names) => `適用すると次のフォルダーを新しく作成します: ${names}`,
  apply: (n) => `${n}件の移動を適用`,
  applying: "適用しています...",
  applied: (moved, skipped, failed) =>
    [
      `${moved}件を移動しました。`,
      skipped > 0 ? `提案の後で保管庫が変わったため、${skipped}件はスキップしました。` : "",
      failed > 0 ? `${failed}件は移動できませんでした。パスは開発者コンソールで確認できます。` : "",
    ]
      .filter(Boolean)
      .join(""),
  applyFailed: (message) => `移動を適用できませんでした: ${message}`,
  protectedHeading: (n) => `保護フォルダー (${n})`,
  protectedFiles: (source, n) => `保護ノート (${source}): ${n}件`,
  sourceSelf: "このプラグイン",
  sourceCore: {
    templates: "Obsidian テンプレート",
    "daily-notes": "Obsidian デイリーノート",
    "zk-prefixer": "Obsidian ユニークノート",
    attachments: "Obsidian 添付ファイル",
  },
  sourceNameMatch: (name) => `名前が一致: ${name}`,
  skipNoVector: (n) => `インデックスのベクトルがないノート${n}件をスキップしました。インデックスを更新するとさらに確認できます。`,
  skipSmallGroup: (n) => `ノートが${MIN_GROUP_NOTES}件未満で判断できないフォルダーにあるノート${n}件をスキップしました。`,
  skipNameTaken: (n) => `同じ名前がすでにあるため、${n}件の移動をスキップしました。`,
  skipLlmFailed: (n) => `AI の呼び出しに失敗したか、回答を使えなかったため、${n}件をスキップしました。`,
  skipOverLimit: (limit, n) => `AI の呼び出し上限(${limit}回)を超えたため、${n}件をスキップしました。`,
  kept: (n) => `AIがそのままにしたもの: ${n}件`,
  unreadablePlugins: (n) => `${n}個のプラグインの設定を読めなかったため、そのフォルダーは保護されていない可能性があります。`,
  backendStopped: (failures, unchecked) => `エラーが${failures}回続いたため中止しました。${unchecked}件は確認できていません。`,
  errorsHeading: (n) => `エラー (${n})`,
};

export const PARA_I18N: Record<Locale, ParaText> = { en, ko, ja };

export function paraText(locale: Locale): ParaText {
  return PARA_I18N[locale];
}
