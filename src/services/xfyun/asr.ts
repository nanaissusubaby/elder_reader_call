/**
 * 讯飞语音识别服务（ASR）
 * 
 * 设计权衡：
 * - 使用WebSocket实时传输音频流
 * - 支持多方言自动识别（基于讯飞多方言识别能力）
 * - 实现打断检测：监听用户语音输入，触发打断事件
 * 
 * 性能考量：
 * - WebSocket连接复用，避免频繁建立连接
 * - 音频数据分块传输，减少延迟
 * - 实时返回识别结果，提升用户体验
 * 
 * 复杂度分析：
 * - 连接建立：O(1)
 * - 音频传输：O(N)，N为音频数据大小
 * - 识别结果处理：O(1)
 */

import { generateWebSocketAuthUrl, getCachedAuthUrl } from './auth';
import { xfyunConfig, asrConfig } from '../../config/xfyun.config';
import type { ASRResult, ASREvent } from '../../types';

/**
 * ASR服务类
 */
export class XfyunASRService {
  private ws: WebSocket | null = null;
  private listeners: Map<ASREvent, Set<(data?: any) => void>> = new Map();
  private isConnecting: boolean = false;
  private isConnected: boolean = false;
  private audioContext: AudioContext | null = null;
  private mediaStream: MediaStream | null = null;
  private processor: ScriptProcessorNode | null = null;

  /**
   * 添加事件监听器
   * 
   * @param event 事件类型
   * @param callback 回调函数
   */
  on(event: ASREvent, callback: (data?: any) => void): void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event)!.add(callback);
  }

  /**
   * 移除事件监听器
   * 
   * @param event 事件类型
   * @param callback 回调函数
   */
  off(event: ASREvent, callback: (data?: any) => void): void {
    this.listeners.get(event)?.delete(callback);
  }

  /**
   * 触发事件
   * 
   * @param event 事件类型
   * @param data 事件数据
   */
  private emit(event: ASREvent, data?: any): void {
    this.listeners.get(event)?.forEach(callback => {
      try {
        callback(data);
      } catch (error) {
        console.error(`ASR事件回调错误 (${event}):`, error);
      }
    });
  }

  /**
   * 建立WebSocket连接
   * 
   * 流程：
   * 1. 生成鉴权URL
   * 2. 建立WebSocket连接
   * 3. 发送初始化参数
   * 
   * 复杂度：O(1)
   */
  async connect(): Promise<void> {
    if (this.isConnecting || this.isConnected) {
      return;
    }

    this.isConnecting = true;

    // 连接超时定时器（需要在try外部声明，以便在catch中也能清除）
    let connectTimeout: NodeJS.Timeout | null = null;

    try {
      // 验证API配置
      if (!xfyunConfig.appId || !xfyunConfig.apiKey || !xfyunConfig.apiSecret) {
        throw new Error('讯飞API配置不完整，请检查环境变量');
      }

      // 1. 生成鉴权URL
      const authUrl = getCachedAuthUrl('asr', () => {
        const baseUrl = xfyunConfig.asrUrl || 'wss://iat-api.xfyun.cn/v2/iat';
        const url = new URL(baseUrl);
        return generateWebSocketAuthUrl({
          host: url.host,
          path: url.pathname,
          method: 'GET',
          appId: xfyunConfig.appId,
          apiKey: xfyunConfig.apiKey,
          apiSecret: xfyunConfig.apiSecret,
        });
      });

      console.log('准备连接WebSocket，Host:', new URL(authUrl.url).host);

      // 2. 建立WebSocket连接（添加连接超时）
      this.ws = new WebSocket(authUrl.url);
      
      // 连接超时处理（10秒）
      connectTimeout = setTimeout(() => {
        if (this.ws && this.ws.readyState !== WebSocket.OPEN) {
          console.error('WebSocket连接超时');
          if (this.ws) {
            this.ws.close();
          }
          this.isConnecting = false;
          this.isConnected = false;
          this.emit('error', {
            type: 'connection_timeout',
            message: '连接超时，请检查网络连接或API配置',
          });
        }
      }, 10000);

      // 3. 连接成功
      this.ws.onopen = () => {
        if (connectTimeout) {
          clearTimeout(connectTimeout);
          connectTimeout = null;
        }
        console.log('WebSocket连接成功');
        this.isConnecting = false;
        this.isConnected = true;
        this.emit('start');

        // 4. 发送初始化参数
        const initParams = {
          common: {
            app_id: xfyunConfig.appId,
          },
          business: {
            language: asrConfig.language,
            domain: asrConfig.domain,
            accent: asrConfig.accent,
            // 多方言识别参数
            ...(asrConfig.enableMultiAccent && {
              multi_acc: 1, // 启用多方言识别
            }),
          },
          data: {
            status: 0, // 0: 第一帧，1: 中间帧，2: 最后一帧
            format: 'audio/L16;rate=16000', // 音频格式
            encoding: 'raw', // 编码格式
          },
        };

        try {
          this.ws!.send(JSON.stringify(initParams));
          console.log('已发送初始化参数');
        } catch (error) {
          console.error('发送初始化参数失败:', error);
          this.emit('error', {
            type: 'send_error',
            message: '发送初始化参数失败',
          });
        }
      };

      // 5. 接收识别结果
      this.ws.onmessage = (event) => {
        try {
          const result = JSON.parse(event.data);
          this.handleMessage(result);
        } catch (error) {
          console.error('解析ASR结果失败:', error);
        }
      };

      // 6. 连接错误
      this.ws.onerror = (error) => {
        if (connectTimeout) {
          clearTimeout(connectTimeout);
          connectTimeout = null;
        }
        console.error('WebSocket连接错误:', error);
        this.isConnecting = false;
        this.isConnected = false;
        
        // 检查是否是鉴权问题
        let errorMessage = 'WebSocket连接失败，请检查网络或API配置';
        if (!xfyunConfig.appId || !xfyunConfig.apiKey || !xfyunConfig.apiSecret) {
          errorMessage = 'API配置不完整，请检查环境变量设置';
        }
        
        this.emit('error', { 
          type: 'websocket_error', 
          message: errorMessage 
        });
      };

      // 7. 连接关闭
      this.ws.onclose = (event) => {
        if (connectTimeout) {
          clearTimeout(connectTimeout);
          connectTimeout = null;
        }
        console.log('WebSocket连接关闭:', {
          code: event.code,
          reason: event.reason,
          wasClean: event.wasClean,
        });
        
        this.isConnecting = false;
        this.isConnected = false;
        
        // 1006错误通常表示连接异常关闭（可能是鉴权失败、网络问题等）
        if (event.code === 1006) {
          let errorMessage = '连接异常关闭，可能是网络问题或API配置错误';
          
          // 检查API配置
          if (!xfyunConfig.appId || !xfyunConfig.apiKey || !xfyunConfig.apiSecret) {
            errorMessage = 'API配置不完整，请在环境变量中设置 VITE_XFYUN_APP_ID、VITE_XFYUN_API_KEY 和 VITE_XFYUN_API_SECRET';
          } else {
            errorMessage = '连接异常关闭(1006)，可能原因：1) API密钥错误 2) 网络连接问题 3) 讯飞服务暂时不可用。请检查API配置是否正确。';
          }
          
          this.emit('error', { 
            type: 'websocket_close_1006', 
            message: errorMessage,
            code: event.code,
          });
        } else if (event.code !== 1000 && event.code !== 1001) {
          // 非正常关闭（1000=正常关闭，1001=端点离开）
          this.emit('error', { 
            type: 'websocket_close', 
            message: `连接异常关闭 (${event.code}): ${event.reason || '未知原因'}`,
            code: event.code,
          });
        }
        
        this.emit('end');
      };
    } catch (error: any) {
      if (connectTimeout) {
        clearTimeout(connectTimeout);
      }
      console.error('ASR连接失败:', error);
      this.isConnecting = false;
      const errorMessage = error?.message || '连接失败，请检查API配置';
      this.emit('error', { 
        type: 'connection_error', 
        message: errorMessage 
      });
      throw new Error(`ASR连接失败: ${errorMessage}`);
    }
  }

  /**
   * 处理WebSocket消息
   * 
   * @param message 消息对象
   */
  private handleMessage(message: any): void {
    const { code, data } = message;

    if (code !== 0) {
      // 错误码
      this.emit('error', { code, message: data?.message || '识别失败' });
      return;
    }

    if (data?.result) {
      const result = data.result;
      const ws = result.ws || [];

      // 解析识别结果
      let text = '';
      let isFinal = false;

      for (const item of ws) {
        const cw = item.cw || [];
        for (const word of cw) {
          text += word.w || '';
        }
      }

      // 判断是否为最终结果
      isFinal = result.pgs === 'rpl' || result.pgs === 'apd';

      // 触发结果事件
      this.emit('result', {
        text,
        isFinal,
        confidence: result.pgs === 'rpl' ? 1.0 : 0.8, // 最终结果置信度更高
      } as ASRResult);
    }
  }

  /**
   * 开始录音和识别
   * 
   * 流程：
   * 1. 获取麦克风权限
   * 2. 创建AudioContext
   * 3. 实时传输音频数据到WebSocket
   * 
   * 性能考量：
   * - 使用16kHz采样率，平衡质量和性能
   * - 分块传输，减少延迟
   */
  async startRecording(): Promise<void> {
    if (!this.isConnected) {
      await this.connect();
    }

    try {
      // 1. 获取麦克风权限
      this.mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          sampleRate: 16000, // 16kHz采样率
          channelCount: 1, // 单声道
          echoCancellation: true, // 回声消除
          noiseSuppression: true, // 噪声抑制
        },
      });

      // 2. 创建AudioContext
      this.audioContext = new AudioContext({ sampleRate: 16000 });
      const source = this.audioContext.createMediaStreamSource(this.mediaStream);

      // 3. 创建ScriptProcessorNode（用于实时处理音频）
      this.processor = this.audioContext.createScriptProcessor(4096, 1, 1);
      
      this.processor.onaudioprocess = (event) => {
        if (!this.isConnected || !this.ws) {
          return;
        }

        const inputData = event.inputBuffer.getChannelData(0);
        
        // 转换为16位PCM格式
        const pcmData = new Int16Array(inputData.length);
        for (let i = 0; i < inputData.length; i++) {
          // 限制范围到[-1, 1]
          const s = Math.max(-1, Math.min(1, inputData[i]));
          pcmData[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
        }

        // 发送音频数据
        const audioParams = {
          data: {
            status: 1, // 中间帧
            format: 'audio/L16;rate=16000',
            encoding: 'raw',
            audio: this.arrayBufferToBase64(pcmData.buffer),
          },
        };

        this.ws.send(JSON.stringify(audioParams));
      };

      source.connect(this.processor);
      this.processor.connect(this.audioContext.destination);
    } catch (error: any) {
      console.error('开始录音失败:', error);
      const errorMessage = error?.message || '无法访问麦克风，请检查权限设置';
      this.emit('error', { 
        type: 'recording_error', 
        message: errorMessage 
      });
      throw new Error(errorMessage);
    }
  }

  /**
   * 停止录音
   */
  stopRecording(): void {
    if (this.processor) {
      this.processor.disconnect();
      this.processor = null;
    }

    if (this.audioContext) {
      this.audioContext.close();
      this.audioContext = null;
    }

    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach(track => track.stop());
      this.mediaStream = null;
    }

    // 发送结束帧
    if (this.isConnected && this.ws) {
      const endParams = {
        data: {
          status: 2, // 最后一帧
          format: 'audio/L16;rate=16000',
          encoding: 'raw',
          audio: '',
        },
      };

      this.ws.send(JSON.stringify(endParams));
    }
  }

  /**
   * 检测用户是否在说话（用于打断检测）
   * 
   * 算法：检测音频音量阈值
   * 
   * @param threshold 音量阈值（0-1）
   * @returns Promise<boolean> 是否检测到用户说话
   */
  async detectUserSpeaking(threshold: number = 0.01): Promise<boolean> {
    if (!this.mediaStream) {
      return false;
    }

    const audioContext = new AudioContext();
    const analyser = audioContext.createAnalyser();
    const source = audioContext.createMediaStreamSource(this.mediaStream);

    analyser.fftSize = 256;
    source.connect(analyser);

    const dataArray = new Uint8Array(analyser.frequencyBinCount);
    analyser.getByteFrequencyData(dataArray);

    // 计算平均音量
    const average = dataArray.reduce((sum, val) => sum + val, 0) / dataArray.length;
    const normalizedVolume = average / 255;

    audioContext.close();

    return normalizedVolume > threshold;
  }

  /**
   * 断开连接
   */
  disconnect(): void {
    this.stopRecording();

    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }

    this.isConnected = false;
  }

  /**
   * 将ArrayBuffer转换为Base64
   * 
   * @param buffer ArrayBuffer
   * @returns Base64字符串
   */
  private arrayBufferToBase64(buffer: ArrayBuffer): string {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }
}

/**
 * 创建ASR服务实例
 * 
 * @returns ASR服务实例
 */
export function createASRService(): XfyunASRService {
  return new XfyunASRService();
}
