export const unitNames: Readonly<Record<string, string>> = {
  frontmatter:'前言',chapter:'章节',scene:'场景',action:'动作',character:'角色',dialogue:'对白',
  parenthetical:'提示',transition:'转场',note:'注释',lyric:'歌词',section:'小节',synopsis:'梗概',title:'标题',unknown:'原文',
};
export const warningMessages: Readonly<Record<string, string>> = {
  NO_EXPLICIT_HEADINGS:'没有识别到独立章节标题，已完整保留原文。',
  NO_SCENES:'尚未识别到明确场景，请核对原文结构。',
  UNTERMINATED_NOTE:'有一处注释未结束，原始内容已保留。',
  UNRECOGNIZED_COLUMNS:'部分表头尚未识别，内容仍保留在来源中。',
  UNKNOWN_ROW_TYPE:'部分行的类型需要人工核对。',
  DOCX_TEXT_EXTRACTION:'Word 正文已提取，原始排版不会带入。',
  DOCX_NON_BODY_CONTENT_NOT_IMPORTED:'页眉、页脚等正文以外的内容未导入。',
  EPUB_TEXT_EXTRACTION:'EPUB 电子书正文已提取，原始排版不会带入。',
  EPUB_NON_TEXT_CONTENT_NOT_IMPORTED:'插图、样式表与目录页等非正文内容未导入。',
  MOBI_TEXT_EXTRACTION:'MOBI 电子书正文已提取，原始排版不会带入。',
  MOBI_NON_TEXT_CONTENT_NOT_IMPORTED:'插图、样式表与元信息等非正文内容未导入。',
  PDF_TEXT_EXTRACTION:'PDF 文本层已提取，原始版式与分页不会带入。',
  PDF_NON_TEXT_CONTENT_NOT_IMPORTED:'图片、批注与扫描件图像未导入。',
};
export function sourcePreflightIssueMessage(code:string,messageKey:string):string{
  return messageKey==='source.unknown_unit'?'这个单元尚未识别为明确结构，原文完整保留。':warningMessages[code]??'请对照原文核对这个文档级提示。';
}
