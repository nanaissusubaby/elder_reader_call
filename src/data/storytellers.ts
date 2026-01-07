/**
 * AI讲书人数据源
 * 根据界面设计，包含3位讲书人：老中医、大白话讲养生、书友老张
 */

import type { Storyteller } from '../types';

/**
 * 讲书人列表
 * 设计权衡：使用数组而非Map，便于顺序展示和索引访问
 * 复杂度：O(1) 查找（通过id查找，但数组长度固定为3，实际性能无差异）
 * 
 * 根据图1界面设计更新：
 * - "老中医" - 专业调理, 健康咨询
 * - "大白话讲中医" - 通俗易懂聊养生
 * - "书友老张" - 在线陪读, 闲聊解闷
 */
export const STORYTELLERS: Storyteller[] = [
  {
    id: 'doctor',
    name: '老中医',
    description: '专业调理, 健康咨询',
    avatar: '👨‍⚕️',
    voiceProfile: '温和、沉稳的老年男性声音',
  },
  {
    id: 'plain-talker',
    name: '大白话讲中医',
    description: '通俗易懂聊养生',
    avatar: '💬',
    voiceProfile: '年轻、活泼的男性声音',
  },
  {
    id: 'book-friend',
    name: '书友老张',
    description: '在线陪读, 闲聊解闷',
    avatar: '👨',
    voiceProfile: '亲切、友好的中年男性声音',
  },
];

/**
 * 根据ID查找讲书人
 * 时间复杂度：O(N)，但N=3，实际为O(1)
 * 空间复杂度：O(1)
 */
export function getStorytellerById(id: string): Storyteller | undefined {
  return STORYTELLERS.find((s) => s.id === id);
}
