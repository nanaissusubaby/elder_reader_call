/**
 * 敏感词过滤模块
 * 
 * 设计权衡：
 * - 使用DFA（确定有限状态自动机）算法，实现高效匹配
 * - 时间复杂度：O(N)，N为文本长度
 * - 空间复杂度：O(M)，M为敏感词总字符数
 * 
 * 性能考量：
 * - DFA算法预处理敏感词库，构建状态机
 * - 单次扫描即可检测所有敏感词
 * - 支持模糊匹配（可选）
 * 
 * 数据来源：
 * - https://github.com/konsheng/Sensitive-lexicon
 */

import type { SensitiveWordResult } from '../types';
import { getSensitiveWordsPath, sensitiveFilterConfig } from '../config/sensitive-words';

/**
 * DFA节点
 */
interface DFANode {
  isEnd: boolean; // 是否为敏感词结尾
  children: Map<string, DFANode>; // 子节点
}

/**
 * DFA敏感词树
 */
class SensitiveWordDFA {
  private root: DFANode;
  private loaded: boolean = false;

  constructor() {
    this.root = { isEnd: false, children: new Map() };
  }

  /**
   * 添加敏感词到DFA树
   * 
   * 算法：逐字符构建状态机
   * 
   * 复杂度：O(M)，M为敏感词长度
   * 
   * @param word 敏感词
   */
  addWord(word: string): void {
    if (!word || word.length === 0) {
      return;
    }

    let node = this.root;

    for (let i = 0; i < word.length; i++) {
      const char = word[i];
      if (!node.children.has(char)) {
        node.children.set(char, { isEnd: false, children: new Map() });
      }
      node = node.children.get(char)!;
    }

    node.isEnd = true;
  }

  /**
   * 批量添加敏感词
   * 
   * @param words 敏感词数组
   */
  addWords(words: string[]): void {
    words.forEach(word => this.addWord(word.trim()));
  }

  /**
   * 检测文本中的敏感词
   * 
   * 算法：DFA状态机匹配
   * 
   * 复杂度：O(N)，N为文本长度
   * 
   * @param text 待检测文本
   * @returns 检测到的敏感词数组
   */
  detect(text: string): string[] {
    if (!text || text.length === 0) {
      return [];
    }

    const sensitiveWords: string[] = [];
    const textLength = text.length;

    for (let i = 0; i < textLength; i++) {
      let node = this.root;
      let j = i;
      let matchedWord = '';

      while (j < textLength && node.children.has(text[j])) {
        matchedWord += text[j];
        node = node.children.get(text[j])!;

        if (node.isEnd) {
          sensitiveWords.push(matchedWord);
          // 继续检测，可能有更长的敏感词
        }

        j++;
      }
    }

    // 去重
    return Array.from(new Set(sensitiveWords));
  }

  /**
   * 替换敏感词
   * 
   * @param text 待处理文本
   * @param replacement 替换字符
   * @returns 替换后的文本
   */
  replace(text: string, replacement: string = '*'): string {
    const sensitiveWords = this.detect(text);
    let result = text;

    sensitiveWords.forEach(word => {
      const regex = new RegExp(word, 'g');
      result = result.replace(regex, replacement.repeat(word.length));
    });

    return result;
  }

  /**
   * 检查是否包含敏感词
   * 
   * @param text 待检测文本
   * @returns 是否包含敏感词
   */
  hasSensitive(text: string): boolean {
    return this.detect(text).length > 0;
  }

  /**
   * 标记为已加载
   */
  markLoaded(): void {
    this.loaded = true;
  }

  /**
   * 检查是否已加载
   */
  isLoaded(): boolean {
    return this.loaded;
  }

  /**
   * 清空敏感词库
   */
  clear(): void {
    this.root = { isEnd: false, children: new Map() };
    this.loaded = false;
  }
}

/**
 * 全局DFA实例
 */
const dfaInstance = new SensitiveWordDFA();

/**
 * 加载敏感词库
 * 
 * 流程：
 * 1. 从配置的路径加载敏感词文件
 * 2. 解析文本（每行一个敏感词）
 * 3. 构建DFA树
 * 
 * 性能瓶颈：
 * - 文件下载和解析可能较慢
 * - 建议在应用启动时预加载
 * 
 * @returns Promise<void>
 */
export async function loadSensitiveWords(): Promise<void> {
  if (dfaInstance.isLoaded()) {
    return; // 已加载，直接返回
  }

  try {
    const path = getSensitiveWordsPath();
    
    // 加载敏感词文件
    const response = await fetch(path);
    if (!response.ok) {
      throw new Error(`加载敏感词库失败: ${response.statusText}`);
    }

    const text = await response.text();
    
    // 解析文本（每行一个敏感词）
    const words = text
      .split('\n')
      .map(line => line.trim())
      .filter(line => line.length > 0 && !line.startsWith('#')); // 过滤空行和注释

    // 构建DFA树
    dfaInstance.addWords(words);
    dfaInstance.markLoaded();

    console.log(`敏感词库加载完成，共 ${words.length} 个敏感词`);
  } catch (error) {
    console.error('加载敏感词库失败:', error);
    // 不抛出错误，允许应用继续运行（但敏感词过滤将失效）
    throw new Error('敏感词库加载失败，请检查网络连接或文件路径');
  }
}

/**
 * 检测敏感词
 * 
 * @param text 待检测文本
 * @returns 检测结果
 */
export function detectSensitiveWords(text: string): SensitiveWordResult {
  if (!sensitiveFilterConfig.enabled || !dfaInstance.isLoaded()) {
    return { hasSensitive: false, words: [] };
  }

  const words = dfaInstance.detect(text);

  return {
    hasSensitive: words.length > 0,
    words,
  };
}

/**
 * 替换敏感词
 * 
 * @param text 待处理文本
 * @returns 处理后的文本
 */
export function replaceSensitiveWords(text: string): string {
  if (!sensitiveFilterConfig.enabled || !dfaInstance.isLoaded()) {
    return text;
  }

  return dfaInstance.replace(text, sensitiveFilterConfig.replacementChar);
}

/**
 * 检查是否包含敏感词
 * 
 * @param text 待检测文本
 * @returns 是否包含敏感词
 */
export function hasSensitiveWords(text: string): boolean {
  if (!sensitiveFilterConfig.enabled || !dfaInstance.isLoaded()) {
    return false;
  }

  return dfaInstance.hasSensitive(text);
}

/**
 * 生成委婉拒绝话术
 * 
 * 当检测到敏感内容时，返回委婉的拒绝或话题转换话术
 * 
 * @param context 上下文（可选，用于生成更合适的回复）
 * @returns 委婉拒绝话术
 */
export function generatePoliteRejection(context?: string): string {
  const rejections = [
    '抱歉，我不太适合讨论这个话题。让我们聊聊其他内容吧。',
    '这个话题可能不太合适，不如我们换个话题？',
    '我理解您的问题，但这个问题超出了我的能力范围。我们可以聊聊其他内容吗？',
    '让我们把注意力放在更有意义的话题上吧。',
  ];

  // 根据上下文选择合适的话术（简单实现）
  const index = context ? context.length % rejections.length : 0;
  return rejections[index];
}

/**
 * 处理敏感内容：检测并返回处理结果
 * 
 * 完整流程：
 * 1. 检测敏感词
 * 2. 如果包含敏感词，生成委婉拒绝话术
 * 3. 返回处理结果
 * 
 * @param text 待处理文本
 * @param shouldReplace 是否替换敏感词（false则返回拒绝话术）
 * @returns 处理结果
 */
export function processSensitiveContent(
  text: string,
  shouldReplace: boolean = false
): { isSensitive: boolean; processedText: string } {
  const result = detectSensitiveWords(text);

  if (!result.hasSensitive) {
    return { isSensitive: false, processedText: text };
  }

  if (shouldReplace) {
    return {
      isSensitive: true,
      processedText: replaceSensitiveWords(text),
    };
  }

  return {
    isSensitive: true,
    processedText: generatePoliteRejection(text),
  };
}
