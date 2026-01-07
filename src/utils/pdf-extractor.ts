/**
 * PDF文本提取模块
 * 
 * 设计权衡：
 * - 使用 pdfjs-dist 库提取PDF文本
 * - 支持逐页提取，避免内存溢出
 * - 实现文本清理和格式化
 * 
 * 性能考量：
 * - PDF处理是CPU密集型任务，考虑使用Web Worker
 * - 首次加载时处理，结果缓存到IndexedDB
 * - 大文件分页处理，避免阻塞主线程
 * 
 * 防御性编程：
 * - 处理PDF加载失败、页面提取失败等边界情况
 * - 处理中文字符编码问题
 */

import * as pdfjsLib from 'pdfjs-dist';
import { splitText, addPDFMetadata } from './text-splitter';
import type { PDFChunk } from '../types';

// 配置pdfjs-dist worker
// 性能优化：使用CDN worker，避免打包体积过大
if (typeof window !== 'undefined') {
  pdfjsLib.GlobalWorkerOptions.workerSrc = `//cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version}/pdf.worker.min.js`;
}

/**
 * PDF提取配置
 */
export interface PDFExtractorConfig {
  maxPages?: number; // 最大提取页数（用于测试或限制）
  enableTextCleaning?: boolean; // 是否启用文本清理
}

/**
 * PDF提取结果
 */
export interface PDFExtractionResult {
  chunks: PDFChunk[];
  totalPages: number;
  totalChars: number;
}

/**
 * 清理和格式化文本
 * 
 * 处理内容：
 * - 移除多余的空白字符
 * - 统一换行符
 * - 移除特殊控制字符
 * 
 * 复杂度：O(N)，N为文本长度
 * 
 * @param text 原始文本
 * @returns 清理后的文本
 */
function cleanText(text: string): string {
  return text
    .replace(/\r\n/g, '\n') // 统一换行符
    .replace(/\r/g, '\n')
    .replace(/\n{3,}/g, '\n\n') // 多个连续换行合并为两个
    .replace(/[ \t]+/g, ' ') // 多个空格合并为一个
    .replace(/[\x00-\x08\x0B-\x0C\x0E-\x1F\x7F]/g, '') // 移除控制字符
    .trim();
}

/**
 * 提取单页文本
 * 
 * 复杂度：O(1)（单页处理）
 * 
 * @param page PDF页面对象
 * @param pageNumber 页码（从1开始）
 * @param config 提取配置
 * @returns 该页的PDF块数组
 */
async function extractPageText(
  page: pdfjsLib.PDFPageProxy,
  pageNumber: number,
  config: PDFExtractorConfig
): Promise<PDFChunk[]> {
  try {
    // 提取文本内容
    const textContent = await page.getTextContent();
    
    // 合并所有文本项
    const pageText = textContent.items
      .map((item: { str: string }) => item.str)
      .join(' ');

    if (!pageText || pageText.trim().length === 0) {
      return [];
    }

    // 清理文本
    const cleanedText = config.enableTextCleaning !== false 
      ? cleanText(pageText)
      : pageText;

    // 分块处理
    const { chunks } = splitText(cleanedText);

    // 添加元数据
    return addPDFMetadata(chunks, pageNumber);
  } catch (error) {
    console.error(`提取第${pageNumber}页文本失败:`, error);
    return [];
  }
}

/**
 * 从PDF文件提取所有文本
 * 
 * 算法流程：
 * 1. 加载PDF文档
 * 2. 逐页提取文本
 * 3. 文本清理和分块
 * 4. 返回所有块
 * 
 * 复杂度：O(N * M)，N为页数，M为每页平均字符数
 * 
 * 性能瓶颈：
 * - PDF解析是同步操作，可能阻塞主线程
 * - 建议使用Web Worker或分页异步处理
 * 
 * @param file PDF文件（File对象或URL）
 * @param config 提取配置
 * @returns 提取结果
 */
export async function extractPDFText(
  file: File | string,
  config: PDFExtractorConfig = {}
): Promise<PDFExtractionResult> {
  try {
    // 加载PDF文档
    let loadingTask: pdfjsLib.PDFDocumentLoadingTask;

    if (file instanceof File) {
      // 从File对象加载
      const arrayBuffer = await file.arrayBuffer();
      loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
    } else {
      // 从URL加载
      loadingTask = pdfjsLib.getDocument(file);
    }

    const pdf = await loadingTask.promise;
    const totalPages = pdf.numPages;
    const maxPages = config.maxPages || totalPages;

    // 逐页提取文本
    const allChunks: PDFChunk[] = [];

    for (let pageNum = 1; pageNum <= Math.min(totalPages, maxPages); pageNum++) {
      const page = await pdf.getPage(pageNum);
      const pageChunks = await extractPageText(page, pageNum, config);
      allChunks.push(...pageChunks);
    }

    // 计算总字符数
    const totalChars = allChunks.reduce((sum, chunk) => sum + chunk.text.length, 0);

    return {
      chunks: allChunks,
      totalPages: Math.min(totalPages, maxPages),
      totalChars,
    };
  } catch (error) {
    console.error('PDF提取失败:', error);
    throw new Error(`PDF提取失败: ${error instanceof Error ? error.message : '未知错误'}`);
  }
}

/**
 * 从本地PDF文件路径提取文本
 * 
 * 便捷方法：直接使用文件路径
 * 
 * @param filePath PDF文件路径（相对于public目录或绝对路径）
 * @param config 提取配置
 * @returns 提取结果
 */
export async function extractPDFFromPath(
  filePath: string,
  config: PDFExtractorConfig = {}
): Promise<PDFExtractionResult> {
  return extractPDFText(filePath, config);
}
