/**
 * 电话按钮组件
 * 
 * 职责：展示大尺寸电话按钮，处理点击事件
 * 设计原则：Dumb Component - 仅负责UI渲染和事件透传
 * 
 * 性能优化：
 * - 使用memo避免不必要的重渲染
 * - 动画使用transform属性（GPU加速）
 */

import React, { memo } from 'react';
import { motion } from 'framer-motion';
import type { CallStatus } from '../types';
import './CallButton.css';

interface CallButtonProps {
  isEnabled: boolean;
  status: CallStatus;
  onClick: () => void;
}

/**
 * 电话按钮组件
 * 
 * 动画设计：
 * - 启用状态：绿色背景，可点击
 * - 禁用状态：灰色背景，不可点击
 * - 通话中：脉冲动画效果
 * - 点击反馈：缩放动画
 * 
 * 性能考量：
 * - 使用Framer Motion的transform属性，避免触发Layout重排
 * - 脉冲动画使用opacity和scale，都是GPU加速属性
 */
export const CallButton = memo<CallButtonProps>(({ isEnabled, status, onClick }) => {
  const isCalling = status === 'connecting' || status === 'speaking' || status === 'connected';

  return (
    <motion.button
      className={`call-button ${!isEnabled ? 'call-button--disabled' : ''} ${
        isCalling ? 'call-button--calling' : ''
      }`}
      onClick={onClick}
      disabled={!isEnabled}
      whileTap={isEnabled ? { scale: 0.95 } : {}}
      animate={
        isCalling
          ? {
              scale: [1, 1.05, 1],
              boxShadow: [
                '0 0 0 0 rgba(76, 175, 80, 0.4)',
                '0 0 0 20px rgba(76, 175, 80, 0)',
                '0 0 0 0 rgba(76, 175, 80, 0)',
              ],
            }
          : {}
      }
      transition={
        isCalling
          ? {
              duration: 1.5,
              repeat: Infinity,
              ease: 'easeInOut',
            }
          : {
              type: 'spring',
              stiffness: 400,
              damping: 17,
            }
      }
      initial={{ opacity: 0, scale: 0.8 }}
      whileInView={{ opacity: 1, scale: 1 }}
      viewport={{ once: true }}
      aria-label={isCalling ? '通话中' : '开始通话'}
    >
      <div className="call-button__icon">📞</div>
      <div className="call-button__text">给它打电话</div>
    </motion.button>
  );
});

CallButton.displayName = 'CallButton';
