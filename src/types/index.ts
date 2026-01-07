/**
 * 类型定义 - 确保类型安全，避免 any
 */

/**
 * AI讲书人信息
 */
export interface Storyteller {
  id: string;
  name: string;
  description: string;
  avatar: string; // 头像URL或emoji
  voiceProfile?: string; // 语音特征描述（用于后续语音合成）
}

/**
 * 通话状态
 */
export type CallStatus = 'idle' | 'connecting' | 'connected' | 'speaking' | 'listening' | 'ended';

/**
 * 对话消息
 */
export interface ConversationMessage {
  id: string;
  type: 'user' | 'ai';
  content: string;
  timestamp: number;
}

/**
 * 语音识别状态
 */
export type RecognitionStatus = 'idle' | 'listening' | 'processing' | 'error';

/**
 * 通话配置
 */
export interface CallConfig {
  storytellerId: string;
  status: CallStatus;
  startTime?: number;
  endTime?: number;
}

/**
 * 讯飞API配置
 */
export interface XfyunConfig {
  appId: string;
  apiKey: string;
  apiSecret: string;
  asrUrl?: string; // 语音识别WebSocket地址
  ttsUrl?: string; // 语音合成HTTP地址
  llmUrl?: string; // 对话生成API地址（WebSocket或HTTP）
  useWebSocketLLM?: boolean; // 是否使用WebSocket LLM（默认true）
}

/**
 * 讯飞语音识别结果
 */
export interface ASRResult {
  text: string;
  isFinal: boolean; // 是否为最终结果
  confidence?: number; // 置信度
}

/**
 * 讯飞语音识别事件
 */
export type ASREvent = 'start' | 'result' | 'end' | 'error';

/**
 * 讯飞TTS配置
 */
export interface TTSConfig {
  voice?: string; // 音色名称
  speed?: number; // 语速 0.1-2.0，默认1.0
  volume?: number; // 音量 0-100，默认50
  pitch?: number; // 音调 0-100，默认50
}

/**
 * PDF知识库块
 */
export interface PDFChunk {
  id: string;
  text: string;
  pageNumber: number;
  chunkIndex: number;
  metadata?: {
    chapter?: string;
    section?: string;
  };
}

/**
 * 向量化后的PDF块
 */
export interface VectorizedChunk extends PDFChunk {
  embedding: number[]; // 向量表示
}

/**
 * 向量检索结果
 */
export interface VectorSearchResult {
  chunk: PDFChunk;
  similarity: number; // 相似度分数 0-1
}

/**
 * 对话上下文
 */
export interface ConversationContext {
  storytellerId: string;
  messages: ConversationMessage[];
  pdfContext?: VectorSearchResult[]; // 当前对话相关的PDF片段
}

/**
 * 对话记忆存储结构（IndexedDB）
 */
export interface ConversationMemory {
  storytellerId: string;
  messages: ConversationMessage[];
  lastUpdated: number;
  messageCount: number; // 消息总数，用于上下文窗口管理
}

/**
 * 敏感词检测结果
 */
export interface SensitiveWordResult {
  hasSensitive: boolean;
  words: string[]; // 检测到的敏感词列表
  replacement?: string; // 替换后的文本（如果提供）
}

/**
 * LLM生成配置
 */
export interface LLMConfig {
  model?: string; // 模型版本
  temperature?: number; // 温度参数 0-1
  maxTokens?: number; // 最大token数
  topP?: number; // Top-p采样
}

/**
 * RAG检索配置
 */
export interface RAGConfig {
  topK: number; // 检索Top-K个相关片段
  similarityThreshold: number; // 相似度阈值，低于此值的结果将被过滤
}

/**
 * LLM流式配置
 */
export interface LLMStreamingConfig extends LLMConfig {
  enableStreaming?: boolean; // 是否启用流式返回
}

/**
 * LLM流式数据回调函数类型
 * 
 * @param chunk 文本片段
 */
export type LLMChunkCallback = (chunk: string) => void;
