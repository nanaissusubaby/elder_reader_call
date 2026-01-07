# 老人伴读界面 - AI语音通话应用

专为老年用户设计的AI伴读应用，提供简洁直观的界面和语音通话功能。

## 功能特性

- ✅ **AI讲书人选择** - 3位不同风格的讲书人（老中医、大白话讲养生、书友老张）
- ✅ **语音通话** - 基于Web Speech API的语音合成（TTS）
- ✅ **大字体设计** - 针对老人用户优化的UI，高对比度、大按钮
- ✅ **流畅动画** - 使用Framer Motion实现的优雅交互动画
- ✅ **类型安全** - 完整的TypeScript类型定义
- ✅ **响应式布局** - 适配移动端和桌面端

## 技术栈

- **React 18** - UI框架
- **TypeScript** - 类型安全
- **Vite** - 构建工具
- **Framer Motion** - 动画库
- **Web Speech API** - 语音合成

## 项目结构

```
src/
  components/          # UI组件（Dumb Components）
    App.tsx           # 主应用组件
    StorytellerCard.tsx  # 讲书人卡片
    CallButton.tsx    # 电话按钮
  hooks/              # 自定义Hooks（业务逻辑）
    useStorytellerSelection.ts  # 讲书人选择逻辑
    useVoiceCall.ts   # 语音通话逻辑
  data/               # 数据层
    storytellers.ts   # 讲书人数据
  types/              # 类型定义
    index.ts
```

## 安装与运行

```bash
# 安装依赖
npm install

# 配置环境变量（必需！）
# 复制 .env.example 为 .env，并填写你的讯飞 API 密钥
cp .env.example .env
# 然后编辑 .env 文件，填写你的 API 密钥

# 启动开发服务器
npm run dev

# 构建生产版本
npm run build

# 类型检查
npm run type-check
```

## 环境变量配置

### 必需配置

在项目根目录创建 `.env` 文件（参考 `.env.example`），填写以下配置：

```env
VITE_XFYUN_APP_ID=your_app_id_here
VITE_XFYUN_API_KEY=your_api_key_here
VITE_XFYUN_API_SECRET=your_api_secret_here
```

### 如何获取 API 密钥

1. 访问 [讯飞开放平台](https://www.xfyun.cn/)
2. 注册/登录账号
3. 创建应用，获取 `APPID`、`APIKey`、`APISecret`
4. 确保你的应用已开通以下服务：
   - **语音识别（ASR）** - 多方言版本
   - **语音合成（TTS）** - 标准版或在线版
   - **星火大模型（Spark）** - WebSocket 版本

### 可选配置

```env
# WebSocket LLM 地址（默认：wss://spark-api.xf-yun.com/v1.1/chat）
VITE_XFYUN_LLM_URL=wss://spark-api.xf-yun.com/v1.1/chat

# 是否使用 WebSocket LLM（默认：true）
VITE_USE_WEBSOCKET_LLM=true
```

## 故障排查

### WebSocket 连接异常关闭 (1006)

如果遇到 `连接异常关闭 (1006)` 错误，请按以下步骤排查：

#### 1. 检查 API 配置

打开浏览器控制台（F12），查看是否有配置诊断信息。常见问题：

- ❌ **API 密钥未设置**：检查 `.env` 文件是否存在且配置正确
- ❌ **API 密钥格式错误**：确保没有多余的空格或引号
- ❌ **API 密钥长度异常**：通常 APPID >= 10 字符，API Key/Secret >= 20 字符

#### 2. 验证 API 密钥

- 登录 [讯飞开放平台控制台](https://console.xfyun.cn/)
- 检查应用状态是否为"已开通"
- 确认已开通 **Spark 大模型** 服务
- 检查 API 密钥是否已启用

#### 3. 检查网络连接

- 确保网络连接正常
- 检查防火墙是否阻止了 WebSocket 连接
- 尝试使用其他网络环境测试

#### 4. 检查服务状态

- 访问 [讯飞服务状态页面](https://www.xfyun.cn/service-status) 查看服务是否正常
- 如果服务异常，请稍后重试

#### 5. 查看详细日志

打开浏览器控制台（F12），查看 Console 标签页中的详细错误信息：

- 配置诊断信息
- WebSocket 连接状态
- 鉴权 URL 生成信息
- 错误代码和原因

#### 6. 常见错误代码

- **1006**：连接异常关闭（通常是 API 密钥错误或网络问题）
- **1002**：协议错误（可能是鉴权 URL 格式错误）
- **1008**：策略违规（可能是 API 密钥权限不足）

### 其他问题

如果问题仍然存在，请：

1. 检查浏览器控制台的完整错误信息
2. 确认 `.env` 文件已正确配置且已重启开发服务器
3. 尝试清除浏览器缓存
4. 检查讯飞开放平台的服务状态

## 使用说明

1. **选择讲书人**：点击上方任意一位AI讲书人卡片
2. **开始通话**：选择讲书人后，点击中间的绿色电话按钮
3. **结束通话**：通话中再次点击电话按钮即可结束

## 浏览器兼容性

- ✅ Chrome/Edge（推荐）
- ✅ Safari
- ⚠️ Firefox（部分支持）
- ❌ 不支持语音功能的浏览器会显示错误提示

## 设计原则

- **关注点分离**：UI组件与业务逻辑完全分离
- **性能优化**：使用memo、useCallback避免不必要的重渲染
- **无障碍访问**：支持键盘导航和屏幕阅读器
- **防御性编程**：完善的错误处理和边界情况处理

## 后续优化方向

- [ ] 接入专业语音服务（Azure Speech、Google Cloud TTS）
- [ ] 实现语音识别（STT）支持双向对话
- [ ] 添加更多讲书人角色
- [ ] 实现通话历史记录
- [ ] 添加音量、语速调节功能
