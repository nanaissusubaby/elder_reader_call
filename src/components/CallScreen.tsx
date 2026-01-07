/**
 * 通话界面组件
 * 
 * 职责：展示通话中的界面（图2设计）
 * 设计原则：Dumb Component - 仅负责UI渲染和事件透传
 * 
 * 界面元素：
 * - 人物头像（大尺寸，居中）
 * - 人物名称（"老中医"等）
 * - "通话中"状态提示
 * - 红色挂断按钮（底部）
 * 
 * 性能优化：
 * - 使用Framer Motion实现平滑过渡动画
 * - 使用transform属性，避免触发Layout重排
 */

import React, { memo } from 'react';
import { motion } from 'framer-motion';
import type { Storyteller, CallStatus } from '../types';
import './CallScreen.css';

interface CallScreenProps {
  storyteller: Storyteller;
  status: CallStatus;
  onHangUp: () => void;
}

/**
 * 通话界面组件
 * 
 * 动画设计：
 * - 进入动画：淡入 + 缩放
 * - 头像脉冲动画：表示通话中
 * - 挂断按钮：点击反馈动画
 */
export const CallScreen = memo<CallScreenProps>(({ storyteller, status, onHangUp }) => {
  const isCalling = status === 'connecting' || status === 'connected' || status === 'speaking' || status === 'listening';

  return (
    <motion.div
      className="call-screen"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.3 }}
    >
      <div className="call-screen__container">
        {/* 人物名称 */}
        <motion.h1
          className="call-screen__name"
          initial={{ y: -20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.1 }}
        >
          {storyteller.name}
        </motion.h1>

        {/* 通话状态 */}
        <motion.div
          className="call-screen__status"
          initial={{ y: -10, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.2 }}
        >
          {status === 'connecting' && '正在连接...'}
          {status === 'connected' && '通话中'}
          {status === 'speaking' && '通话中'}
          {status === 'listening' && '正在聆听...'}
        </motion.div>

        {/* 人物头像 */}
        <motion.div
          className="call-screen__avatar-wrapper"
          initial={{ scale: 0.8, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ delay: 0.3, type: 'spring', stiffness: 200, damping: 20 }}
        >
          <motion.div
            className="call-screen__avatar"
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
            transition={{
              duration: 2,
              repeat: Infinity,
              ease: 'easeInOut',
            }}
          >
            {storyteller.avatar}
          </motion.div>
        </motion.div>

        {/* 挂断按钮 */}
        <motion.button
          className="call-screen__hang-up"
          onClick={onHangUp}
          whileTap={{ scale: 0.95 }}
          initial={{ y: 20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.4 }}
          aria-label="挂断"
        >
          <svg
            className="call-screen__hang-up-icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <line x1="18" y1="6" x2="6" y2="18"></line>
            <line x1="6" y1="6" x2="18" y2="18"></line>
          </svg>
          <span className="call-screen__hang-up-text">挂断</span>
        </motion.button>
      </div>
    </motion.div>
  );
});

CallScreen.displayName = 'CallScreen';
