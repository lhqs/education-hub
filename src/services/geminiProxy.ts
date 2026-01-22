/**
 * Gemini API 代理服务
 * 直接调用 Gemini API，适用于开发环境
 */

import { logUserAction } from './storageService';

const CURRENT_USER_KEY = 'marvel_education_current_user';

interface GeminiGenerateContentRequest {
  model?: string;
  contents: any;
  config?: {
    systemInstruction?: string;
    tools?: any;
    temperature?: number;
    responseMimeType?: string;
    responseSchema?: any;
    thinkingConfig?: any;
  };
}

interface GeminiResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        text?: string;
      }>;
    };
    groundingMetadata?: {
      groundingChunks?: Array<{
        web?: {
          uri?: string;
          title?: string;
        };
      }>;
    };
  }>;
  text?: string;
}

/**
 * 直接调用 Gemini API（开发环境）
 */
export async function callGeminiAPI(request: GeminiGenerateContentRequest): Promise<GeminiResponse> {
  // 获取 API Key
  const apiKey = import.meta.env.VITE_API_KEY;
  
  if (!apiKey) {
    throw new Error('VITE_API_KEY 未配置。请在 .env 文件中设置 VITE_API_KEY。');
  }

  try {
    // 规范化 contents 格式
    let normalizedContents: any[];
    
    if (typeof request.contents === 'string') {
      normalizedContents = [{
        role: 'user',
        parts: [{ text: request.contents }]
      }];
    } else if (Array.isArray(request.contents)) {
      normalizedContents = request.contents.map((item: any) => {
        if (item.role && item.parts) {
          return item;
        } else if (item.text) {
          return {
            role: 'user',
            parts: [{ text: item.text }]
          };
        } else if (item.parts) {
          return {
            role: 'user',
            parts: item.parts
          };
        } else {
          return {
            role: 'user',
            parts: Array.isArray(item) ? item : [item]
          };
        }
      });
    } else if (request.contents.parts) {
      normalizedContents = [{
        role: 'user',
        parts: request.contents.parts
      }];
    } else {
      normalizedContents = [{
        role: 'user',
        parts: [request.contents]
      }];
    }

    // 构建 Gemini API 请求体
    const requestBody: any = {
      contents: normalizedContents,
    };

    // 处理 systemInstruction
    if (request.config?.systemInstruction) {
      if (typeof request.config.systemInstruction === 'string') {
        requestBody.systemInstruction = {
          parts: [{ text: request.config.systemInstruction }]
        };
      } else {
        requestBody.systemInstruction = request.config.systemInstruction;
      }
    }

    // 处理 generationConfig
    const generationConfig: any = {};
    if (request.config?.temperature !== undefined) {
      generationConfig.temperature = request.config.temperature;
    }
    if (request.config?.responseMimeType) {
      generationConfig.responseMimeType = request.config.responseMimeType;
    }
    if (request.config?.responseSchema) {
      generationConfig.responseSchema = request.config.responseSchema;
    }
    if (Object.keys(generationConfig).length > 0) {
      requestBody.generationConfig = generationConfig;
    }

    // 处理 tools
    if (request.config?.tools) {
      requestBody.tools = request.config.tools;
    }

    // 处理 thinkingConfig
    if (request.config?.thinkingConfig) {
      requestBody.thinkingConfig = request.config.thinkingConfig;
    }

    // 调用 Gemini API
    const model = request.model || 'gemini-3-flash-preview';
    const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
    
    const response = await fetch(geminiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestBody),
    });

    if (!response.ok) {
      let errorMessage = `HTTP ${response.status}: ${response.statusText}`;
      try {
        const responseClone = response.clone();
        const errorData = await responseClone.json();
        errorMessage = errorData.error?.message || errorData.error || errorMessage;
      } catch (e) {
        try {
          const errorText = await response.text();
          if (errorText) {
            errorMessage = errorText;
          }
        } catch (textError) {
          console.error('无法解析错误响应:', textError);
        }
      }
      
      throw new Error(errorMessage);
    }

    const data = await response.json();
    
    // 转换响应格式
    const firstCandidate = data.candidates?.[0];
    const text = firstCandidate?.content?.parts?.[0]?.text || '';
    
    // 记录 AI 调用日志
    try {
      const storedUser = localStorage.getItem(CURRENT_USER_KEY);
      if (storedUser) {
        const user = JSON.parse(storedUser);
        if (user && user.id) {
          const contentSummary = JSON.stringify(request.contents).substring(0, 200);
          
          logUserAction(user.id, 'ai_service_usage', {
            service: 'gemini',
            model: request.model || 'gemini-3-flash-preview',
            input_summary: contentSummary,
            output_length: text.length,
            status: 'success'
          });
        }
      }
    } catch (logError) {
      console.error('Failed to log AI usage:', logError);
    }

    return {
      ...data,
      text,
      candidates: data.candidates || [],
    };
  } catch (error) {
    console.error('Gemini API Error:', error);
    
    // 记录失败日志
    try {
      const storedUser = localStorage.getItem(CURRENT_USER_KEY);
      if (storedUser) {
        const user = JSON.parse(storedUser);
        if (user && user.id) {
          logUserAction(user.id, 'ai_service_usage', {
            service: 'gemini',
            model: request.model || 'gemini-3-flash-preview',
            status: 'failed',
            error: error instanceof Error ? error.message : 'Unknown error'
          });
        }
      }
    } catch (logError) {
      console.error('Failed to log AI usage failure:', logError);
    }
    
    // 提供更友好的错误信息
    if (error instanceof Error) {
      if (error.message.includes('API Key') || error.message.includes('401')) {
        throw new Error('API Key 无效。请检查 .env 文件中的 VITE_API_KEY 是否正确。');
      }
      if (error.message.includes('403') || error.message.includes('forbidden')) {
        throw new Error('API Key 权限不足或被限制。请检查 Google Cloud Console 中的 API Key 设置。');
      }
      if (error.message.includes('429') || error.message.includes('quota')) {
        throw new Error('API 调用次数已达上限。请稍后再试或检查 API 配额。');
      }
    }
    
    throw error;
  }
}

/**
 * 兼容 @google/genai 的 GenerateContentResponse 接口
 */
export interface GenerateContentResponse {
  text?: string;
  candidates?: Array<{
    content?: {
      parts?: Array<{
        text?: string;
      }>;
    };
    groundingMetadata?: {
      groundingChunks?: Array<{
        web?: {
          uri?: string;
          title?: string;
        };
      }>;
    };
  }>;
}