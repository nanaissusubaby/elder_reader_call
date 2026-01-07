/**
 * 对话管理Hook
 * 
 * 职责：管理完整的对话流程
 * 
 * 流程：
 * 1. 用户说话 → ASR识别文本
 * 2. 敏感词检测（输入阶段）
 * 3. LLM生成回复（基于PDF内容 + 对话历史）
 * 4. 敏感词检测（输出阶段）
 * 5. TTS合成并播放回复
 * 6. 保存对话记录到IndexedDB
 * 
 * 设计权衡：
 * - 集成所有服务：ASR、LLM、TTS、敏感词过滤、对话记忆
 * - 处理错误和重试逻辑
 * - 实现打断机制：用户说话时停止TTS播放
 * 
 * 性能考量：
 * - 异步处理所有步骤，不阻塞UI
 * - 使用状态机管理对话流程
 * - 批量保存对话记录，减少I/O操作
 */

import { useState, useCallback, useRef, useEffect } from 'react';
import { createASRService, XfyunASRService } from '../services/xfyun/asr';
import { createTTSService, XfyunTTSService } from '../services/xfyun/tts';
import { createLLMService, XfyunLLMService } from '../services/xfyun/llm';
import { detectSensitiveWords, processSensitiveContent } from '../utils/sensitive-filter';
import { saveConversationMessage, getConversationHistory } from '../utils/conversation-memory';
import { validateXfyunConfig } from '../config/xfyun.config';
import { getStorytellerById } from '../data/storytellers';
import type { CallStatus, ConversationMessage, ASRResult } from '../types';

interface UseConversationReturn {
  status: CallStatus;
  startConversation: (storytellerId: string) => Promise<void>;
  endConversation: () => void;
  error: string | null;
  currentUserText: string | null;
  currentAIText: string | null;
}

/**
 * 生成个性化欢迎语
 * 
 * 基于对话记忆生成个性化的欢迎语，例如：
 * - 首次对话："您好，我是老中医..."
 * - 再次对话："您好，我们又见面了，上次我们聊到了..."
 * 
 * 复杂度：O(1)（LLM调用）
 * 
 * @param storytellerId 讲书人ID
 * @param storytellerName 讲书人名称
 * @param conversationHistory 对话历史
 * @param llmService LLM服务实例
 * @returns 个性化欢迎语
 */
async function generatePersonalizedGreeting(
  storytellerId: string,
  storytellerName: string,
  conversationHistory: ConversationMessage[],
  llmService: XfyunLLMService
): Promise<string> {
  // 如果是首次对话，使用简单欢迎语
  if (conversationHistory.length === 0) {
    const firstGreetings: Record<string, string> = {
      doctor: `您好，我是${storytellerName}。很高兴为您讲解《黄帝内经》，我会用传统中医的智慧为您解读。`,
      'plain-talker': `您好！我是${storytellerName}，我会用最简单易懂的方式，为您讲解《黄帝内经》的养生知识。`,
      'book-friend': `您好，我是${storytellerName}。让我们一起分享《黄帝内经》的精彩内容吧！`,
    };
    return firstGreetings[storytellerId] || `您好，我是${storytellerName}，很高兴为您服务。`;
  }

  // 如果有对话历史，生成个性化欢迎语
  try {
    // 提取最近几轮对话的关键信息
    const recentMessages = conversationHistory.slice(-6); // 最近6条消息（3轮对话）
    
    // 提取用户最近的问题或话题
    const lastUserMessages = recentMessages
      .filter(msg => msg.type === 'user')
      .map(msg => msg.content)
      .slice(-2); // 最近2个用户问题

    // 构建提示词（使用LLM生成个性化欢迎语）
    const systemPrompts: Record<string, string> = {
      doctor: '你是一位经验丰富的老中医，精通传统中医理论。语气温和、沉稳，像一位智慧的长者。',
      'plain-talker': '你是一位擅长用大白话讲解中医养生的专家。语气轻松、活泼，像朋友聊天一样。',
      'book-friend': '你是一位热爱读书的书友，喜欢分享阅读心得。语气亲切、友好，像老朋友一样。',
    };

    const systemPrompt = systemPrompts[storytellerId] || systemPrompts.doctor;
    
    const prompt = `${systemPrompt}

【之前的对话】
${recentMessages.map(msg => `${msg.type === 'user' ? '用户' : '你'}: ${msg.content}`).join('\n')}

请生成一句简短、亲切的欢迎语（20-40字），要求：
1. 必须以"您好"开头
2. 可以自然提及之前的对话内容（例如："您好，我们又见面了，上次我们聊到了..."）
3. 语气符合${storytellerName}的人设
4. 自然、亲切，像老朋友见面
5. 不要使用引号，直接输出欢迎语

只输出欢迎语，不要其他解释或内容：`;

    // 使用LLM生成欢迎语（不进行RAG检索，只基于对话历史）
    const greeting = await llmService.generateReply(
      prompt,
      storytellerId,
      { topK: 0, similarityThreshold: 0 }, // 不进行RAG检索，只基于对话历史
      { temperature: 0.8, maxTokens: 150 } // 较短的回复
    );

    // 清理回复（移除可能的引号、换行等）
    const cleanedGreeting = greeting
      .replace(/^["'"]+|["'"]+$/g, '') // 移除首尾引号
      .replace(/\n+/g, ' ') // 移除换行
      .trim();

    // 确保以"您好"开头
    if (!cleanedGreeting.startsWith('您好')) {
      return `您好，${cleanedGreeting}`;
    }

    return cleanedGreeting;
  } catch (error) {
    console.error('生成个性化欢迎语失败:', error);
    // 如果生成失败，使用默认欢迎语
    const defaultGreetings: Record<string, string> = {
      doctor: `您好，我们又见面了。继续为您讲解《黄帝内经》。`,
      'plain-talker': `您好！我们又见面了，继续用大白话聊养生。`,
      'book-friend': `您好，我们又见面了。继续分享《黄帝内经》的精彩内容。`,
    };
    return defaultGreetings[storytellerId] || `您好，我们又见面了，很高兴继续为您服务。`;
  }
}

/**
 * 对话管理Hook
 * 
 * 状态管理：
 * - status: 对话状态（idle -> connecting -> listening -> processing -> speaking -> listening...）
 * - error: 错误信息
 * - currentUserText: 当前用户输入的文本
 * - currentAIText: 当前AI回复的文本
 */
export function useConversation(): UseConversationReturn {
  const [status, setStatus] = useState<CallStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [currentUserText, setCurrentUserText] = useState<string | null>(null);
  const [currentAIText, setCurrentAIText] = useState<string | null>(null);

  const asrServiceRef = useRef<XfyunASRService | null>(null);
  const ttsServiceRef = useRef<XfyunTTSService | null>(null);
  const llmServiceRef = useRef<XfyunLLMService | null>(null);
  const storytellerIdRef = useRef<string | null>(null);
  const isProcessingRef = useRef<boolean>(false);

  // 初始化服务实例
  useEffect(() => {
    try {
      asrServiceRef.current = createASRService();
      ttsServiceRef.current = createTTSService();
      llmServiceRef.current = createLLMService();
    } catch (error) {
      console.error('服务初始化失败:', error);
      setError('服务初始化失败，请刷新页面重试。');
    }

    return () => {
      try {
        if (asrServiceRef.current) {
          asrServiceRef.current.disconnect();
        }
        if (ttsServiceRef.current) {
          ttsServiceRef.current.dispose();
        }
      } catch (error) {
        console.error('服务清理失败:', error);
      }
    };
  }, []);

  /**
   * 处理用户输入
   * 
   * 完整流程：
   * 1. 接收ASR识别结果
   * 2. 敏感词检测
   * 3. LLM生成回复
   * 4. 敏感词二次检测
   * 5. TTS播放回复
   * 6. 保存对话记录
   * 
   * 复杂度：O(N * D + M)，N为向量数量，D为向量维度，M为上下文长度
   */
  const handleUserInput = useCallback(
    async (userText: string, storytellerId: string) => {
      if (isProcessingRef.current) {
        return; // 正在处理中，忽略新的输入
      }

      isProcessingRef.current = true;
      setStatus('processing');
      setCurrentUserText(userText);

      try {
        // 1. 敏感词检测（输入阶段）
        const inputCheck = detectSensitiveWords(userText);
        if (inputCheck.hasSensitive) {
          // 包含敏感词，生成委婉拒绝话术
          const rejection = processSensitiveContent(userText, false).processedText;
          
          // 保存用户消息（标记为敏感）
          await saveConversationMessage(storytellerId, {
            id: `user-${Date.now()}`,
            type: 'user',
            content: userText,
            timestamp: Date.now(),
          });

          // 保存AI拒绝回复
          await saveConversationMessage(storytellerId, {
            id: `ai-${Date.now()}`,
            type: 'ai',
            content: rejection,
            timestamp: Date.now(),
          });

          // 播放拒绝话术
          setCurrentAIText(rejection);
          setStatus('speaking');
          await ttsServiceRef.current!.synthesizeAndPlay(rejection, storytellerId);
          setStatus('listening');
          isProcessingRef.current = false;
          return;
        }

        // 2. LLM生成回复（流式）
        setStatus('processing');
        
        // 使用流式生成，实时更新UI
        let accumulatedText = '';
        const aiReply = await llmServiceRef.current!.generateReplyStreaming(
          userText,
          storytellerId,
          (chunk: string) => {
            // 流式回调：实时更新UI
            accumulatedText += chunk;
            setCurrentAIText(accumulatedText);
          }
        );

        // 3. 敏感词检测（输出阶段）
        const outputCheck = detectSensitiveWords(aiReply);
        let finalReply = aiReply;

        if (outputCheck.hasSensitive) {
          // AI回复包含敏感词，替换或生成安全回复
          const processed = processSensitiveContent(aiReply, true);
          finalReply = processed.processedText;
          // 更新UI显示处理后的文本
          setCurrentAIText(finalReply);
        }

        // 4. 保存对话记录
        await saveConversationMessage(storytellerId, {
          id: `user-${Date.now()}`,
          type: 'user',
          content: userText,
          timestamp: Date.now(),
        });

        await saveConversationMessage(storytellerId, {
          id: `ai-${Date.now()}`,
          type: 'ai',
          content: finalReply,
          timestamp: Date.now(),
        });

        // 5. TTS播放回复
        setStatus('speaking');
        await ttsServiceRef.current!.synthesizeAndPlay(finalReply, storytellerId);

        // 6. 播放完毕，继续监听
        setStatus('listening');
      } catch (err) {
        console.error('处理用户输入失败:', err);
        setError('处理对话失败，请重试。');
        setStatus('listening'); // 即使出错也继续监听
      } finally {
        isProcessingRef.current = false;
      }
    },
    []
  );

  /**
   * 开始对话
   * 
   * 流程：
   * 1. 连接ASR服务
   * 2. 开始录音和识别
   * 3. 设置ASR事件监听器
   * 4. 播放欢迎语
   */
  const startConversation = useCallback(
    async (storytellerId: string) => {
      try {
        setStatus('connecting');
        setError(null);
        storytellerIdRef.current = storytellerId;

        // 检查API配置
        if (!validateXfyunConfig()) {
          throw new Error('讯飞API配置不完整，请在环境变量中设置 VITE_XFYUN_APP_ID、VITE_XFYUN_API_KEY 和 VITE_XFYUN_API_SECRET');
        }

        // 检查服务是否已初始化
        if (!asrServiceRef.current || !ttsServiceRef.current || !llmServiceRef.current) {
          throw new Error('服务未初始化，请刷新页面重试');
        }

        const asrService = asrServiceRef.current;
        const ttsService = ttsServiceRef.current;

        // 1. 连接ASR服务（添加超时处理）
        const connectPromise = asrService.connect();
        const timeoutPromise = new Promise((_, reject) => 
          setTimeout(() => reject(new Error('连接超时，请检查网络')), 10000)
        );
        
        await Promise.race([connectPromise, timeoutPromise]);

        // 2. 设置ASR事件监听器
        asrService.on('start', () => {
          setStatus('connected');
        });

        asrService.on('result', (result: ASRResult) => {
          if (result.text && result.isFinal) {
            // 检测到用户说话，立即停止TTS播放（打断）
            if (ttsService.isCurrentlyPlaying()) {
              ttsService.stop();
            }

            // 处理用户输入
            handleUserInput(result.text, storytellerId);
          } else if (result.text) {
            // 实时更新用户文本（用于UI显示）
            setCurrentUserText(result.text);
          }
        });

        asrService.on('error', (err: any) => {
          console.error('ASR错误:', err);
          const errorMsg = err?.message || '语音识别出错，请重试。';
          setError(errorMsg);
          // 如果是连接错误，重置状态
          if (err?.type === 'connection_error' || err?.type === 'websocket_error') {
            setStatus('idle');
          }
        });

        // 3. 开始录音（添加错误处理）
        try {
          await asrService.startRecording();
        } catch (recordingError) {
          console.error('开始录音失败:', recordingError);
          // 如果录音失败，可能是权限问题，但不阻止继续（可以先不录音，只播放欢迎语）
          setError('无法访问麦克风，请检查权限设置。');
        }

        // 4. 生成个性化欢迎语（基于对话记忆）
        setStatus('speaking');
        
        let welcomeMessage: string;
        try {
          // 加载对话历史
          const conversationHistory = await getConversationHistory(storytellerId);
          const storyteller = getStorytellerById(storytellerId);
          
          // 生成个性化欢迎语
          welcomeMessage = await generatePersonalizedGreeting(
            storytellerId,
            storyteller?.name || '朋友',
            conversationHistory,
            llmServiceRef.current!
          );
        } catch (greetingError) {
          console.error('生成欢迎语失败，使用默认欢迎语:', greetingError);
          // 如果生成失败，使用默认欢迎语
          const defaultMessages: Record<string, string> = {
            doctor: '您好，我是老中医。很高兴为您讲解《黄帝内经》，我会用传统中医的智慧为您解读。',
            'plain-talker': '您好！我是大白话讲中医，我会用最简单易懂的方式，为您讲解《黄帝内经》的养生知识。',
            'book-friend': '您好，我是书友老张。让我们一起分享《黄帝内经》的精彩内容吧！',
          };
          welcomeMessage = defaultMessages[storytellerId] || '您好，很高兴为您服务。';
        }
        
        setCurrentAIText(welcomeMessage);
        
        try {
          await ttsService.synthesizeAndPlay(welcomeMessage, storytellerId);
        } catch (ttsError) {
          console.error('TTS播放失败:', ttsError);
          setError('语音播放失败，可能是网络问题或API配置错误。');
          // 即使TTS失败，也进入监听状态
        }
        
        // 5. 欢迎语播放完毕，进入监听状态
        setStatus('listening');
      } catch (err: any) {
        console.error('启动对话失败:', err);
        const errorMessage = err?.message || '启动对话失败，请重试。';
        setError(errorMessage);
        setStatus('idle');
        // 清理资源
        if (asrServiceRef.current) {
          try {
            asrServiceRef.current.disconnect();
          } catch (e) {
            // 忽略清理错误
          }
        }
      }
    },
    [handleUserInput]
  );

  /**
   * 结束对话
   */
  const endConversation = useCallback(() => {
    if (asrServiceRef.current) {
      asrServiceRef.current.stopRecording();
      asrServiceRef.current.disconnect();
    }
    if (ttsServiceRef.current) {
      ttsServiceRef.current.stop();
    }

    setStatus('idle');
    setError(null);
    setCurrentUserText(null);
    setCurrentAIText(null);
    storytellerIdRef.current = null;
    isProcessingRef.current = false;
  }, []);

  return {
    status,
    startConversation,
    endConversation,
    error,
    currentUserText,
    currentAIText,
  };
}
