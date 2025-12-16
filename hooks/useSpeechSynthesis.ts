import { useState, useEffect, useCallback, useRef } from 'react';
import { getTextToSpeech } from '../services/geminiService';
import { decode, decodeAudioData } from '../utils/audioUtils';

export const useSpeechSynthesis = () => {
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isSupported, setIsSupported] = useState(false);
  
  const audioContextRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<AudioBufferSourceNode | null>(null);

  useEffect(() => {
    const Ctx = window.AudioContext || (window as any).webkitAudioContext;
    if (Ctx) {
      setIsSupported(true);
      if (!audioContextRef.current) {
        audioContextRef.current = new Ctx({ sampleRate: 24000 });
      }
    }
  }, []);

  const cancel = useCallback(() => {
    if (sourceNodeRef.current) {
      try {
          sourceNodeRef.current.stop();
          sourceNodeRef.current.disconnect();
      } catch (e) {
          // Ignore errors if already stopped
      }
      sourceNodeRef.current = null;
    }
    setIsSpeaking(false);
  }, []);

  const init = useCallback(async () => {
    if (audioContextRef.current && audioContextRef.current.state === 'suspended') {
      try {
        await audioContextRef.current.resume();
      } catch (e) {
        console.error("AudioContext resume failed", e);
      }
    }
  }, []);

  const speak = useCallback(async (text: string) => {
    if (!isSupported || !text || isSpeaking || !audioContextRef.current) return;
    
    cancel(); 

    setIsSpeaking(true);
    try {
      // Ensure AudioContext is running
      if (audioContextRef.current.state === 'suspended') {
        await audioContextRef.current.resume();
      }

      const base64Audio = await getTextToSpeech(text);
      if (!base64Audio || !audioContextRef.current) {
        setIsSpeaking(false);
        return;
      }
      
      const audioData = decode(base64Audio);
      const audioBuffer = await decodeAudioData(
        audioData,
        audioContextRef.current,
        24000,
        1
      );

      const source = audioContextRef.current.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(audioContextRef.current.destination);
      
      source.onended = () => {
        setIsSpeaking(false);
        sourceNodeRef.current = null;
      };

      source.start();
      sourceNodeRef.current = source;
      
    } catch (error) {
      console.error("Error during speech synthesis:", error);
      setIsSpeaking(false);
    }
  }, [isSupported, isSpeaking, cancel]);

  return { speak, cancel, isSpeaking, isSupported, init };
};