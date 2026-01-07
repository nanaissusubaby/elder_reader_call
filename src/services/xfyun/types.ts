/**
 * 讯飞API类型定义
 * 
 * 设计原则：类型安全，避免 any
 * 涵盖所有讯飞API相关的类型定义
 */

/**
 * 讯飞WebSocket鉴权参数
 */
export interface XfyunAuthParams {
  host: string; // WebSocket主机地址
  path: string; // 路径
  method: 'GET' | 'POST';
  appId: string;
  apiKey: string;
  apiSecret: string;
}

/**
 * 讯飞鉴权URL生成结果
 */
export interface AuthUrlResult {
  url: string; // 完整的WebSocket URL（包含鉴权参数）
  expiresAt: number; // 过期时间戳（毫秒）
}

/**
 * 讯飞HTTP API鉴权Header
 */
export interface XfyunHttpAuthHeaders {
  'X-Appid': string;
  'X-CurTime': string; // 当前时间戳（秒）
  'X-Param': string; // Base64编码的参数
  'X-CheckSum': string; // MD5校验和
}
