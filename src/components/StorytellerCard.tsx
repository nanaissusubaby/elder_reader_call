/**
 * AI讲书人卡片组件
 * 
 * 职责：展示单个讲书人信息，处理点击选择事件
 * 设计原则：Dumb Component - 仅负责渲染和事件透传，不包含业务逻辑
 * 
 * 性能优化：
 * - 使用React.memo避免不必要的重渲染
 * - 点击事件使用useCallback优化（由父组件传入）
 */

import React, { memo } from 'react';
import { motion } from 'framer-motion';
import type { Storyteller } from '../types';
import './StorytellerCard.css';

interface StorytellerCardProps {
  storyteller: Storyteller;
  isSelected: boolean;
  onClick: () => void;
}

/**
 * 讲书人卡片组件
 * 
 * 动画设计：
 * - 选中状态：缩放 + 边框高亮
 * - 点击反馈：轻微缩放动画
 * - 使用Framer Motion的transform属性，避免触发Layout重排（性能优化）
 */
export const StorytellerCard = memo<StorytellerCardProps>(
  ({ storyteller, isSelected, onClick }) => {
    return (
      <motion.div
        className={`storyteller-card ${isSelected ? 'storyteller-card--selected' : ''}`}
        onClick={onClick}
        whileTap={{ scale: 0.95 }} // 点击反馈动画
        whileHover={{ scale: 1.05 }} // 悬停动画
        initial={{ opacity: 0, y: 20 }}
        animate={{
          opacity: 1,
          y: 0,
          scale: isSelected ? 1.1 : 1, // 选中时放大
        }}
        transition={{
          type: 'spring',
          stiffness: 300,
          damping: 20,
        }}
        role="button"
        aria-label={`选择${storyteller.name}`}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onClick();
          }
        }}
      >
        <div className="storyteller-card__avatar">{storyteller.avatar}</div>
        <div className="storyteller-card__content">
          <div className="storyteller-card__name">{storyteller.name}</div>
          <div className="storyteller-card__description">{storyteller.description}</div>
        </div>
        <div className="storyteller-card__call-icon">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"></path>
          </svg>
        </div>
      </motion.div>
    );
  }
);

StorytellerCard.displayName = 'StorytellerCard';
