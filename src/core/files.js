/**
 * 文件类型判断：导入前先按扩展名拦一道，避免把 xlsx 这类二进制文件塞进文本工具，
 * 读出来是一堆乱码或者直接报编码错误。
 */

/** 取扩展名（小写、不含点）；没有扩展名返回空串 */
export function fileExtension(name) {
  const match = /\.([^.\\/]+)$/.exec(String(name || ''));
  return match ? match[1].toLowerCase() : '';
}

export function isAllowedFile(name, extensions) {
  return extensions.includes(fileExtension(name));
}

/** 提示文案用：['json','txt'] → ".json / .txt" */
export function extensionList(extensions) {
  return extensions.map((ext) => `.${ext}`).join(' / ');
}

/**
 * 通用「按列抽取」导入白名单：表格按单元格读，其余按分隔符分列。
 * 列比对和 SQL IN 的文件导入共用这一份，避免两处白名单漂移。
 */
export const COLUMN_IMPORT_EXTENSIONS = ['xlsx', 'xlsm', 'txt', 'csv', 'tsv', 'log', 'dat'];

/** 路径是否指向表格文件（表格按单元格读，忽略分隔符与编码） */
export function isSheetPath(name) {
  return /\.(xlsx|xlsm)$/i.test(String(name || ''));
}
