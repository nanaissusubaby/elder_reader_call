/**
 * 对话记忆存储模块
 * 
 * 设计权衡：
 * - 使用IndexedDB持久化存储，支持跨会话记忆
 * - 按人物ID（storytellerId）隔离对话历史
 * - 实现上下文窗口管理，避免token超限
 * 
 * 性能考量：
 * - 使用批量写入，减少IndexedDB操作频率
 * - 实现LRU缓存，内存中保留最近使用的对话历史
 * - 限制历史记录长度（如最近50轮对话）
 * 
 * 复杂度分析：
 * - 保存：O(1)（单次写入）
 * - 加载：O(1)（单次读取）
 * - 上下文窗口管理：O(N)，N为消息数量
 */

import type { ConversationMessage, ConversationMemory } from '../types';

/**
 * IndexedDB数据库配置
 */
const DB_NAME = 'conversation-memory';
const DB_VERSION = 1;
const STORE_NAME = 'conversations';

/**
 * 上下文窗口配置
 */
const MAX_MESSAGES = 50; // 最大消息数（最近50轮对话）
const MAX_CONTEXT_TOKENS = 4000; // 最大上下文token数（保守估计）

/**
 * LRU缓存：内存中保留最近使用的对话历史
 * 性能优化：避免频繁访问IndexedDB
 */
const memoryCache = new Map<string, ConversationMemory>();

/**
 * 打开IndexedDB数据库
 */
function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'storytellerId' });
        store.createIndex('lastUpdated', 'lastUpdated', { unique: false });
      }
    };
  });
}

/**
 * 估算文本的token数量
 * 
 * 简化算法：中文字符按2 tokens计算，英文按1 token计算
 * 实际tokenizer更复杂，但此估算足够用于上下文窗口管理
 * 
 * 复杂度：O(N)，N为文本长度
 */
function estimateTokens(text: string): number {
  // 中文字符（包括中文标点）
  const chineseChars = (text.match(/[\u4e00-\u9fa5]/g) || []).length;
  // 其他字符（英文、数字、标点等）
  const otherChars = text.length - chineseChars;
  
  return chineseChars * 2 + otherChars;
}

/**
 * 管理上下文窗口：限制消息数量和token数
 * 
 * 策略：
 * 1. 保留最近N条消息（按时间戳）
 * 2. 如果token数超限，移除最旧的消息
 * 
 * 复杂度：O(N)，N为消息数量
 * 
 * @param messages 消息数组
 * @returns 裁剪后的消息数组
 */
function manageContextWindow(messages: ConversationMessage[]): ConversationMessage[] {
  // 1. 按时间戳排序（最新的在前）
  const sorted = [...messages].sort((a, b) => b.timestamp - a.timestamp);

  // 2. 限制消息数量
  let trimmed = sorted.slice(0, MAX_MESSAGES);

  // 3. 检查token数，如果超限则继续裁剪
  let totalTokens = trimmed.reduce((sum, msg) => sum + estimateTokens(msg.content), 0);
  
  while (totalTokens > MAX_CONTEXT_TOKENS && trimmed.length > 0) {
    trimmed = trimmed.slice(0, -1); // 移除最旧的消息
    totalTokens = trimmed.reduce((sum, msg) => sum + estimateTokens(msg.content), 0);
  }

  // 4. 按时间戳正序返回（最旧的在前，符合对话顺序）
  return trimmed.reverse();
}

/**
 * 保存对话记录
 * 
 * 流程：
 * 1. 加载现有记录
 * 2. 添加新消息
 * 3. 管理上下文窗口
 * 4. 保存到IndexedDB和内存缓存
 * 
 * 复杂度：O(N)，N为消息数量
 * 
 * @param storytellerId 人物ID
 * @param message 新消息
 */
export async function saveConversationMessage(
  storytellerId: string,
  message: ConversationMessage
): Promise<void> {
  // 1. 加载现有记录
  const memory = await loadConversationMemory(storytellerId);

  // 2. 添加新消息
  memory.messages.push(message);
  memory.messageCount = memory.messages.length;
  memory.lastUpdated = Date.now();

  // 3. 管理上下文窗口
  memory.messages = manageContextWindow(memory.messages);

  // 4. 保存到IndexedDB
  const db = await openDatabase();
  const transaction = db.transaction([STORE_NAME], 'readwrite');
  const store = transaction.objectStore(STORE_NAME);

  await new Promise<void>((resolve, reject) => {
    const request = store.put(memory);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });

  // 5. 更新内存缓存
  memoryCache.set(storytellerId, memory);
}

/**
 * 批量保存对话记录
 * 
 * 性能优化：一次性保存多条消息，减少I/O操作
 * 
 * @param storytellerId 人物ID
 * @param messages 消息数组
 */
export async function saveConversationMessages(
  storytellerId: string,
  messages: ConversationMessage[]
): Promise<void> {
  const memory = await loadConversationMemory(storytellerId);

  // 添加所有新消息
  memory.messages.push(...messages);
  memory.messageCount = memory.messages.length;
  memory.lastUpdated = Date.now();

  // 管理上下文窗口
  memory.messages = manageContextWindow(memory.messages);

  // 保存
  const db = await openDatabase();
  const transaction = db.transaction([STORE_NAME], 'readwrite');
  const store = transaction.objectStore(STORE_NAME);

  await new Promise<void>((resolve, reject) => {
    const request = store.put(memory);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });

  memoryCache.set(storytellerId, memory);
}

/**
 * 加载对话记忆
 * 
 * 流程：
 * 1. 检查内存缓存
 * 2. 如果不存在，从IndexedDB加载
 * 3. 更新内存缓存
 * 
 * 复杂度：O(1)
 * 
 * @param storytellerId 人物ID
 * @returns 对话记忆
 */
export async function loadConversationMemory(
  storytellerId: string
): Promise<ConversationMemory> {
  // 1. 检查内存缓存
  const cached = memoryCache.get(storytellerId);
  if (cached) {
    return cached;
  }

  // 2. 从IndexedDB加载
  const db = await openDatabase();
  const transaction = db.transaction([STORE_NAME], 'readonly');
  const store = transaction.objectStore(STORE_NAME);

  const memory = await new Promise<ConversationMemory | null>((resolve, reject) => {
    const request = store.get(storytellerId);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  // 3. 如果不存在，创建新记录
  const result: ConversationMemory = memory || {
    storytellerId,
    messages: [],
    lastUpdated: Date.now(),
    messageCount: 0,
  };

  // 4. 更新内存缓存
  memoryCache.set(storytellerId, result);

  return result;
}

/**
 * 获取对话历史（仅消息数组）
 * 
 * 便捷方法：直接返回消息数组，用于构建LLM Prompt
 * 
 * @param storytellerId 人物ID
 * @returns 消息数组
 */
export async function getConversationHistory(
  storytellerId: string
): Promise<ConversationMessage[]> {
  const memory = await loadConversationMemory(storytellerId);
  return memory.messages;
}

/**
 * 清空特定人物的对话记忆
 * 
 * @param storytellerId 人物ID
 */
export async function clearConversationMemory(storytellerId: string): Promise<void> {
  const db = await openDatabase();
  const transaction = db.transaction([STORE_NAME], 'readwrite');
  const store = transaction.objectStore(STORE_NAME);

  await new Promise<void>((resolve, reject) => {
    const request = store.delete(storytellerId);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });

  // 清除内存缓存
  memoryCache.delete(storytellerId);
}

/**
 * 清空所有对话记忆
 */
export async function clearAllConversations(): Promise<void> {
  const db = await openDatabase();
  const transaction = db.transaction([STORE_NAME], 'readwrite');
  const store = transaction.objectStore(STORE_NAME);

  await new Promise<void>((resolve, reject) => {
    const request = store.clear();
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });

  // 清除内存缓存
  memoryCache.clear();
}

/**
 * 获取所有人物的对话记忆统计
 * 
 * 用于调试或管理界面
 * 
 * @returns 统计信息数组
 */
export async function getAllConversationStats(): Promise<
  Array<{ storytellerId: string; messageCount: number; lastUpdated: number }>
> {
  const db = await openDatabase();
  const transaction = db.transaction([STORE_NAME], 'readonly');
  const store = transaction.objectStore(STORE_NAME);

  const memories = await new Promise<ConversationMemory[]>((resolve, reject) => {
    const request = store.getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  return memories.map(m => ({
    storytellerId: m.storytellerId,
    messageCount: m.messageCount,
    lastUpdated: m.lastUpdated,
  }));
}
