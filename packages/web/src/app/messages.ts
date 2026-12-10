import { ApiError } from '../api.js';
import { NovelImportPlanError, novelImportPlanMessage } from '../novel-import-plan.js';
import { UploadError } from '../uploads.js';

export type WorkbenchTab =
  | 'project-guide'
  | 'sources'
  | 'bible'
  | 'development'
  | 'outline'
  | 'crew'
  | 'shootability'
  | 'line-comments'
  | 'versions'
  | 'formal-script'
  | 'editorial'
  | 'trends'
  | 'trend-reviews'
  | 'anchors'
  | 'director';

const ERROR_MESSAGES: Readonly<Record<string, string>> = {
  INVALID_CREDENTIAL: '访问凭证格式不正确。',
  UNAUTHENTICATED: '连接已失效，请重新连接工作区。',
  FORBIDDEN: '当前账号没有此操作的项目权限。',
  NOT_FOUND: '来源不存在，或来源功能尚未开启。',
  CONFLICT: '来源或进度已变化，请刷新后重试。',
  INPUT_LIMIT: '文件或结构超过支持上限，请分批导入或缩小文件。',
  MALFORMED_DOCUMENT: '文件结构损坏、无可读文本层（如纯扫描 PDF）或无法识别，原文件未改动。',
  INVALID_ENCODING: '请使用有效的 UTF-8 文本文件。',
  INVALID_TEXT: '文本包含无效字符。',
  INVALID_FILE: '文件为空、名称过长或格式不受支持。',
  READ_FAILED: '无法读取文件，请重新选择。',
  HASH_FAILED: '无法校验文件，请使用 HTTPS 或本机地址。',
  NETWORK_FAILED: '连接中断，请重试；相同文件的已完成批次不会重复追加。',
  TIMEOUT: '请求超时，可重试；相同文件的已完成批次不会重复追加。',
  UPLOAD_FAILED: '导入未完成，可重新选择同一文件继续。',
  STORAGE_FAILED: '来源存储暂不可用，请稍后重试。',
  BAD_RESPONSE: '服务返回了无法识别的结果，请检查服务版本。',
  UNSUPPORTED_FORMAT: '当前文件格式暂不支持，或文件包含 DRM / 密码加密保护。',
};

export function messageFor(error: unknown): string {
  if (error instanceof NovelImportPlanError) return novelImportPlanMessage(error);
  const code = error instanceof ApiError || error instanceof UploadError ? error.code : 'UNKNOWN';
  return ERROR_MESSAGES[code] ?? '操作未完成，请重试。';
}
