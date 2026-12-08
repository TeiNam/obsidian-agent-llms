// 저장된 설정(data.json)을 현재 버전에 맞추는 순수 함수 모음.
// DEFAULT_SETTINGS 와 병합하기 전의 원본에 적용한다.

/**
 * 기능과 함께 없앤 설정 키.
 * 0.9.0: To-Do·아카이브·플래너 기능을 뺐고, 읽는 곳이 없던 webClipModel 을 지웠다.
 */
const REMOVED_SETTING_KEYS: readonly string[] = [
  "todoFolder",
  "todoTemplateName",
  "todoArchiveFolder",
  "todoArchiveDays",
  "plannerFolder",
  "timeboxTemplateName",
  "archiveCleanDays",
  "archiveCleanFolder",
  "webClipModel",
];

/**
 * 없앤 기능의 설정 키를 뺀 새 객체를 돌려준다.
 * 그대로 두면 저장할 때마다 data.json 에 다시 쓰여 영원히 남는다.
 */
export function dropRemovedSettings(loaded: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(loaded).filter(([key]) => !REMOVED_SETTING_KEYS.includes(key))
  );
}
