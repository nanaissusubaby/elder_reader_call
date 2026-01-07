/**
 * 文本分块工具
 * 
 * 设计权衡：
 * - 将长文本分割成固定大小的块，用于向量化
 * - 保留上下文信息（章节、页码等元数据）
 * - 使用重叠窗口（overlap）避免语义断裂
 * 
 * 性能考量：
 * - 分块大小：500-1000字符，平衡检索精度和token消耗
 * - 重叠窗口：100-200字符，确保上下文连贯
 * 
 * 复杂度：O(N)，N为文本长度
 */

import type { PDFChunk } from '../types';

/**
 * 文本分块配置
 */
export interface TextSplitterConfig {
  chunkSize: number; // 块大小（字符数）
  chunkOverlap: number; // 重叠窗口大小（字符数）
  separators?: string[]; // 分隔符优先级（按段落、句子等）
}

/**
 * 默认配置
 */
const DEFAULT_CONFIG: TextSplitterConfig = {
  chunkSize: 800, // 800字符，适合大多数场景
  chunkOverlap: 150, // 150字符重叠，保证上下文连贯
  separators: ['\n\n', '\n', '。', '！', '？', '；', '，', ' '], // 中文优先分隔符
};

/**
 * 文本分块结果
 */
export interface SplitResult {
  chunks: string[];
  metadata: Array<{
    startIndex: number;
    endIndex: number;
    charCount: number;
  }>;
}

/**
 * 按分隔符分割文本
 * 
 * 算法：递归分割，优先使用高级分隔符（段落 > 句子 > 词语）
 * 
 * 复杂度：O(N * M)，N为文本长度，M为分隔符数量
 * 
 * @param text 待分割文本
 * @param config 分割配置
 * @returns 分割结果
 */
export function splitText(text: string, config: TextSplitterConfig = DEFAULT_CONFIG): SplitResult {
  const { chunkSize, chunkOverlap, separators = DEFAULT_CONFIG.separators! } = config;
  const chunks: string[] = [];
  const metadata: Array<{ startIndex: number; endIndex: number; charCount: number }> = [];

  let currentIndex = 0;

  while (currentIndex < text.length) {
    // 计算当前块的结束位置
    const endIndex = Math.min(currentIndex + chunkSize, text.length);
    let chunk = text.slice(currentIndex, endIndex);

    // 如果块未到文本末尾，尝试在分隔符处截断
    if (endIndex < text.length) {
      let bestSplitIndex = -1;
      let bestSeparator = '';

      // 查找最佳分隔符位置（优先使用高级分隔符）
      for (const separator of separators) {
        const lastIndex = chunk.lastIndexOf(separator);
        if (lastIndex > chunkSize * 0.5) {
          // 分隔符位置不能太靠前（至少要在块的后半部分）
          bestSplitIndex = lastIndex;
          bestSeparator = separator;
          break; // 找到第一个合适的分隔符就停止
        }
      }

      if (bestSplitIndex > 0) {
        chunk = chunk.slice(0, bestSplitIndex + bestSeparator.length);
      }
    }

    // 清理块首尾空白
    chunk = chunk.trim();

    if (chunk.length > 0) {
      chunks.push(chunk);
      metadata.push({
        startIndex: currentIndex,
        endIndex: currentIndex + chunk.length,
        charCount: chunk.length,
      });
    }

    // 移动到下一个块的起始位置（考虑重叠）
    currentIndex += chunk.length - chunkOverlap;
    if (currentIndex <= 0) {
      // 防止无限循环
      currentIndex = endIndex;
    }
  }

  return { chunks, metadata };
}

/**
 * 为PDF块添加元数据
 * 
 * @param chunks 文本块数组
 * @param pageNumber 页码
 * @param baseMetadata 基础元数据（章节、标题等）
 * @returns 带元数据的PDF块数组
 */
export function addPDFMetadata(
  chunks: string[],
  pageNumber: number,
  baseMetadata?: { chapter?: string; section?: string }
): PDFChunk[] {
  return chunks.map((text, index) => ({
    id: `page-${pageNumber}-chunk-${index}`,
    text,
    pageNumber,
    chunkIndex: index,
    metadata: baseMetadata,
  }));
}
