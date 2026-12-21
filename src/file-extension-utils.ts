// 파일 확장자 필터링 유틸리티
// addFileContext()에서 사용하는 허용 확장자 목록과 헬퍼 함수

/** 텍스트 기반 파일 확장자 허용 목록 */
export const ALLOWED_TEXT_EXTENSIONS: string[] = [
  'md', 'txt', 'json', 'yaml', 'yml', 'csv', 'xml', 'html', 'css', 'js', 'ts',
];

/** 볼트에 영구 저장해 RAG 검색 대상으로 삼는 텍스트 확장자 */
export const INDEXABLE_TEXT_EXTENSIONS: string[] = [
  'md', 'txt', 'csv', 'json', 'html',
];

/**
 * 글로 읽으면 깨진 글자만 나오는 오디오·영상·이미지·압축·오피스 확장자.
 * 바이너리 첨부 형식(이미지·문서, provider-utils)에 없는 것들이다. read_note 는 이 파일을 열지 않는다.
 */
export const NON_TEXT_EXTENSIONS: readonly string[] = [
  'mp3', 'wav', 'm4a', 'ogg', 'flac', '3gp', 'aac', 'opus',
  'mp4', 'webm', 'ogv', 'mov', 'mkv', 'avi',
  'avif', 'bmp', 'heic', 'heif', 'tif', 'tiff', 'ico',
  'zip', '7z', 'rar', 'gz', 'tar', 'ppt', 'pptx', 'hwp', 'epub',
];

/**
 * 파일 확장자가 텍스트 기반인지 판단하는 헬퍼 함수
 * @param extension - 파일 확장자 (점 없이, 예: "md", "json")
 * @returns 허용된 텍스트 확장자이면 true, 아니면 false
 */
export function isAllowedTextExtension(extension: string): boolean {
  return ALLOWED_TEXT_EXTENSIONS.includes(extension.toLowerCase());
}

/** 파일 확장자가 영구 RAG 인덱싱 대상인지 판단한다. */
export function isIndexableTextExtension(extension: string): boolean {
  return INDEXABLE_TEXT_EXTENSIONS.includes(extension.toLowerCase());
}
