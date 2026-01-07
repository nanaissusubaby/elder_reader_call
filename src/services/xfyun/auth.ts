/**
 * 讯飞API鉴权服务
 * 
 * 设计权衡：
 * - 讯飞使用WebSocket和HTTP两种协议，需要不同的鉴权方式
 * - WebSocket：URL参数鉴权（HMAC-SHA256签名）
 * - HTTP：Header鉴权（MD5校验和）
 * 
 * 性能考量：
 * - 鉴权URL有时效性（通常24小时），需要缓存和刷新机制
 * - 使用内存缓存，避免重复计算
 * 
 * 安全考虑：
 * - API密钥不暴露在前端代码中（通过环境变量）
 * - 签名算法确保请求的完整性和真实性
 */

import CryptoJS from 'crypto-js';
import type { XfyunAuthParams, AuthUrlResult, XfyunHttpAuthHeaders } from './types';

/**
 * 生成讯飞WebSocket鉴权URL
 * 
 * 算法流程（讯飞标准）：
 * 1. 构建签名字符串：host + date + request-line + digest
 * 2. 使用HMAC-SHA256对签名字符串进行加密
 * 3. 将签名Base64编码
 * 4. 构建完整URL：wss://host/path?authorization=xxx&date=xxx&host=xxx
 * 
 * 复杂度：O(1)
 * 
 * @param params 鉴权参数
 * @returns 包含鉴权信息的完整WebSocket URL
 */
export function generateWebSocketAuthUrl(params: XfyunAuthParams): AuthUrlResult {
  const { host, path, method, appId, apiKey, apiSecret } = params;

  // 1. 生成当前时间（RFC1123格式，UTC时区）
  const date = new Date().toUTCString();

  // 2. 构建请求行（request-line）
  const requestLine = `${method} ${path} HTTP/1.1`;

  // 3. 构建签名字符串
  // 格式：host + "\n" + date + "\n" + request-line + "\n" + digest
  // 对于WebSocket，digest为空字符串
  const signatureString = `${host}\n${date}\n${requestLine}\n`;

  // 4. 使用HMAC-SHA256加密
  const signature = CryptoJS.HmacSHA256(signatureString, apiSecret);
  const signatureBase64 = CryptoJS.enc.Base64.stringify(signature);

  // 5. 构建authorization参数
  // 格式：api_key="xxx", algorithm="hmac-sha256", headers="host date request-line", signature="xxx"
  const authorization = `api_key="${apiKey}", algorithm="hmac-sha256", headers="host date request-line", signature="${signatureBase64}"`;

  // 6. 构建完整URL
  // 注意：讯飞要求authorization参数必须正确编码，且date和host也需要编码
  const url = `wss://${host}${path}?authorization=${encodeURIComponent(authorization)}&date=${encodeURIComponent(date)}&host=${encodeURIComponent(host)}`;

  // 7. 计算过期时间（24小时后）
  const expiresAt = Date.now() + 24 * 60 * 60 * 1000;

  // 调试：输出鉴权信息（不输出完整URL，避免泄露密钥）
  console.log('生成鉴权URL:', {
    host,
    path,
    method,
    hasAppId: !!appId,
    hasApiKey: !!apiKey,
    hasApiSecret: !!apiSecret,
    appIdLength: appId?.length || 0,
    apiKeyLength: apiKey?.length || 0,
    apiSecretLength: apiSecret?.length || 0,
    date: date,
    signatureLength: signatureBase64?.length || 0,
  });
  
  // 验证生成的URL格式
  if (!url.includes('authorization=') || !url.includes('date=') || !url.includes('host=')) {
    console.error('警告：生成的鉴权URL格式可能不正确');
  }

  return { url, expiresAt };
}

/**
 * 生成讯飞HTTP API鉴权Headers
 * 
 * 算法流程（讯飞标准）：
 * 1. 构建X-Param（Base64编码的JSON参数）
 * 2. 构建X-CurTime（当前时间戳，秒）
 * 3. 构建X-CheckSum（MD5(apiKey + curTime + param)）
 * 
 * 复杂度：O(1)
 * 
 * @param appId 应用ID
 * @param apiKey API密钥
 * @param apiSecret API密钥（用于某些场景）
 * @param param 参数对象（将被Base64编码）
 * @returns HTTP请求头
 */
export function generateHttpAuthHeaders(
  appId: string,
  apiKey: string,
  param: Record<string, unknown>
): XfyunHttpAuthHeaders {
  // 1. 构建X-Param（Base64编码的JSON）
  const paramJson = JSON.stringify(param);
  const xParam = CryptoJS.enc.Base64.stringify(CryptoJS.enc.Utf8.parse(paramJson));

  // 2. 构建X-CurTime（当前时间戳，秒）
  const xCurTime = Math.floor(Date.now() / 1000).toString();

  // 3. 构建X-CheckSum（MD5）
  // 格式：MD5(apiKey + curTime + param)
  const checkSumString = apiKey + xCurTime + xParam;
  const xCheckSum = CryptoJS.MD5(checkSumString).toString();

  return {
    'X-Appid': appId,
    'X-CurTime': xCurTime,
    'X-Param': xParam,
    'X-CheckSum': xCheckSum,
  };
}

/**
 * 鉴权URL缓存
 * 性能优化：避免重复计算相同的鉴权URL
 */
const authUrlCache = new Map<string, { result: AuthUrlResult; expiresAt: number }>();

/**
 * 获取缓存的鉴权URL，如果过期则重新生成
 * 
 * 复杂度：O(1)
 * 
 * @param cacheKey 缓存键（通常由host+path组成）
 * @param generator 生成函数
 * @returns 鉴权URL结果
 */
export function getCachedAuthUrl(
  cacheKey: string,
  generator: () => AuthUrlResult
): AuthUrlResult {
  const cached = authUrlCache.get(cacheKey);

  // 检查缓存是否有效（提前5分钟刷新，避免过期）
  if (cached && cached.expiresAt > Date.now() + 5 * 60 * 1000) {
    return cached.result;
  }

  // 生成新的鉴权URL
  const result = generator();
  authUrlCache.set(cacheKey, {
    result,
    expiresAt: result.expiresAt,
  });

  return result;
}

/**
 * 清除所有缓存的鉴权URL
 * 用于登出或切换账号场景
 */
export function clearAuthCache(): void {
  authUrlCache.clear();
}
