/**
 * 敏感词库加载配置
 * 
 * 设计权衡：
 * - 敏感词库来自：https://github.com/konsheng/Sensitive-lexicon
 * - 支持从CDN或本地文件加载
 * - 使用动态导入，避免阻塞主线程
 * 
 * 性能考量：
 * - 词库文件可能较大，使用异步加载
 * - 加载后缓存到内存，避免重复加载
 */

/**
 * 敏感词库文件路径配置
 * 
 * 优先级：
 * 1. 环境变量指定的路径
 * 2. 本地 public 目录下的文件
 * 3. GitHub CDN（备用）
 */
export const sensitiveWordsConfig = {
  // 本地文件路径（相对于 public 目录）
  localPath: '/sensitive-words/vocabulary.txt',
  // GitHub CDN备用路径
  cdnPath: 'https://raw.githubusercontent.com/konsheng/Sensitive-lexicon/main/Vocabulary/vocabulary.txt',
  // 环境变量覆盖路径
  customPath: import.meta.env.VITE_SENSITIVE_WORDS_PATH,
};

/**
 * 获取敏感词库文件路径
 * 
 * 复杂度：O(1)
 */
export function getSensitiveWordsPath(): string {
  return sensitiveWordsConfig.customPath || 
         sensitiveWordsConfig.localPath || 
         sensitiveWordsConfig.cdnPath;
}

/**
 * 敏感词过滤配置
 */
export const sensitiveFilterConfig = {
  // 是否启用敏感词过滤
  enabled: import.meta.env.VITE_ENABLE_SENSITIVE_FILTER !== 'false',
  // 替换字符（用于敏感词替换）
  replacementChar: '*',
  // 是否只检测，不替换（用于记录日志）
  detectOnly: false,
};
