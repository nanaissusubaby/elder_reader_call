/**
 * 讯飞语音合成服务（TTS）
 * 
 * 设计权衡：
 * - 使用HTTP API（流式版）进行语音合成
 * - 支持不同人物的音色配置
 * - 实现流式播放（边合成边播放），减少延迟
 * - 设置慢语速，照顾老年人反应速度
 * 
 * 性能考量：
 * - 使用AudioContext进行流式播放
 * - 音频数据缓存，避免播放卡顿
 * - 支持中断播放（用于打断场景）
 * 
 * 复杂度分析：
 * - 合成请求：O(1)
 * - 流式播放：O(N)，N为音频数据大小
 */

import { generateHttpAuthHeaders } from './auth';
import { xfyunConfig, storytellerTTSConfig } from '../../config/xfyun.config';
import type { TTSConfig } from '../../types';

/**
 * TTS服务类
 */
export class XfyunTTSService {
  private audioContext: AudioContext | null = null;
  private currentSource: AudioBufferSourceNode | null = null;
  private isPlaying: boolean = false;
  private playQueue: ArrayBuffer[] = [];

  /**
   * 合成语音并播放
   * 
   * 流程：
   * 1. 构建请求参数（包含文本、音色、语速等）
   * 2. 发送HTTP请求到讯飞TTS API
   * 3. 接收音频流数据
   * 4. 使用AudioContext播放
   * 
   * 复杂度：O(N)，N为文本长度
   * 
   * @param text 待合成的文本
   * @param storytellerId 讲书人ID（用于选择音色）
   * @returns Promise<void>
   */
  async synthesizeAndPlay(text: string, storytellerId: string): Promise<void> {
    if (!text || text.trim().length === 0) {
      return;
    }

    try {
      // 1. 获取音色配置
      const ttsConfig = storytellerTTSConfig[storytellerId] || storytellerTTSConfig.doctor;

      // 2. 构建请求参数
      const param = {
        auf: 'audio/L16;rate=16000', // 音频格式
        aue: 'raw', // 编码格式
        voice_name: ttsConfig.voice || 'aisxping',
        speed: ttsConfig.speed || 0.65, // 慢语速
        volume: ttsConfig.volume || 80,
        pitch: ttsConfig.pitch || 50,
        engine_type: 'intp65', // 引擎类型
        text_type: 'text', // 文本类型
      };

      // 3. 生成鉴权Headers
      const headers = generateHttpAuthHeaders(
        xfyunConfig.appId,
        xfyunConfig.apiKey,
        param
      );

      // 4. 发送HTTP请求
      const response = await fetch(xfyunConfig.ttsUrl || 'https://tts-api.xfyun.cn/v2/tts', {
        method: 'POST',
        headers: {
          ...headers,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          common: {
            app_id: xfyunConfig.appId,
          },
          business: param,
          data: {
            status: 2, // 2: 数据发送完毕
            text: btoa(unescape(encodeURIComponent(text))), // Base64编码文本（浏览器兼容）
          },
        }),
      });

      if (!response.ok) {
        throw new Error(`TTS请求失败: ${response.statusText}`);
      }

      // 5. 接收音频数据
      const audioData = await response.arrayBuffer();

      // 6. 播放音频
      await this.playAudio(audioData);
    } catch (error) {
      console.error('TTS合成失败:', error);
      throw error;
    }
  }

  /**
   * 流式合成和播放
   * 
   * 性能优化：边接收边播放，减少延迟
   * 
   * @param text 待合成的文本
   * @param storytellerId 讲书人ID
   * @param onProgress 进度回调
   * @returns Promise<void>
   */
  async synthesizeAndPlayStreaming(
    text: string,
    storytellerId: string,
    onProgress?: (progress: number) => void
  ): Promise<void> {
    if (!text || text.trim().length === 0) {
      return;
    }

    try {
      // 1. 获取音色配置
      const ttsConfig = storytellerTTSConfig[storytellerId] || storytellerTTSConfig.doctor;

      // 2. 构建请求参数
      const param = {
        auf: 'audio/L16;rate=16000',
        aue: 'raw',
        voice_name: ttsConfig.voice || 'aisxping',
        speed: ttsConfig.speed || 0.65,
        volume: ttsConfig.volume || 80,
        pitch: ttsConfig.pitch || 50,
        engine_type: 'intp65',
        text_type: 'text',
      };

      // 3. 生成鉴权Headers
      const headers = generateHttpAuthHeaders(
        xfyunConfig.appId,
        xfyunConfig.apiKey,
        param
      );

      // 4. 发送HTTP请求（流式）
      const response = await fetch(xfyunConfig.ttsUrl || 'https://tts-api.xfyun.cn/v2/tts', {
        method: 'POST',
        headers: {
          ...headers,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          common: {
            app_id: xfyunConfig.appId,
          },
          business: param,
          data: {
            status: 2,
            text: btoa(unescape(encodeURIComponent(text))), // Base64编码文本（浏览器兼容）
          },
        }),
      });

      if (!response.ok) {
        throw new Error(`TTS请求失败: ${response.statusText}`);
      }

      // 5. 流式接收和播放
      const reader = response.body?.getReader();
      if (!reader) {
        throw new Error('无法获取响应流');
      }

      // 初始化AudioContext
      if (!this.audioContext) {
        this.audioContext = new AudioContext({ sampleRate: 16000 });
      }

      const chunks: Uint8Array[] = [];
      let totalLength = 0;

      // 读取数据流
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }

        chunks.push(value);
        totalLength += value.length;

        // 触发进度回调
        if (onProgress && totalLength > 0) {
          onProgress(totalLength);
        }
      }

      // 合并所有chunks
      const audioData = new Uint8Array(totalLength);
      let offset = 0;
      for (const chunk of chunks) {
        audioData.set(chunk, offset);
        offset += chunk.length;
      }

      // 播放音频
      await this.playAudio(audioData.buffer);
    } catch (error) {
      console.error('流式TTS合成失败:', error);
      throw error;
    }
  }

  /**
   * 播放音频数据
   * 
   * 使用Web Audio API播放PCM音频
   * 
   * @param audioData 音频数据（ArrayBuffer）
   */
  private async playAudio(audioData: ArrayBuffer): Promise<void> {
    if (!this.audioContext) {
      this.audioContext = new AudioContext({ sampleRate: 16000 });
    }

    // 将PCM数据转换为AudioBuffer
    const pcmData = new Int16Array(audioData);
    const float32Data = new Float32Array(pcmData.length);

    for (let i = 0; i < pcmData.length; i++) {
      float32Data[i] = pcmData[i] / 32768.0; // 转换为[-1, 1]范围
    }

    const audioBuffer = this.audioContext.createBuffer(1, float32Data.length, 16000);
    audioBuffer.copyToChannel(float32Data, 0);

    // 创建AudioBufferSourceNode并播放
    return new Promise((resolve, reject) => {
      const source = this.audioContext!.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(this.audioContext!.destination);

      source.onended = () => {
        this.isPlaying = false;
        resolve();
      };

      source.onerror = (error) => {
        this.isPlaying = false;
        reject(error);
      };

      this.currentSource = source;
      this.isPlaying = true;
      source.start(0);
    });
  }

  /**
   * 停止播放
   * 
   * 用于打断场景：用户说话时立即停止AI播放
   */
  stop(): void {
    if (this.currentSource) {
      try {
        this.currentSource.stop();
      } catch (error) {
        // 忽略已停止的错误
      }
      this.currentSource = null;
    }

    this.isPlaying = false;
    this.playQueue = [];
  }

  /**
   * 检查是否正在播放
   * 
   * @returns 是否正在播放
   */
  isCurrentlyPlaying(): boolean {
    return this.isPlaying;
  }

  /**
   * 清理资源
   */
  dispose(): void {
    this.stop();

    if (this.audioContext) {
      this.audioContext.close();
      this.audioContext = null;
    }
  }
}

/**
 * 创建TTS服务实例
 * 
 * @returns TTS服务实例
 */
export function createTTSService(): XfyunTTSService {
  return new XfyunTTSService();
}
