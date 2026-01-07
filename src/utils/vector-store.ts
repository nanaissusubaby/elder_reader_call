/**
 * 向量存储和检索模块
 * 
 * 设计权衡：
 * - 前端应用限制：不能使用大型向量数据库
 * - 方案选择：
 *   1. 使用 @xenova/transformers 的本地embedding模型（推荐）
 *   2. 或使用简单的TF-IDF + 余弦相似度（轻量级备选）
 * - 存储到IndexedDB，支持快速检索
 * 
 * 性能考量：
 * - Embedding计算是CPU密集型，考虑使用Web Worker
 * - 向量检索使用余弦相似度，O(N)复杂度（N为向量数量）
 * - 使用IndexedDB批量存储，减少I/O操作
 * 
 * 复杂度分析：
 * - 向量化：O(N * D)，N为文本块数，D为embedding维度
 * - 检索：O(N * D)，需要计算所有向量的相似度
 */

import { pipeline, Pipeline } from '@xenova/transformers';
import type { PDFChunk, VectorizedChunk, VectorSearchResult, RAGConfig } from '../types';

/**
 * IndexedDB数据库配置
 */
const DB_NAME = 'pdf-vector-store';
const DB_VERSION = 1;
const STORE_NAME = 'vectors';

/**
 * Embedding模型配置
 * 使用轻量级模型，平衡性能和精度
 */
const EMBEDDING_MODEL = 'Xenova/all-MiniLM-L6-v2'; // 384维向量，适合前端

/**
 * Embedding pipeline缓存
 * 性能优化：避免重复加载模型
 */
let embeddingPipeline: Pipeline | null = null;

/**
 * 初始化Embedding模型
 * 
 * 性能瓶颈：
 * - 首次加载模型需要下载（~20MB），可能较慢
 * - 建议在应用启动时预加载
 * 
 * 复杂度：O(1)（模型加载是异步的）
 */
async function initEmbeddingModel(): Promise<Pipeline> {
  if (embeddingPipeline) {
    return embeddingPipeline;
  }

  try {
    embeddingPipeline = await pipeline('feature-extraction', EMBEDDING_MODEL);
    return embeddingPipeline;
  } catch (error) {
    console.error('Embedding模型加载失败:', error);
    throw new Error('无法加载向量化模型，请检查网络连接');
  }
}

/**
 * 将文本向量化
 * 
 * 算法：使用Transformer模型生成文本embedding
 * 
 * 复杂度：O(N * D)，N为文本长度，D为模型维度
 * 
 * @param text 待向量化的文本
 * @returns 向量数组（384维）
 */
export async function embedText(text: string): Promise<number[]> {
  const model = await initEmbeddingModel();
  
  // 限制文本长度（模型有最大长度限制，通常512 tokens）
  const maxLength = 500; // 字符数，保守估计
  const truncatedText = text.length > maxLength 
    ? text.slice(0, maxLength) 
    : text;

  const output = await model(truncatedText, { pooling: 'mean', normalize: true });
  
  // 转换为普通数组
  return Array.from(output.data);
}

/**
 * 批量向量化文本
 * 
 * 性能优化：可以并行处理多个文本
 * 
 * @param texts 文本数组
 * @returns 向量数组
 */
export async function embedTexts(texts: string[]): Promise<number[][]> {
  // 并行处理（但限制并发数，避免内存溢出）
  const batchSize = 5; // 每批处理5个
  const results: number[][] = [];

  for (let i = 0; i < texts.length; i += batchSize) {
    const batch = texts.slice(i, i + batchSize);
    const batchResults = await Promise.all(batch.map(text => embedText(text)));
    results.push(...batchResults);
  }

  return results;
}

/**
 * 计算余弦相似度
 * 
 * 公式：cos(θ) = (A · B) / (||A|| * ||B||)
 * 
 * 复杂度：O(D)，D为向量维度
 * 
 * @param vec1 向量1
 * @param vec2 向量2
 * @returns 相似度分数（0-1）
 */
export function cosineSimilarity(vec1: number[], vec2: number[]): number {
  if (vec1.length !== vec2.length) {
    throw new Error('向量维度不匹配');
  }

  let dotProduct = 0;
  let norm1 = 0;
  let norm2 = 0;

  for (let i = 0; i < vec1.length; i++) {
    dotProduct += vec1[i] * vec2[i];
    norm1 += vec1[i] * vec1[i];
    norm2 += vec2[i] * vec2[i];
  }

  const denominator = Math.sqrt(norm1) * Math.sqrt(norm2);
  if (denominator === 0) {
    return 0;
  }

  return dotProduct / denominator;
}

/**
 * 打开IndexedDB数据库
 * 
 * @returns Promise<IDBDatabase>
 */
function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('pageNumber', 'pageNumber', { unique: false });
      }
    };
  });
}

/**
 * 保存向量化块到IndexedDB
 * 
 * @param chunks 向量化块数组
 */
export async function saveVectors(chunks: VectorizedChunk[]): Promise<void> {
  const db = await openDatabase();
  const transaction = db.transaction([STORE_NAME], 'readwrite');
  const store = transaction.objectStore(STORE_NAME);

  // 批量写入
  const promises = chunks.map(chunk => {
    return new Promise<void>((resolve, reject) => {
      const request = store.put(chunk);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  });

  await Promise.all(promises);
}

/**
 * 从IndexedDB加载所有向量
 * 
 * @returns 向量化块数组
 */
export async function loadAllVectors(): Promise<VectorizedChunk[]> {
  const db = await openDatabase();
  const transaction = db.transaction([STORE_NAME], 'readonly');
  const store = transaction.objectStore(STORE_NAME);

  return new Promise((resolve, reject) => {
    const request = store.getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * 向量检索：查找最相似的Top-K个块
 * 
 * 算法：计算查询向量与所有向量的余弦相似度，排序取Top-K
 * 
 * 复杂度：O(N * D)，N为向量数量，D为向量维度
 * 
 * 性能瓶颈：
 * - 当向量数量很大时（>1000），检索可能较慢
 * - 可以考虑使用近似最近邻算法（如LSH）优化
 * 
 * @param queryText 查询文本
 * @param config 检索配置
 * @returns 检索结果（按相似度排序）
 */
export async function searchVectors(
  queryText: string,
  config: RAGConfig = { topK: 5, similarityThreshold: 0.3 }
): Promise<VectorSearchResult[]> {
  // 1. 向量化查询文本
  const queryVector = await embedText(queryText);

  // 2. 加载所有向量
  const allVectors = await loadAllVectors();

  // 3. 计算相似度
  const results: VectorSearchResult[] = allVectors
    .map(chunk => ({
      chunk: {
        id: chunk.id,
        text: chunk.text,
        pageNumber: chunk.pageNumber,
        chunkIndex: chunk.chunkIndex,
        metadata: chunk.metadata,
      },
      similarity: cosineSimilarity(queryVector, chunk.embedding),
    }))
    .filter(result => result.similarity >= config.similarityThreshold)
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, config.topK);

  return results;
}

/**
 * 批量向量化PDF块并保存
 * 
 * 完整流程：PDF块 → 向量化 → 保存到IndexedDB
 * 
 * @param chunks PDF块数组
 * @returns 向量化块数组
 */
export async function vectorizeAndSave(chunks: PDFChunk[]): Promise<VectorizedChunk[]> {
  // 1. 批量向量化
  const texts = chunks.map(chunk => chunk.text);
  const embeddings = await embedTexts(texts);

  // 2. 构建向量化块
  const vectorizedChunks: VectorizedChunk[] = chunks.map((chunk, index) => ({
    ...chunk,
    embedding: embeddings[index],
  }));

  // 3. 保存到IndexedDB
  await saveVectors(vectorizedChunks);

  return vectorizedChunks;
}

/**
 * 清空向量存储
 * 用于重新处理PDF或清除缓存
 */
export async function clearVectorStore(): Promise<void> {
  const db = await openDatabase();
  const transaction = db.transaction([STORE_NAME], 'readwrite');
  const store = transaction.objectStore(STORE_NAME);

  return new Promise((resolve, reject) => {
    const request = store.clear();
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}
