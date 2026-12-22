import type { ParaRunPlan } from "../para/planner";

// 요약·승인 화면·진행 모달 테스트가 같이 쓴다
export const EMPTY_PLAN: ParaRunPlan = {
  proposals: [], missingRoots: [], protection: { folders: [], files: [] }, unreadablePlugins: 0,
  skipped: { noVector: 0, smallGroup: 0, nameTaken: 0, llmFailed: 0, overLimit: 0 }, kept: 0, backendStop: null, errors: [],
};
