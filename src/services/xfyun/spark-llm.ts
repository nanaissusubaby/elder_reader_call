/**
 * Spark LLM WebSocket 服务
 * 
 * 设计权衡：
 * - 使用 WebSocket 实现流式对话生成，降低延迟
 * - 边生成边返回文本片段，提升用户体验
 * - 支持连接复用，避免频繁建立连接
 * 
 * 性能考量：
 * - WebSocket 连接复用，减少连接开销
 * - 流式返回文本，实时更新 UI
 * - 自动重连机制，提升稳定性
 * 
 * 复杂度分析：
 * - 连接建立：O(1)
 * - 消息发送：O(1)
 * - 流式响应处理：O(N)，N为响应文本长度
 */

import { generateWebSocketAuthUrl, getCachedAuthUrl } from './auth';
import { xfyunConfig, defaultLLMConfig, diagnoseXfyunConfig } from '../../config/xfyun.config';
import type { LLMConfig } from '../../types';

/**
 * Spark LLM WebSocket 消息格式
 */
interface SparkLLMMessage {
  header: {
    app_id: string;
    uid?: string;
  };
  parameter: {
    chat: {
      domain: string;
      temperature?: number;
      max_tokens?: number;
      top_k?: number;
      top_p?: number;
    };
  };
  payload: {
    message: {
      text: Array<{
        role: 'user' | 'assistant' | 'system';
        content: string;
      }>;
    };
  };
}

/**
 * Spark LLM WebSocket 响应格式
 */
interface SparkLLMResponse {
  header: {
    code: number;
    message: string;
    sid: string;
    status: number; // 0: 首条, 1: 中间, 2: 最后
  };
  payload: {
    choices: {
      status: number;
      seq: number;
      text: Array<{
        content: string;
        role: string;
        index: number;
      }>;
    };
    usage?: {
      text: {
        question_tokens: number;
        prompt_tokens: number;
        completion_tokens: number;
        total_tokens: number;
      };
    };
  };
}

/**
 * Spark LLM WebSocket 服务类
 */
export class SparkLLMWebSocketService {
  private ws: WebSocket | null = null;
  private isConnecting: boolean = false;
  private isConnected: boolean = false;
  private currentRequestId: string | null = null;
  private responseCallbacks: Map<string, {
    onChunk?: (chunk: string) => void;
    resolve: (value: string) => void;
    reject: (error: Error) => void;
    accumulatedText: string; // 可修改的字符串属性
  }> = new Map();
  private reconnectAttempts: number = 0;
  private maxReconnectAttempts: number = 3;
  private reconnectDelay: number = 1000; // 1秒

  /**
   * 建立 WebSocket 连接
   * 
   * 流程：
   * 1. 生成鉴权 URL
   * 2. 建立 WebSocket 连接
   * 3. 设置消息处理器
   * 
   * 复杂度：O(1)
   */
  async connect(): Promise<void> {
    if (this.isConnecting || (this.isConnected && this.ws?.readyState === WebSocket.OPEN)) {
      return;
    }

    this.isConnecting = true;

    try {
      // 详细验证 API 配置
      const diagnosis = diagnoseXfyunConfig();
      if (!diagnosis.isValid) {
        console.error('API 配置诊断结果:');
        diagnosis.issues.forEach(issue => console.error('  ❌', issue));
        diagnosis.suggestions.forEach(suggestion => console.warn('  💡', suggestion));
        throw new Error(`API配置有问题，请检查 .env 文件。问题：${diagnosis.issues.join('; ')}`);
      }

      // 1. 生成鉴权 URL
      const llmUrl = xfyunConfig.llmUrl || 'wss://spark-api.xf-yun.com/v1.1/chat';
      const url = new URL(llmUrl);
      
      // 验证配置
      if (!xfyunConfig.appId || !xfyunConfig.apiKey || !xfyunConfig.apiSecret) {
        throw new Error('API配置不完整！请检查 .env 文件中的 VITE_XFYUN_APP_ID、VITE_XFYUN_API_KEY、VITE_XFYUN_API_SECRET');
      }

      // 验证配置格式（基本检查）
      if (xfyunConfig.appId.length < 10 || xfyunConfig.apiKey.length < 20 || xfyunConfig.apiSecret.length < 20) {
        console.warn('API配置长度异常，可能配置错误:', {
          appIdLength: xfyunConfig.appId.length,
          apiKeyLength: xfyunConfig.apiKey.length,
          apiSecretLength: xfyunConfig.apiSecret.length,
        });
      }
      
      const authUrl = getCachedAuthUrl('spark-llm', () => {
        return generateWebSocketAuthUrl({
          host: url.host,
          path: url.pathname,
          method: 'GET',
          appId: xfyunConfig.appId,
          apiKey: xfyunConfig.apiKey,
          apiSecret: xfyunConfig.apiSecret,
        });
      });

      console.log('准备连接 Spark LLM WebSocket:', {
        host: url.host,
        path: url.pathname,
        hasAuth: !!authUrl.url,
        authUrlLength: authUrl.url.length,
      });

      // 2. 建立 WebSocket 连接
      this.ws = new WebSocket(authUrl.url);

      // 连接超时处理（10秒）
      const connectTimeout = setTimeout(() => {
        if (this.ws && this.ws.readyState !== WebSocket.OPEN) {
          console.error('Spark LLM WebSocket 连接超时');
          if (this.ws) {
            this.ws.close();
          }
          this.isConnecting = false;
          this.isConnected = false;
          throw new Error('连接超时，请检查网络连接或API配置');
        }
      }, 10000);

      // 3. 连接成功
      this.ws.onopen = () => {
        clearTimeout(connectTimeout);
        console.log('Spark LLM WebSocket 连接成功');
        this.isConnecting = false;
        this.isConnected = true;
        this.reconnectAttempts = 0;
      };

      // 4. 连接错误
      this.ws.onerror = (error) => {
        clearTimeout(connectTimeout);
        console.error('Spark LLM WebSocket 连接错误:', error);
        this.isConnecting = false;
        this.isConnected = false;
        
        // 通知所有待处理的请求
        this.responseCallbacks.forEach(({ reject }) => {
          reject(new Error('WebSocket 连接错误'));
        });
        this.responseCallbacks.clear();
      };

      // 5. 连接关闭
      this.ws.onclose = (event) => {
        clearTimeout(connectTimeout);
        
        // 详细的错误信息
        let errorMessage = `连接关闭 (${event.code})`;
        if (event.code === 1006) {
          errorMessage = '连接异常关闭 (1006)';
          console.error('WebSocket 连接异常关闭，可能原因：');
          console.error('1. API密钥错误 - 请检查 VITE_XFYUN_APP_ID、VITE_XFYUN_API_KEY、VITE_XFYUN_API_SECRET');
          console.error('2. 网络连接问题 - 请检查网络连接或防火墙设置');
          console.error('3. 讯飞服务暂时不可用 - 请稍后重试');
          console.error('4. 鉴权URL格式错误 - 请检查 API 配置');
          console.error('当前配置:', {
            hasAppId: !!xfyunConfig.appId,
            hasApiKey: !!xfyunConfig.apiKey,
            hasApiSecret: !!xfyunConfig.apiSecret,
            appIdLength: xfyunConfig.appId?.length || 0,
            apiKeyLength: xfyunConfig.apiKey?.length || 0,
            apiSecretLength: xfyunConfig.apiSecret?.length || 0,
            llmUrl: xfyunConfig.llmUrl,
          });
        } else if (event.code === 1002) {
          errorMessage = '协议错误 (1002) - 可能是鉴权URL格式错误';
        } else if (event.code === 1003) {
          errorMessage = '数据类型错误 (1003)';
        } else if (event.code === 1008) {
          errorMessage = '策略违规 (1008) - 可能是API密钥权限不足';
        }
        
        if (event.reason) {
          errorMessage += `: ${event.reason}`;
        }
        
        console.error('Spark LLM WebSocket 连接关闭:', errorMessage);
        this.isConnecting = false;
        this.isConnected = false;

        // 如果不是正常关闭，尝试重连
        if (event.code !== 1000 && this.reconnectAttempts < this.maxReconnectAttempts) {
          this.reconnectAttempts++;
          console.log(`尝试重连 (${this.reconnectAttempts}/${this.maxReconnectAttempts})...`);
          setTimeout(() => {
            this.connect().catch(err => {
              console.error('重连失败:', err);
              // 通知所有待处理的请求
              this.responseCallbacks.forEach(({ reject }) => {
                reject(new Error('重连失败'));
              });
              this.responseCallbacks.clear();
            });
          }, this.reconnectDelay * this.reconnectAttempts);
        } else {
          // 通知所有待处理的请求
          const finalError = new Error(errorMessage);
          this.responseCallbacks.forEach(({ reject }) => {
            reject(finalError);
          });
          this.responseCallbacks.clear();
        }
      };

      // 6. 消息处理
      this.ws.onmessage = (event) => {
        this.handleMessage(event.data);
      };

      // 等待连接建立
      await new Promise<void>((resolve, reject) => {
        if (!this.ws) {
          reject(new Error('WebSocket 未初始化'));
          return;
        }

        const checkConnection = () => {
          if (this.ws?.readyState === WebSocket.OPEN) {
            resolve();
          } else if (this.ws?.readyState === WebSocket.CLOSED || this.ws?.readyState === WebSocket.CLOSING) {
            reject(new Error('WebSocket 连接失败'));
          } else {
            setTimeout(checkConnection, 100);
          }
        };

        // 如果已经连接，直接 resolve
        if (this.ws.readyState === WebSocket.OPEN) {
          resolve();
        } else {
          checkConnection();
        }

        // 10秒超时
        setTimeout(() => {
          if (this.ws?.readyState !== WebSocket.OPEN) {
            reject(new Error('连接超时'));
          }
        }, 10000);
      });

    } catch (error) {
      this.isConnecting = false;
      this.isConnected = false;
      console.error('Spark LLM WebSocket 连接失败:', error);
      throw error;
    }
  }

  /**
   * 处理 WebSocket 消息
   * 
   * 流程：
   * 1. 解析 JSON 响应
   * 2. 检查错误码
   * 3. 提取文本片段
   * 4. 通过回调返回文本片段
   * 5. 判断是否结束，调用 resolve
   * 
   * @param data 接收到的数据
   */
  private handleMessage(data: string | ArrayBuffer): void {
    try {
      // 解析 JSON 响应
      const response: SparkLLMResponse = JSON.parse(data as string);

      // 检查错误码
      if (response.header.code !== 0) {
        const error = new Error(`Spark LLM 错误: ${response.header.message || '未知错误'}`);
        console.error('Spark LLM 响应错误:', response.header);
        
        // 通知对应的请求
        const requestId = response.header.sid;
        const callback = this.responseCallbacks.get(requestId);
        if (callback) {
          callback.reject(error);
          this.responseCallbacks.delete(requestId);
        } else {
          // 如果没有找到对应的请求，通知所有待处理的请求
          this.responseCallbacks.forEach(({ reject }) => {
            reject(error);
          });
          this.responseCallbacks.clear();
        }
        return;
      }

      // 获取请求 ID
      const requestId = response.header.sid;
      const callback = this.responseCallbacks.get(requestId);

      if (!callback) {
        console.warn('收到未知请求的响应:', requestId);
        return;
      }

      // 提取文本片段
      const textContent = response.payload.choices.text?.[0]?.content || '';
      
      if (textContent) {
        // 累积文本（直接修改对象属性）
        callback.accumulatedText += textContent;
        
        // 通过回调返回文本片段（流式）
        if (callback.onChunk) {
          callback.onChunk(textContent);
        }
      }

      // 判断是否结束（status: 2 表示最后一条消息）
      if (response.header.status === 2) {
        // 完成，返回完整文本
        callback.resolve(callback.accumulatedText);
        this.responseCallbacks.delete(requestId);
      }

    } catch (error) {
      console.error('处理 Spark LLM 消息失败:', error);
      // 通知所有待处理的请求
      this.responseCallbacks.forEach(({ reject }) => {
        reject(error as Error);
      });
      this.responseCallbacks.clear();
    }
  }

  /**
   * 流式生成回复
   * 
   * 流程：
   * 1. 确保 WebSocket 连接
   * 2. 构建请求消息
   * 3. 发送消息
   * 4. 等待流式响应
   * 
   * 复杂度：O(N)，N为响应文本长度
   * 
   * @param messages 对话消息列表
   * @param config LLM 配置
   * @param onChunk 流式数据回调（可选）
   * @returns Promise<string> 完整回复
   */
  async generateReplyStreaming(
    messages: Array<{ role: 'user' | 'assistant' | 'system'; content: string }>,
    config: LLMConfig = defaultLLMConfig,
    onChunk?: (chunk: string) => void
  ): Promise<string> {
    // 1. 确保连接
    if (!this.isConnected || this.ws?.readyState !== WebSocket.OPEN) {
      await this.connect();
    }

    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      throw new Error('WebSocket 未连接');
    }

    // 2. 构建请求消息
    const requestId = `spark-llm-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    this.currentRequestId = requestId;

    const message: SparkLLMMessage = {
      header: {
        app_id: xfyunConfig.appId,
        uid: 'user',
      },
      parameter: {
        chat: {
          domain: 'generalv3.5', // 根据文档确认 domain 值
          temperature: config.temperature ?? defaultLLMConfig.temperature,
          max_tokens: config.maxTokens ?? defaultLLMConfig.maxTokens,
          top_p: config.topP ?? defaultLLMConfig.topP,
        },
      },
      payload: {
        message: {
          text: messages,
        },
      },
    };

    // 3. 创建 Promise 和回调
    const promise = new Promise<string>((resolve, reject) => {
      this.responseCallbacks.set(requestId, {
        onChunk,
        resolve,
        reject,
        accumulatedText: '', // 初始值为空字符串
      });

      // 超时处理（30秒）
      setTimeout(() => {
        if (this.responseCallbacks.has(requestId)) {
          this.responseCallbacks.delete(requestId);
          reject(new Error('生成回复超时'));
        }
      }, 30000);
    });

    // 4. 发送消息
    try {
      this.ws.send(JSON.stringify(message));
    } catch (error) {
      this.responseCallbacks.delete(requestId);
      throw new Error(`发送消息失败: ${error}`);
    }

    // 5. 等待响应
    return promise;
  }

  /**
   * 断开连接
   */
  disconnect(): void {
    if (this.ws) {
      this.ws.close(1000, '正常关闭');
      this.ws = null;
    }
    this.isConnected = false;
    this.isConnecting = false;
    this.currentRequestId = null;
    
    // 通知所有待处理的请求
    this.responseCallbacks.forEach(({ reject }) => {
      reject(new Error('连接已断开'));
    });
    this.responseCallbacks.clear();
  }

  /**
   * 检查是否已连接
   */
  isConnectedToServer(): boolean {
    return this.isConnected && this.ws?.readyState === WebSocket.OPEN;
  }
}

/**
 * 创建 Spark LLM WebSocket 服务实例
 * 
 * @returns Spark LLM WebSocket 服务实例
 */
export function createSparkLLMService(): SparkLLMWebSocketService {
  return new SparkLLMWebSocketService();
}
