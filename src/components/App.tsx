/**
 * 主应用组件
 * 
 * 职责：组合所有子组件，管理全局状态
 * 设计原则：Smart Component - 包含业务逻辑和状态管理
 * 
 * 架构分层：
 * - UI层：StorytellerCard, CallScreen（Dumb Components）
 * - 逻辑层：useConversation（Custom Hooks）
 * - 数据层：STORYTELLERS（静态数据）
 */

import React, { useCallback, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { StorytellerCard } from './StorytellerCard';
import { CallScreen } from './CallScreen';
import { useConversation } from '../hooks/useConversation';
import { STORYTELLERS, getStorytellerById } from '../data/storytellers';
import './App.css';

/**
 * 主应用组件
 * 
 * 状态管理流程：
 * 1. 用户点击讲书人卡片 -> handleStorytellerClick -> 直接开始通话
 * 2. 通话中显示CallScreen界面，点击挂断按钮结束通话
 * 
 * 性能优化：
 * - 使用useCallback缓存事件处理函数，避免子组件不必要的重渲染
 * - 使用Framer Motion的staggerChildren实现卡片依次出现动画
 */
export default function App() {
  const { status, startConversation, endConversation, error } = useConversation();
  const [currentStorytellerId, setCurrentStorytellerId] = useState<string | null>(null);

  // 判断是否显示通话界面
  const isInCall = status !== 'idle';
  
  // 获取当前通话的讲书人信息
  const currentStoryteller = useMemo(() => {
    return currentStorytellerId ? getStorytellerById(currentStorytellerId) : null;
  }, [currentStorytellerId]);

  /**
   * 处理讲书人卡片点击
   * 修改：点击卡片直接拨打，不需要单独的选择和拨号按钮
   * 防御性编程：如果正在通话中，先结束通话再开始新的通话
   */
  const handleStorytellerClick = useCallback(
    async (id: string) => {
      // 如果正在通话中，先结束
      if (status !== 'idle') {
        endConversation();
        // 等待一下，确保资源清理完成
        await new Promise(resolve => setTimeout(resolve, 300));
      }
      
      // 设置当前讲书人ID
      setCurrentStorytellerId(id);
      
      // 直接开始通话
      try {
        await startConversation(id);
      } catch (error) {
        console.error('开始通话失败:', error);
        setCurrentStorytellerId(null);
        // 错误会在useConversation中设置
      }
    },
    [status, endConversation, startConversation]
  );

  /**
   * 处理挂断按钮点击
   */
  const handleHangUp = useCallback(() => {
    endConversation();
    setCurrentStorytellerId(null);
  }, [endConversation]);

  // 调试信息
  console.log('App渲染:', { isInCall, currentStoryteller, status, currentStorytellerId });

  return (
    <div className="app">
      <AnimatePresence mode="wait">
        {isInCall && currentStoryteller ? (
          // 通话界面
          <CallScreen
            key="call-screen"
            storyteller={currentStoryteller}
            status={status}
            onHangUp={handleHangUp}
          />
        ) : (
          // 主界面
          <motion.div
            key="main-screen"
            className="app__container"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3 }}
          >
            {/* 标题区域 */}
            <motion.div
              className="app__header"
              initial={{ opacity: 0, y: -20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5 }}
            >
              <h1 className="app__title">老人伴读</h1>
              <h2 className="app__subtitle">我的伴读伙伴({STORYTELLERS.length}位)</h2>
            </motion.div>

        {/* 讲书人卡片区域 */}
        <motion.div
          className="app__storytellers"
          initial="hidden"
          animate="visible"
          variants={{
            visible: {
              transition: {
                staggerChildren: 0.1, // 卡片依次出现，间隔0.1秒
              },
            },
          }}
        >
          {STORYTELLERS.map((storyteller) => (
            <motion.div
              key={storyteller.id}
              variants={{
                hidden: { opacity: 0, y: 20 },
                visible: { opacity: 1, y: 0 },
              }}
            >
              <StorytellerCard
                storyteller={storyteller}
                isSelected={false}
                onClick={() => handleStorytellerClick(storyteller.id)}
              />
            </motion.div>
          ))}
        </motion.div>

        {/* 错误提示 */}
        {error && (
          <motion.div
            className="app__error"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
          >
            {error}
          </motion.div>
        )}

            {/* 状态提示 */}
            {status !== 'idle' && (
              <motion.div
                className="app__status"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
              >
                {status === 'connecting' && '正在连接...'}
                {status === 'connected' && '已连接'}
                {status === 'speaking' && '正在通话中...'}
                {status === 'ended' && '通话已结束'}
              </motion.div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
