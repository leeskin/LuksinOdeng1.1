
import React, { useState, useEffect } from 'react';
import Header from './components/Header';
import ProductInput from './components/ProductInput';
import ScriptDisplay from './components/ScriptDisplay';
import SettingsModal from './components/SettingsModal';
import { GenerateParams, ProductScript, SavedScript, ScriptSegment } from './types';
import { analyzeProductWithVisual, generateContextualImage } from './services/geminiService';

const STORAGE_KEY = 'lookchin_oden_history_v2';
const API_DELAY_MS = 3000; // 3 วินาที ระหว่างแต่ละ Request

const App: React.FC = () => {
  const [isLoading, setIsLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [script, setScript] = useState<ProductScript | null>(null);
  const [heroImage, setHeroImage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<SavedScript[]>([]);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      try { setHistory(JSON.parse(saved)); } catch (e) { localStorage.removeItem(STORAGE_KEY); }
    }
    if (!localStorage.getItem('gemini_api_key')) {
      setTimeout(() => setIsSettingsOpen(true), 1500);
    }
  }, []);

  const delay = (ms: number) => new Promise(res => setTimeout(res, ms));

  const handleGenerate = async (params: GenerateParams) => {
    // 1. Initial State
    setIsLoading(true);
    setError(null);
    setScript(null);
    setHeroImage(params.productImage || null);
    
    try {
      // 2. Phase 1: Product Analysis
      setStatusMessage('กำลังวิเคราะห์สินค้าด้วย AI...');
      const { script: analyzedScript, heroImageBase64 } = await analyzeProductWithVisual(params);
      
      setScript(analyzedScript);
      if (heroImageBase64) setHeroImage(heroImageBase64);
      
      // เลื่อนหน้าจอไปที่ส่วนสคริปต์
      setTimeout(() => document.getElementById('script-section')?.scrollIntoView({ behavior: 'smooth' }), 100);

      // 3. Phase 2: Sequential Image Generation
      // ทำทีละ Scene เพื่อเลี่ยง Rate Limit 429
      const updatedSegments = [...analyzedScript.segments];
      const visualRef = heroImageBase64 || params.productImage;

      for (let i = 0; i < updatedSegments.length; i++) {
        // รอสักครู่ก่อนเริ่ม Request ถัดไป
        setStatusMessage(`กำลังรอคิวสำหรับฉากที่ ${i + 1}...`);
        await delay(API_DELAY_MS);
        
        setStatusMessage(`กำลังสร้างภาพประกอบฉากที่ ${i + 1}...`);
        try {
          const imageUrl = await generateContextualImage(
            updatedSegments[i].imagePrompt, 
            analyzedScript.visualSpecs,
            visualRef
          );
          
          updatedSegments[i] = { ...updatedSegments[i], imageUrl };
          
          // อัปเดต UI ทันทีที่ภาพหนึ่งเสร็จ
          setScript(prev => prev ? { ...prev, segments: [...updatedSegments] } : null);
        } catch (imgErr) {
          console.error(`Image Error Scene ${i}:`, imgErr);
          // หากเจนรูปไม่ได้ ให้ใส่ Placeholder หรือข้ามไป แต่ไม่หยุดทั้งโปรแกรม (หรือจะให้หยุดก็ได้ตามความเข้มงวด)
          // ในที่นี้เราปล่อยให้แสดง Loading ในฉากนั้นๆ ไป
        }
      }

      // 4. Save to History
      const finalScript = { ...analyzedScript, segments: updatedSegments };
      const newEntry: SavedScript = {
        id: Math.random().toString(36).substring(7),
        timestamp: Date.now(),
        params,
        script: finalScript,
      };
      
      const newHistory = [newEntry, ...history.slice(0, 9)];
      setHistory(newHistory);
      
      // บันทึกประวัติแบบไม่มีรูปภาพขนาดใหญ่เพื่อประหยัดพื้นที่ localStorage
      const slimHistory = newHistory.map(h => ({
        ...h,
        params: { ...h.params, productImage: undefined },
        script: { ...h.script, segments: h.script.segments.map(s => ({ ...s, imageUrl: undefined })) }
      }));
      localStorage.setItem(STORAGE_KEY, JSON.stringify(slimHistory));

      setStatusMessage('ผลิตสคริปต์เสร็จสมบูรณ์');

    } catch (err: any) {
      console.error("Main Process Error:", err);
      if (err.message === "API_KEY_MISSING") {
        setError('กรุณาตั้งค่า API Key ในเมนูการตั้งค่า');
        setIsSettingsOpen(true);
      } else if (err.status === 429 || err.message?.includes("429")) {
        setError('Error 429: ยิง Request ถี่เกินไป กรุณารอ 1-2 นาทีแล้วลองใหม่');
      } else {
        setError('เกิดข้อผิดพลาดในการประมวลผล กรุณาตรวจสอบอินเทอร์เน็ตหรือ API Key');
      }
      // หยุดการทำงานทันทีหาก Error
    } finally {
      setIsLoading(false);
      setStatusMessage('');
    }
  };

  const loadFromHistory = (item: SavedScript) => {
    setScript(item.script);
    setHeroImage(item.params.productImage || null);
    setError(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setTimeout(() => document.getElementById('script-section')?.scrollIntoView({ behavior: 'smooth' }), 300);
  };

  return (
    <div className="min-h-screen selection:bg-amber-500 selection:text-black pb-20 overflow-x-hidden">
      <div className="container mx-auto max-w-7xl relative">
        <Header onOpenSettings={() => setIsSettingsOpen(true)} />
        
        <main className="px-6">
          <ProductInput 
            onGenerate={handleGenerate} 
            isLoading={isLoading} 
            statusMessage={statusMessage} 
          />

          {error && (
            <div className="max-w-2xl mx-auto mb-24 p-10 luxury-surface border-red-500/20 rounded-[3rem] text-red-500 text-[10px] uppercase tracking-[0.5em] font-black text-center animate-pulse">
              {error}
            </div>
          )}

          <div id="script-section" className="scroll-mt-32">
            {script && <ScriptDisplay script={script} heroImage={heroImage || undefined} />}
          </div>

          {history.length > 0 && (
            <div className="max-w-5xl mx-auto mt-48 pb-20">
              <div className="flex items-center gap-8 mb-16">
                <h3 className="text-[11px] font-black uppercase tracking-[0.6em] text-zinc-600 whitespace-nowrap">Archives / คลังผลงาน</h3>
                <div className="h-px w-full bg-zinc-900"></div>
                <button onClick={() => { if(confirm('ล้างประวัติ?')) { setHistory([]); localStorage.removeItem(STORAGE_KEY); } }} className="text-[9px] font-black uppercase tracking-widest text-zinc-800 hover:text-red-500 transition-all">ล้างคลัง</button>
              </div>
              
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
                {history.map((item) => (
                  <div key={item.id} onClick={() => loadFromHistory(item)} className="luxury-surface p-8 rounded-[3rem] cursor-pointer group hover:border-amber-500/30 transition-all duration-700 hover:-translate-y-2">
                    <div className="space-y-6">
                      <div className="aspect-video w-full rounded-[2rem] bg-zinc-950 overflow-hidden border border-white/5">
                        <div className="w-full h-full flex items-center justify-center text-zinc-900 font-black text-[10px] tracking-widest uppercase">Saved Content</div>
                      </div>
                      <div className="px-2 space-y-2">
                        <h4 className="text-sm font-black text-zinc-100 truncate uppercase tracking-widest">{item.script.title}</h4>
                        <div className="text-[8px] font-black tracking-widest text-zinc-700">{new Date(item.timestamp).toLocaleString('th-TH')}</div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </main>
      </div>

      <footer className="mt-40 py-32 border-t border-white/5 text-center px-6">
        <div className="text-xs font-black gold-highlight uppercase tracking-[1em] mb-4">ฟาร์มคลิปลูกชิ้นโอเด้ง 1.0</div>
        <p className="text-[10px] font-bold text-zinc-700 uppercase tracking-[0.5em] max-w-sm mx-auto leading-loose italic">Unleashing the apex of visual storytelling.</p>
      </footer>

      <SettingsModal isOpen={isSettingsOpen} onClose={() => setIsSettingsOpen(false)} />
    </div>
  );
};

export default App;
