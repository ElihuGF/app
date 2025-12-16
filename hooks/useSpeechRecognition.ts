import { useState, useEffect, useRef, useCallback } from 'react';

// Fix: Add comprehensive type definitions for the Web Speech API to resolve TypeScript errors.
// These are not included in default DOM typings for all environments.
interface SpeechRecognitionAlternative {
  readonly transcript: string;
  readonly confidence: number;
}

interface SpeechRecognitionResult {
  readonly isFinal: boolean;
  readonly length: number;
  item(index: number): SpeechRecognitionAlternative;
  [index: number]: SpeechRecognitionAlternative;
}

interface SpeechRecognitionResultList {
  readonly length: number;
  item(index: number): SpeechRecognitionResult;
  [index: number]: SpeechRecognitionResult;
}

interface SpeechRecognitionEvent extends Event {
  readonly results: SpeechRecognitionResultList;
  readonly resultIndex: number;
}

interface SpeechRecognitionErrorEvent extends Event {
  readonly error: string;
  readonly message: string;
}

interface SpeechRecognition extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start(): void;
  stop(): void;
  onresult: ((this: SpeechRecognition, ev: SpeechRecognitionEvent) => any) | null;
  onerror: ((this: SpeechRecognition, ev: SpeechRecognitionErrorEvent) => any) | null;
  onend: ((this: SpeechRecognition, ev: Event) => any) | null;
}


interface SpeechRecognitionHook {
  isListening: boolean;
  transcript: string;
  startListening: () => void;
  stopListening: () => void;
  isSupported: boolean;
  error: string | null;
}

// Fix: Use `any` to access non-standard window properties and rename to avoid shadowing type definition.
const SpeechRecognitionAPI =
  (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

export const useSpeechRecognition = (): SpeechRecognitionHook => {
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [error, setError] = useState<string | null>(null);
  // Fix: Use the `SpeechRecognition` interface for the ref type.
  const recognitionRef = useRef<SpeechRecognition | null>(null);

  // Fix: Use the renamed constant `SpeechRecognitionAPI`.
  const isSupported = !!SpeechRecognitionAPI;

  useEffect(() => {
    if (!isSupported) {
      setError('El reconocimiento de voz no es compatible con este navegador.');
      return;
    }

    // Fix: Use the renamed constant `SpeechRecognitionAPI`.
    const recognition: SpeechRecognition = new SpeechRecognitionAPI();
    recognition.continuous = true;
    recognition.lang = 'es-ES';
    recognition.interimResults = false;

    // Fix: Use the `SpeechRecognitionEvent` type for the event parameter.
    recognition.onresult = (event: SpeechRecognitionEvent) => {
      const lastResult = event.results[event.results.length - 1];
      if (lastResult.isFinal) {
        setTranscript(lastResult[0].transcript.trim().toLowerCase());
      }
    };

    // Fix: Use the `SpeechRecognitionErrorEvent` type for the event parameter.
    recognition.onerror = (event: SpeechRecognitionErrorEvent) => {
      if (event.error !== 'no-speech') {
        // Ignore benign errors or log them
        if (event.error === 'aborted') return;
        console.warn('Speech recognition warning:', event.error);
      }
    };

    recognition.onend = () => {
      // Si se detuvo intencionadamente, no reinicies
      if (recognitionRef.current) {
        setIsListening(false);
      }
    };

    recognitionRef.current = recognition;

    return () => {
      recognition.stop();
      recognitionRef.current = null;
    };
  }, [isSupported]);
  
  const startListening = useCallback(() => {
    if (recognitionRef.current && !isListening) {
      try {
        recognitionRef.current.start();
        setIsListening(true);
        setTranscript('');
        setError(null);
      } catch(e: any) {
          // Gracefully handle the "already started" error
          if (e?.name === 'InvalidStateError' || e?.message?.includes('already started')) {
              console.log("Speech recognition already active.");
              setIsListening(true); // Ensure state stays in sync
              return;
          }
          console.error("Error starting recognition: ", e);
          setError("No se pudo iniciar el reconocimiento. Intente recargar.");
      }
    }
  }, [isListening]);

  const stopListening = useCallback(() => {
    if (recognitionRef.current && isListening) {
      try {
        recognitionRef.current.stop();
      } catch (e) {
          console.warn("Error stopping recognition:", e);
      }
      setIsListening(false);
    }
  }, [isListening]);

  return { isListening, transcript, startListening, stopListening, isSupported, error };
};