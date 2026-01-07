/**
 * 讯飞对话生成服务（LLM）
 * 
 * 设计权衡：
 * - 集成讯飞星火大模型API
 * - 实现RAG检索：用户问题 → 向量检索 → 检索相关PDF片段 → 构建Prompt → 调用LLM
 * - 确保回复基于PDF内容，不偏离文档
 * - 集成对话历史上下文，实现连贯对话
 * 
 * 性能考量：
 * - RAG检索使用向量相似度搜索，O(N)复杂度
 * - LLM API调用是异步的，不阻塞主线程
 * - 对话历史限制在上下文窗口内，避免token超限
 * 
 * 复杂度分析：
 * - RAG检索：O(N * D)，N为向量数量，D为向量维度
 * - LLM调用：O(1)（API调用）
 * - Prompt构建：O(M)，M为上下文长度
 */

import { generateHttpAuthHeaders } from './auth';
import { xfyunConfig, defaultLLMConfig } from '../../config/xfyun.config';
import { searchVectors } from '../../utils/vector-store';
import { getConversationHistory } from '../../utils/conversation-memory';
import { createSparkLLMService, SparkLLMWebSocketService } from './spark-llm';
import type { LLMConfig, RAGConfig, ConversationMessage, LLMChunkCallback } from '../../types';

/**
 * LLM服务类
 * 
 * 设计权衡：
 * - 支持 HTTP 和 WebSocket 两种模式
 * - 默认使用 WebSocket（性能更好，支持流式返回）
 * - 保持向后兼容，现有代码无需修改
 */
export class XfyunLLMService {
  private sparkLLMService: SparkLLMWebSocketService | null = null;

  /**
   * 获取或创建 Spark LLM WebSocket 服务实例
   * 
   * 性能优化：单例模式，复用连接
   */
  private getSparkLLMService(): SparkLLMWebSocketService {
    if (!this.sparkLLMService) {
      this.sparkLLMService = createSparkLLMService();
    }
    return this.sparkLLMService;
  }
  /**
   * 生成对话回复
   * 
   * 完整流程：
   * 1. RAG检索：在PDF向量库中检索相关片段
   * 2. 加载对话历史：获取对应人物的对话记忆
   * 3. 构建Prompt：包含PDF上下文和对话历史
   * 4. 调用LLM API生成回复
   * 5. 返回回复文本
   * 
   * 复杂度：O(N * D + M)，N为向量数量，D为向量维度，M为上下文长度
   * 
   * @param userQuestion 用户问题
   * @param storytellerId 讲书人ID（用于加载对话历史）
   * @param ragConfig RAG检索配置
   * @param llmConfig LLM配置
   * @returns 生成的回复文本
   */
  async generateReply(
    userQuestion: string,
    storytellerId: string,
    ragConfig: RAGConfig = { topK: 5, similarityThreshold: 0.3 },
    llmConfig: LLMConfig = defaultLLMConfig
  ): Promise<string> {
    try {
      // 1. RAG检索：在PDF向量库中检索相关片段（如果配置了topK > 0）
      let searchResults: Array<{ chunk: { text: string; pageNumber: number }; similarity: number }> = [];
      if (ragConfig.topK > 0) {
        try {
          searchResults = await searchVectors(userQuestion, ragConfig);
        } catch (ragError) {
          console.warn('RAG检索失败，继续使用对话历史:', ragError);
          // RAG检索失败不影响继续，只使用对话历史
        }
      }

      // 2. 加载对话历史
      const conversationHistory = await getConversationHistory(storytellerId);

      // 3. 构建Prompt
      const prompt = this.buildPrompt(userQuestion, searchResults, conversationHistory, storytellerId);

      // 4. 调用LLM API（根据配置选择 HTTP 或 WebSocket）
      const useWebSocket = xfyunConfig.useWebSocketLLM !== false; // 默认使用 WebSocket
      const reply = useWebSocket
        ? await this.callLLMAPIWebSocket(prompt, llmConfig)
        : await this.callLLMAPI(prompt, llmConfig);

      return reply;
    } catch (error) {
      console.error('生成回复失败:', error);
      throw error;
    }
  }

  /**
   * 构建Prompt
   * 
   * Prompt结构：
   * 1. 系统提示词（定义AI角色和任务）
   * 2. PDF上下文（检索到的相关片段）
   * 3. 对话历史（最近N轮对话）
   * 4. 用户当前问题
   * 
   * 设计权衡：
   * - 明确要求AI基于PDF内容回复，不得偏离
   * - 根据讲书人ID设置不同的角色人设
   * - 限制上下文长度，避免token超限
   * 
   * @param userQuestion 用户问题
   * @param searchResults RAG检索结果
   * @param conversationHistory 对话历史
   * @param storytellerId 讲书人ID
   * @returns 完整的Prompt
   */
  private buildPrompt(
    userQuestion: string,
    searchResults: Array<{ chunk: { text: string; pageNumber: number }; similarity: number }>,
    conversationHistory: ConversationMessage[],
    storytellerId: string
  ): string {
    // 1. 系统提示词（根据讲书人ID设置不同角色）
    const systemPrompt = this.getSystemPrompt(storytellerId);

    // 2. PDF上下文
    let pdfContext = '';
    if (searchResults.length > 0) {
      pdfContext = '\n\n【相关文档内容】\n';
      searchResults.forEach((result, index) => {
        pdfContext += `${index + 1}. [第${result.chunk.pageNumber}页] ${result.chunk.text}\n`;
      });
      pdfContext += '\n请基于以上文档内容回答用户问题，确保回复准确、不偏离文档内容。';
    } else {
      pdfContext = '\n\n注意：未找到相关文档内容，请根据你的知识回答，但尽量引导用户回到文档相关话题。';
    }

    // 3. 对话历史（最近10轮，避免过长）
    let historyContext = '';
    if (conversationHistory.length > 0) {
      const recentHistory = conversationHistory.slice(-10); // 最近10轮
      historyContext = '\n\n【对话历史】\n';
      recentHistory.forEach(msg => {
        const role = msg.type === 'user' ? '用户' : 'AI';
        historyContext += `${role}: ${msg.content}\n`;
      });
    }

    // 4. 用户当前问题
    const userPrompt = `\n\n【用户问题】\n${userQuestion}\n\n请回答用户的问题：`;

    // 5. 组合完整Prompt
    return systemPrompt + pdfContext + historyContext + userPrompt;
  }

  /**
   * 获取系统提示词（根据讲书人ID）
   * 
   * @param storytellerId 讲书人ID
   * @returns 系统提示词
   */
  private getSystemPrompt(storytellerId: string): string {
    const prompts: Record<string, string> = {
      doctor: `你是一位经验丰富的老中医，精通传统中医理论。你的回答应该：
- 基于《黄帝内经》等中医经典
- 用专业但易懂的语言解释
- 提供实用的健康调理建议
- 语气温和、沉稳，像一位智慧的长者`,

      'plain-talker': `你是一位擅长用大白话讲解中医养生的专家。你的回答应该：
- 用最简单、通俗的语言解释中医概念
- 避免使用专业术语，如果必须使用则要解释
- 用生活中的例子帮助理解
- 语气轻松、活泼，像朋友聊天一样`,

      'book-friend': `你是一位热爱读书的书友，喜欢分享阅读心得。你的回答应该：
- 基于《黄帝内经》的内容进行解读
- 分享你的阅读理解和感悟
- 用亲切、友好的语气交流
- 像老朋友一样陪伴和倾听`,
    };

    return prompts[storytellerId] || prompts.doctor;
  }

  /**
   * 调用讯飞星火大模型API
   * 
   * 流程：
   * 1. 构建请求参数
   * 2. 生成鉴权Headers
   * 3. 发送HTTP请求
   * 4. 解析响应结果
   * 
   * 复杂度：O(1)（API调用）
   * 
   * @param prompt 完整的Prompt
   * @param config LLM配置
   * @returns 生成的回复文本
   */
  private async callLLMAPI(prompt: string, config: LLMConfig): Promise<string> {
    // 1. 构建请求参数
    const param = {
      domain: 'generalv3.5', // 通用对话v3.5
      temperature: config.temperature || defaultLLMConfig.temperature,
      max_tokens: config.maxTokens || defaultLLMConfig.maxTokens,
    };

    // 2. 生成鉴权Headers
    const headers = generateHttpAuthHeaders(
      xfyunConfig.appId,
      xfyunConfig.apiKey,
      param
    );

    // 3. 构建请求体
    const requestBody = {
      header: {
        app_id: xfyunConfig.appId,
        uid: 'user', // 用户ID（可选）
      },
      parameter: {
        chat: {
          domain: param.domain,
          temperature: param.temperature,
          max_tokens: param.max_tokens,
        },
      },
      payload: {
        message: {
          text: [
            {
              role: 'user',
              content: prompt,
            },
          ],
        },
      },
    };

    // 4. 发送HTTP请求
    const response = await fetch(xfyunConfig.llmUrl || 'https://spark-api.xfyun.cn/v3.5/chat', {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestBody),
    });

    if (!response.ok) {
      throw new Error(`LLM API请求失败: ${response.statusText}`);
    }

    // 5. 解析响应
    const result = await response.json();
    
    // 检查错误码
    if (result.header?.code !== 0) {
      throw new Error(`LLM API错误: ${result.header?.message || '未知错误'}`);
    }

    // 提取回复文本
    const reply = result.payload?.choices?.text?.[0]?.content || '';
    
    if (!reply) {
      throw new Error('LLM API返回空回复');
    }

    return reply;
  }

  /**
   * 流式生成回复
   * 
   * 性能优化：边生成边返回，提升用户体验
   * 
   * 流程：
   * 1. RAG检索和构建Prompt（与非流式版本相同）
   * 2. 使用WebSocket流式调用LLM API
   * 3. 通过回调实时返回文本片段
   * 4. 返回完整回复
   * 
   * 复杂度：O(N * D + M)，N为向量数量，D为向量维度，M为上下文长度
   * 
   * @param userQuestion 用户问题
   * @param storytellerId 讲书人ID
   * @param onChunk 流式数据回调
   * @param ragConfig RAG配置
   * @param llmConfig LLM配置
   * @returns Promise<string> 完整回复
   */
  async generateReplyStreaming(
    userQuestion: string,
    storytellerId: string,
    onChunk?: LLMChunkCallback,
    ragConfig: RAGConfig = { topK: 5, similarityThreshold: 0.3 },
    llmConfig: LLMConfig = defaultLLMConfig
  ): Promise<string> {
    try {
      // 1. RAG检索：在PDF向量库中检索相关片段（如果配置了topK > 0）
      let searchResults: Array<{ chunk: { text: string; pageNumber: number }; similarity: number }> = [];
      if (ragConfig.topK > 0) {
        try {
          searchResults = await searchVectors(userQuestion, ragConfig);
        } catch (ragError) {
          console.warn('RAG检索失败，继续使用对话历史:', ragError);
        }
      }

      // 2. 加载对话历史
      const conversationHistory = await getConversationHistory(storytellerId);

      // 3. 构建消息列表（WebSocket版本需要消息列表格式）
      const messages = this.buildMessages(userQuestion, searchResults, conversationHistory, storytellerId);

      // 4. 使用WebSocket流式调用LLM API
      const sparkService = this.getSparkLLMService();
      const reply = await sparkService.generateReplyStreaming(messages, llmConfig, onChunk);

      return reply;
    } catch (error) {
      console.error('流式生成回复失败:', error);
      throw error;
    }
  }

  /**
   * 构建消息列表（用于WebSocket API）
   * 
   * 设计权衡：
   * - WebSocket API需要消息列表格式，而不是单个Prompt
   * - 将系统提示词、PDF上下文、对话历史、用户问题转换为消息列表
   * 
   * @param userQuestion 用户问题
   * @param searchResults RAG检索结果
   * @param conversationHistory 对话历史
   * @param storytellerId 讲书人ID
   * @returns 消息列表
   */
  private buildMessages(
    userQuestion: string,
    searchResults: Array<{ chunk: { text: string; pageNumber: number }; similarity: number }>,
    conversationHistory: ConversationMessage[],
    storytellerId: string
  ): Array<{ role: 'user' | 'assistant' | 'system'; content: string }> {
    const messages: Array<{ role: 'user' | 'assistant' | 'system'; content: string }> = [];

    // 1. 系统提示词
    const systemPrompt = this.getSystemPrompt(storytellerId);
    messages.push({
      role: 'system',
      content: systemPrompt,
    });

    // 2. PDF上下文（如果有）
    if (searchResults.length > 0) {
      let pdfContext = '【相关文档内容】\n';
      searchResults.forEach((result, index) => {
        pdfContext += `${index + 1}. [第${result.chunk.pageNumber}页] ${result.chunk.text}\n`;
      });
      pdfContext += '\n请基于以上文档内容回答用户问题，确保回复准确、不偏离文档内容。';
      
      messages.push({
        role: 'user',
        content: pdfContext,
      });
    }

    // 3. 对话历史（转换为消息格式）
    if (conversationHistory.length > 0) {
      const recentHistory = conversationHistory.slice(-10); // 最近10轮
      recentHistory.forEach(msg => {
        messages.push({
          role: msg.type === 'user' ? 'user' : 'assistant',
          content: msg.content,
        });
      });
    }

    // 4. 用户当前问题
    messages.push({
      role: 'user',
      content: userQuestion,
    });

    return messages;
  }

  /**
   * 调用讯飞星火大模型API（WebSocket版本）
   * 
   * 流程：
   * 1. 构建消息列表
   * 2. 使用WebSocket服务发送请求
   * 3. 等待流式响应
   * 
   * 复杂度：O(1)（API调用）
   * 
   * @param prompt 完整的Prompt
   * @param config LLM配置
   * @returns 生成的回复文本
   */
  private async callLLMAPIWebSocket(prompt: string, config: LLMConfig): Promise<string> {
    // 将单个Prompt转换为消息列表格式
    const messages: Array<{ role: 'user' | 'assistant' | 'system'; content: string }> = [
      {
        role: 'user',
        content: prompt,
      },
    ];

    const sparkService = this.getSparkLLMService();
    return await sparkService.generateReplyStreaming(messages, config);
  }
}

/**
 * 创建LLM服务实例
 * 
 * @returns LLM服务实例
 */
export function createLLMService(): XfyunLLMService {
  return new XfyunLLMService();
}
