
import { GoogleGenAI, Modality } from "@google/genai";
import { GenerateParams, ProductScript, VoiceName } from "../types";

/**
 * ดึง API Key ล่าสุดจาก localStorage
 * หากไม่มีให้ส่ง Error เพื่อแจ้งเตือน UI
 */
const getApiKey = (): string => {
  const key = localStorage.getItem('gemini_api_key');
  if (!key || key.trim() === "") {
    throw new Error("API_KEY_MISSING");
  }
  return key.trim();
};

/**
 * สร้าง Instance ใหม่ทุกครั้งที่เรียกใช้ (No Global State)
 * เพื่อป้องกันปัญหา Key ไม่อัปเดต
 */
const getAI = () => {
  return new GoogleGenAI({ apiKey: getApiKey() });
};

/**
 * ขั้นตอนที่ 1: วิเคราะห์ข้อมูลสินค้า (Text & Grounding)
 */
export const analyzeProductWithVisual = async (params: GenerateParams): Promise<{ script: ProductScript, heroImageBase64?: string }> => {
  const ai = getAI();
  const { url, durationSeconds, tone, productImage } = params;
  
  const prompt = `คุณคือผู้เชี่ยวชาญด้านการวิเคราะห์สินค้าและ Content Creator ระดับพรีเมียม
วิเคราะห์สินค้าจากลิงก์: ${url}

เป้าหมาย:
1. วิเคราะห์ข้อมูลจาก URL และรูปภาพที่แนบมา (ถ้ามี)
2. สร้างสคริปต์วิดีโอ 9:16 ความยาว ${durationSeconds} วินาที โทน ${tone}
3. สกัดรายละเอียดลักษณะกายภาพ (visualSpecs) สำหรับใช้เจนรูปภาพต่อ

ให้ผลลัพธ์เป็น JSON เท่านั้น:
{
  "title": "ชื่อคลิปสั้น",
  "description": "สรุปสินค้า",
  "visualSpecs": "Detailed physical description for image consistency",
  "segments": [
    {
      "time": "0:00-0:05",
      "visual": "คำอธิบายภาพ",
      "dialogue": "บทพูดภาษาไทย",
      "imagePrompt": "Detailed image generation prompt"
    }
  ],
  "keyHighlights": ["จุดเด่น 1", "จุดเด่น 2"]
}`;

  const contentParts: any[] = [{ text: prompt }];
  
  if (productImage) {
    const cleanBase64 = productImage.split(';base64,').pop() || "";
    const mimeType = productImage.split(';')[0].split(':')[1] || "image/png";
    contentParts.push({ inlineData: { data: cleanBase64, mimeType } });
  }

  const response = await ai.models.generateContent({
    model: 'gemini-3-flash-preview',
    contents: { parts: contentParts },
    config: {
      tools: [{ googleSearch: {} }],
      responseMimeType: "application/json"
    }
  });

  const data = JSON.parse(response.text.trim());
  const sources = response.candidates?.[0]?.groundingMetadata?.groundingChunks?.map((chunk: any) => ({
    title: chunk.web?.title || 'Source',
    uri: chunk.web?.uri || ''
  })).filter((s: any) => s.uri) || [];

  return { script: { ...data, sources }, heroImageBase64: productImage };
};

/**
 * ขั้นตอนที่ 2: สร้างภาพประกอบทีละ Scene (Image Generation)
 */
export const generateContextualImage = async (prompt: string, visualSpecs: string, base64DataUrl?: string): Promise<string> => {
  const ai = getAI();
  let imagePart: any = null;
  
  if (base64DataUrl && base64DataUrl.includes('base64,')) {
    const dataPart = base64DataUrl.split('base64,')[1].trim();
    const mimeType = base64DataUrl.split(';')[0].split(':')[1] || "image/png";
    imagePart = { inlineData: { data: dataPart, mimeType } };
  }

  const masterPrompt = `Commercial product photography: ${visualSpecs}. SCENE: ${prompt}. Cinematic, high-end 8k.`;

  const contentParts: any[] = [{ text: masterPrompt }];
  if (imagePart) contentParts.push(imagePart);

  const response = await ai.models.generateContent({
    model: 'gemini-2.5-flash-image',
    contents: { parts: contentParts },
    config: { imageConfig: { aspectRatio: "9:16" } }
  });

  for (const part of response.candidates[0].content.parts) {
    if (part.inlineData) return `data:image/png;base64,${part.inlineData.data}`;
  }
  
  throw new Error("IMAGE_GEN_FAILED");
};

/**
 * ขั้นตอนที่ 3: สร้างเสียงบรรยาย (TTS)
 */
export const generateSpeech = async (text: string, voice: VoiceName): Promise<AudioBuffer> => {
  const ai = getAI();
  const response = await ai.models.generateContent({
    model: "gemini-2.5-flash-preview-tts",
    contents: [{ parts: [{ text }] }],
    config: {
      responseModalities: [Modality.AUDIO],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
    },
  });
  const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  if (!base64Audio) throw new Error("AUDIO_GEN_FAILED");
  const audioContext = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
  return await decodeAudioData(decode(base64Audio), audioContext, 24000, 1);
};

function decode(base64: string): Uint8Array {
  const binaryString = atob(base64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) bytes[i] = binaryString.charCodeAt(i);
  return bytes;
}

async function decodeAudioData(data: Uint8Array, ctx: AudioContext, sampleRate: number, numChannels: number): Promise<AudioBuffer> {
  const dataInt16 = new Int16Array(data.buffer);
  const frameCount = dataInt16.length / numChannels;
  const buffer = ctx.createBuffer(numChannels, frameCount, sampleRate);
  for (let channel = 0; channel < numChannels; channel++) {
    const channelData = buffer.getChannelData(channel);
    for (let i = 0; i < frameCount; i++) channelData[i] = dataInt16[i * numChannels + channel] / 32768.0;
  }
  return buffer;
}
