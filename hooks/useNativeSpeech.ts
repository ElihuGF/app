import { useState, useEffect, useCallback, useRef } from 'react';

export const useNativeSpeech = () => {
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isSupported, setIsSupported] = useState(false);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      setIsSupported(true);
    }
  }, []);

  const cancel = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
    utteranceRef.current = null;
  }, []);

  const speak = useCallback((text: string) => {
    if (!text) return;
    
    // Check support directly to ensure we don't run if unsupported
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        return;
    }

    // Cancel any ongoing speech to avoid queuing multiple phrases
    // This is often what triggers the 'canceled' error on the previous utterance
    window.speechSynthesis.cancel();

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'es-ES';
    
    utterance.onstart = () => {
      setIsSpeaking(true);
    };

    utterance.onend = () => {
      setIsSpeaking(false);
      utteranceRef.current = null;
    };
    
    utterance.onerror = (event) => {
      // Filter out 'canceled' and 'interrupted' errors which occur during normal operation
      // when we interrupt speech to say something new.
      if (event.error === 'canceled' || event.error === 'interrupted') {
        setIsSpeaking(false);
        utteranceRef.current = null;
        return;
      }
      
      // 'not-allowed' usually means user interaction is required before playing audio (autoplay policy)
      if (event.error === 'not-allowed') {
        console.warn('SpeechSynthesis autoplay blocked (waiting for user interaction).');
        setIsSpeaking(false);
        utteranceRef.current = null;
        return;
      }

      console.error(`SpeechSynthesis Error: ${event.error}`);
      setIsSpeaking(false);
      utteranceRef.current = null;
    };

    utteranceRef.current = utterance;
    window.speechSynthesis.speak(utterance);
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  return { speak, cancel, isSpeaking, isSupported };
};