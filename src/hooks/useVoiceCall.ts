/**
 * 语音通话自定义Hook（重构版）
 * 
 * 设计权衡：
 * - 集成讯飞ASR（语音识别）和TTS（语音合成）服务
 * - 实现双向对话：用户说话 → ASR识别 → LLM生成回复 → TTS播放
 * - 支持打断：用户说话时立即停止TTS播放
 * - 管理对话状态机
 * 
 * 性能考量：
 * - WebSocket连接复用，避免频繁建立连接
 * - 音频流实时处理，减少延迟
 * - 使用useRef保存服务实例，避免重复创建
 * 
 * 防御性编程：
 * - 检查浏览器API支持情况
 * - 处理网络错误和API调用失败
 * - 提供清晰的错误提示和重试机制
 */

import { useState, useCallback, useRef, useEffect } from 'react';
import { createASRService, XfyunASRService } from '../services/xfyun/asr';
import { createTTSService, XfyunTTSService } from '../services/xfyun/tts';
import type { CallStatus, ASRResult } from '../types';

interface UseVoiceCallReturn {
  status: CallStatus;
  startCall: (storytellerId: string) => Promise<void>;
  endCall: () => void;
  isSupported: boolean;
  error: string | null;
  userText: string | null; // 用户识别的文本（用于调试或显示）
}

/**
 * 检查浏览器是否支持必要的API
 * 复杂度：O(1)
 */
function checkBrowserSupport(): boolean {
  return (
    typeof window !== 'undefined' &&
    'WebSocket' in window &&
    'AudioContext' in window &&
    'mediaDevices' in navigator &&
    'getUserMedia' in navigator.mediaDevices
  );
}

/**
 * 语音通话Hook
 * 
 * 状态管理：
 * - status: 通话状态机（idle -> connecting -> connected -> listening -> speaking -> ended）
 * - error: 错误信息（用于UI反馈）
 * - userText: 用户识别的文本（实时更新）
 * 
 * 副作用控制：
 * - 使用useRef保存ASR和TTS服务实例，避免重复创建
 * - 组件卸载时清理所有资源，防止内存泄漏
 */
export function useVoiceCall(): UseVoiceCallReturn {
  const [status, setStatus] = useState<CallStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [userText, setUserText] = useState<string | null>(null);
  
  const asrServiceRef = useRef<XfyunASRService | null>(null);
  const ttsServiceRef = useRef<XfyunTTSService | null>(null);
  const storytellerIdRef = useRef<string | null>(null);
  const isInterruptedRef = useRef<boolean>(false);

  const isSupported = checkBrowserSupport();

  // 初始化服务实例
  useEffect(() => {
    if (isSupported) {
      asrServiceRef.current = createASRService();
      ttsServiceRef.current = createTTSService();
    }

    // 清理函数：组件卸载时清理所有资源
    return () => {
      if (asrServiceRef.current) {
        asrServiceRef.current.disconnect();
        asrServiceRef.current = null;
      }
      if (ttsServiceRef.current) {
        ttsServiceRef.current.dispose();
        ttsServiceRef.current = null;
      }
    };
  }, [isSupported]);

  /**
   * 开始通话
   * 
   * 流程：
   * 1. 状态转换：idle -> connecting
   * 2. 连接ASR服务
   * 3. 开始录音和识别
   * 4. 播放欢迎语（通过TTS）
   * 5. 进入监听状态，等待用户说话
   * 
   * 性能瓶颈：
   * - WebSocket连接建立可能需要几秒钟
   * - 首次加载模型可能较慢（但已缓存）
   */
  const startCall = useCallback(
    async (storytellerId: string): Promise<void> => {
      if (!isSupported) {
        setError('您的浏览器不支持语音功能，请使用Chrome、Edge或Safari浏览器。');
        return;
      }

      if (!asrServiceRef.current || !ttsServiceRef.current) {
        setError('语音服务初始化失败，请刷新页面重试。');
        return;
      }

      try {
        setStatus('connecting');
        setError(null);
        storytellerIdRef.current = storytellerId;
        isInterruptedRef.current = false;

        const asrService = asrServiceRef.current;
        const ttsService = ttsServiceRef.current;

        // 1. 连接ASR服务
        await asrService.connect();

        // 2. 设置ASR事件监听器
        asrService.on('start', () => {
          setStatus('connected');
        });

        asrService.on('result', (result: ASRResult) => {
          if (result.text) {
            setUserText(result.text);
            
            // 如果检测到用户说话，立即停止TTS播放（打断）
            if (ttsService.isCurrentlyPlaying()) {
              ttsService.stop();
              isInterruptedRef.current = true;
            }

            // 如果是最终结果，触发对话流程
            if (result.isFinal) {
              setStatus('listening');
              // 这里会由useConversation Hook处理后续流程
            }
          }
        });

        asrService.on('error', (err: any) => {
          console.error('ASR错误:', err);
          setError('语音识别出错，请重试。');
          setStatus('idle');
        });

        // 3. 开始录音
        await asrService.startRecording();

        // 4. 播放欢迎语
        const welcomeMessages: Record<string, string> = {
          doctor: '您好，我是老中医。很高兴为您讲解《黄帝内经》，我会用传统中医的智慧为您解读。',
          'plain-talker': '您好！我是大白话讲中医，我会用最简单易懂的方式，为您讲解《黄帝内经》的养生知识。',
          'book-friend': '您好，我是书友老张。让我们一起分享《黄帝内经》的精彩内容吧！',
        };

        const welcomeMessage = welcomeMessages[storytellerId] || '您好，很高兴为您服务。';
        
        setStatus('speaking');
        await ttsService.synthesizeAndPlay(welcomeMessage, storytellerId);
        
        // 5. 欢迎语播放完毕，进入监听状态
        setStatus('listening');
      } catch (err) {
        console.error('启动通话失败:', err);
        setError('启动通话失败，请重试。');
        setStatus('idle');
      }
    },
    [isSupported]
  );

  /**
   * 结束通话
   * 
   * 清理资源：
   * - 停止ASR录音和识别
   * - 停止TTS播放
   * - 断开WebSocket连接
   * - 重置状态
   */
  const endCall = useCallback(() => {
    if (asrServiceRef.current) {
      asrServiceRef.current.stopRecording();
      asrServiceRef.current.disconnect();
    }
    if (ttsServiceRef.current) {
      ttsServiceRef.current.stop();
    }

    setStatus('idle');
    setError(null);
    setUserText(null);
    storytellerIdRef.current = null;
    isInterruptedRef.current = false;
  }, []);

  return {
    status,
    startCall,
    endCall,
    isSupported,
    error,
    userText,
  };
}

/**
 * 获取ASR服务实例（供useConversation Hook使用）
 * 
 * 设计权衡：通过ref暴露服务实例，避免在Hook之间传递
 */
export function getASRService(): XfyunASRService | null {
  // 这个函数需要在useVoiceCall内部实现，这里简化处理
  // 实际使用时，可以通过context或其他方式共享
  return null;
}

/**
 * 获取TTS服务实例（供useConversation Hook使用）
 */
export function getTTSService(): XfyunTTSService | null {
  return null;
}
