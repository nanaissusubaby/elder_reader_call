/**
 * 讯飞API配置
 * 
 * 设计权衡：
 * - 使用环境变量存储敏感信息（API密钥），避免硬编码
 * - 提供默认配置和类型安全的配置接口
 * - 支持开发/生产环境的不同配置
 * 
 * 安全考虑：
 * - API密钥不应提交到代码仓库
 * - 使用 .env 文件存储，并在 .gitignore 中排除
 */

import type { XfyunConfig, TTSConfig, LLMConfig } from '../types';

/**
 * 讯飞API默认配置
 * 从环境变量读取，如果未设置则使用空字符串（运行时需要用户配置）
 * 
 * 性能考量：
 * - 环境变量在构建时注入，避免运行时查找
 * - 使用 import.meta.env（Vite环境变量）而非 process.env
 */
export const xfyunConfig: XfyunConfig = {
  appId: import.meta.env.VITE_XFYUN_APP_ID || '',
  apiKey: import.meta.env.VITE_XFYUN_API_KEY || '',
  apiSecret: import.meta.env.VITE_XFYUN_API_SECRET || '',
  // 讯飞实时语音识别WebSocket地址（多方言版本）
  asrUrl: import.meta.env.VITE_XFYUN_ASR_URL || 'wss://iat-api.xfyun.cn/v2/iat',
  // 讯飞语音合成HTTP地址
  ttsUrl: import.meta.env.VITE_XFYUN_TTS_URL || 'https://tts-api.xfyun.cn/v2/tts',
  // 讯飞星火大模型API地址（WebSocket版本）
  llmUrl: import.meta.env.VITE_XFYUN_LLM_URL || 'wss://spark-api.xf-yun.com/v1.1/chat',
  // 是否使用WebSocket LLM（默认true，使用WebSocket版本）
  useWebSocketLLM: import.meta.env.VITE_USE_WEBSOCKET_LLM !== 'false', // 默认true
};

/**
 * 验证配置是否完整
 * 防御性编程：在运行时检查必要的配置项
 * 
 * 复杂度：O(1)
 */
export function validateXfyunConfig(): boolean {
  return !!(
    xfyunConfig.appId &&
    xfyunConfig.apiKey &&
    xfyunConfig.apiSecret
  );
}

/**
 * 详细验证配置并返回诊断信息
 * 
 * 用于排查连接问题，提供详细的配置检查结果
 * 
 * @returns 配置诊断结果
 */
export function diagnoseXfyunConfig(): {
  isValid: boolean;
  issues: string[];
  suggestions: string[];
} {
  const issues: string[] = [];
  const suggestions: string[] = [];

  // 检查必需配置
  if (!xfyunConfig.appId) {
    issues.push('VITE_XFYUN_APP_ID 未设置');
    suggestions.push('请在 .env 文件中设置 VITE_XFYUN_APP_ID');
  } else if (xfyunConfig.appId.length < 10) {
    issues.push('VITE_XFYUN_APP_ID 长度异常（通常应该 >= 10 个字符）');
    suggestions.push('请检查 VITE_XFYUN_APP_ID 是否正确');
  }

  if (!xfyunConfig.apiKey) {
    issues.push('VITE_XFYUN_API_KEY 未设置');
    suggestions.push('请在 .env 文件中设置 VITE_XFYUN_API_KEY');
  } else if (xfyunConfig.apiKey.length < 20) {
    issues.push('VITE_XFYUN_API_KEY 长度异常（通常应该 >= 20 个字符）');
    suggestions.push('请检查 VITE_XFYUN_API_KEY 是否正确');
  }

  if (!xfyunConfig.apiSecret) {
    issues.push('VITE_XFYUN_API_SECRET 未设置');
    suggestions.push('请在 .env 文件中设置 VITE_XFYUN_API_SECRET');
  } else if (xfyunConfig.apiSecret.length < 20) {
    issues.push('VITE_XFYUN_API_SECRET 长度异常（通常应该 >= 20 个字符）');
    suggestions.push('请检查 VITE_XFYUN_API_SECRET 是否正确');
  }

  // 检查配置是否包含占位符
  if (xfyunConfig.appId.includes('your_') || xfyunConfig.appId.includes('here')) {
    issues.push('VITE_XFYUN_APP_ID 似乎还是占位符，请填写真实的 API 密钥');
    suggestions.push('请从讯飞开放平台获取真实的 APPID');
  }

  if (xfyunConfig.apiKey.includes('your_') || xfyunConfig.apiKey.includes('here')) {
    issues.push('VITE_XFYUN_API_KEY 似乎还是占位符，请填写真实的 API 密钥');
    suggestions.push('请从讯飞开放平台获取真实的 API Key');
  }

  if (xfyunConfig.apiSecret.includes('your_') || xfyunConfig.apiSecret.includes('here')) {
    issues.push('VITE_XFYUN_API_SECRET 似乎还是占位符，请填写真实的 API 密钥');
    suggestions.push('请从讯飞开放平台获取真实的 API Secret');
  }

  // 检查 URL 配置
  if (xfyunConfig.llmUrl && !xfyunConfig.llmUrl.startsWith('wss://')) {
    issues.push('VITE_XFYUN_LLM_URL 应该以 wss:// 开头（WebSocket 安全连接）');
    suggestions.push('请检查 VITE_XFYUN_LLM_URL 配置，应该是 wss://spark-api.xf-yun.com/v1.1/chat');
  }

  return {
    isValid: issues.length === 0,
    issues,
    suggestions,
  };
}

/**
 * 不同讲书人的TTS音色配置
 * 
 * 设计权衡：
 * - 为每个人物配置不同的音色，符合人设
 * - 语速设置为0.6-0.7，照顾老年人反应速度
 * - 音量和音调适中，确保清晰度
 * 
 * 性能考量：
 * - 使用对象字面量，O(1)查找性能
 */
/**
 * 不同讲书人的TTS音色配置
 * 
 * 设计权衡：
 * - 为每个人物配置不同的音色，符合人设
 * - 语速设置为0.6-0.7，照顾老年人反应速度
 * - 音量和音调适中，确保清晰度
 * 
 * 讯飞音色参考：
 * - aisxping: 讯飞小萍（温和女声）
 * - aisxjiujiu: 讯飞小久（年轻男声）
 * - aisxqianqian: 讯飞小千（成熟女声）
 * - aisxqianqian: 讯飞小千（成熟女声）
 * - aisxqianqian: 讯飞小千（成熟女声）
 * 
 * 注意：实际可用的音色需要根据讯飞开放平台的音色库调整
 * 如果某些音色不可用，可以统一使用 aisxping 并通过 pitch 和 speed 调整
 * 
 * 性能考量：
 * - 使用对象字面量，O(1)查找性能
 */
export const storytellerTTSConfig: Record<string, TTSConfig> = {
  doctor: {
    voice: 'aisxping', // 温和沉稳的老年男性声音（可通过pitch降低音调模拟）
    speed: 0.65, // 慢语速，照顾老年人
    volume: 80,
    pitch: 45, // 降低音调，更沉稳
  },
  'plain-talker': {
    voice: 'aisxping', // 年轻活泼的男性声音（可通过pitch和speed调整）
    speed: 0.7, // 稍快，更活泼
    volume: 85,
    pitch: 55, // 稍高音调，更年轻
  },
  'book-friend': {
    voice: 'aisxping', // 亲切友好的中年男性声音
    speed: 0.65, // 适中语速
    volume: 80,
    pitch: 50, // 正常音调
  },
};

/**
 * LLM默认配置
 * 
 * 设计权衡：
 * - temperature: 0.7 平衡创造性和准确性
 * - maxTokens: 2000 确保回复不会过长
 * - topP: 0.9 保证回复质量
 */
export const defaultLLMConfig: LLMConfig = {
  model: 'spark-v3.5',
  temperature: 0.7,
  maxTokens: 2000,
  topP: 0.9,
};

/**
 * ASR多方言配置
 * 
 * 基于讯飞多方言识别能力：https://console.xfyun.cn/services/iat_zh_cn_mulacc_slm
 * 支持自动识别多种方言，无需手动切换
 */
export const asrConfig = {
  language: 'zh_cn', // 中文
  accent: 'mandarin', // 普通话（但支持自动识别方言）
  domain: 'iat', // 通用识别
  // 多方言自动识别参数
  enableMultiAccent: true, // 启用多方言识别
};
