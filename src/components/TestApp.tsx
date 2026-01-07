/**
 * 测试组件 - 用于诊断问题
 */

import React from 'react';

export function TestApp() {
  return (
    <div style={{ padding: '20px', textAlign: 'center' }}>
      <h1>测试页面</h1>
      <p>如果你能看到这个，说明React基本渲染正常</p>
      <p>时间: {new Date().toLocaleString()}</p>
    </div>
  );
}
