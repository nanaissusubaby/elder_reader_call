/**
 * AI讲书人选择Hook
 * 
 * 职责：管理讲书人的选择状态
 * 关注点分离：UI组件不直接管理选择逻辑，通过Hook封装
 * 
 * 状态管理：
 * - selectedId: 当前选中的讲书人ID（null表示未选择）
 * 
 * 复杂度：O(1) - 所有操作都是简单的状态更新
 */

import { useState, useCallback } from 'react';

interface UseStorytellerSelectionReturn {
  selectedId: string | null;
  selectStoryteller: (id: string) => void;
  clearSelection: () => void;
  isSelected: (id: string) => boolean;
}

export function useStorytellerSelection(): UseStorytellerSelectionReturn {
  const [selectedId, setSelectedId] = useState<string | null>(null);

  /**
   * 选择讲书人
   * 设计：支持切换选择（如果点击已选中的，则取消选择）
   */
  const selectStoryteller = useCallback((id: string) => {
    setSelectedId((prev) => (prev === id ? null : id));
  }, []);

  /**
   * 清除选择
   */
  const clearSelection = useCallback(() => {
    setSelectedId(null);
  }, []);

  /**
   * 检查是否选中
   * 复杂度：O(1)
   */
  const isSelected = useCallback(
    (id: string) => {
      return selectedId === id;
    },
    [selectedId]
  );

  return {
    selectedId,
    selectStoryteller,
    clearSelection,
    isSelected,
  };
}
