import React, { useState, useRef, useEffect, useCallback } from 'react';
import { AppMode } from './types';
import { getVisionAnalysis } from './services/geminiService';
import { useSpeechRecognition } from './hooks/useSpeechRecognition';
import { useNativeSpeech } from './hooks/useNativeSpeech';
import { useSpeechSynthesis } from './hooks/useSpeechSynthesis'; // Added AI Speech hook
import { useNetworkStatus } from './hooks/useNetworkStatus';
import { CameraIcon, TextIcon, RulerIcon, RepeatIcon, LoadingSpinner, MicrophoneIcon, MagnifyingGlassPlusIcon, DocumentIcon, HelpIcon, CloseIcon, DownloadIcon, KeyIcon, SparklesIcon, SpeakerIcon } from './components/icons';

const App: React.FC = () => {
    // State management - Default to Auto Mode for automatic detection
    const [mode, setMode] = useState<AppMode>(AppMode.Auto);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [lastSpokenText, setLastSpokenText] = useState<string>('');
    const [, setDistance] = useState<number | null>(null);
    const [isCameraReady, setIsCameraReady] = useState(false);
    const [isDanger, setIsDanger] = useState<boolean>(false);
    const [showHelp, setShowHelp] = useState(false);
    const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
    const [isStandalone, setIsStandalone] = useState(false);
    const [isApiKeyMissing, setIsApiKeyMissing] = useState(false);
    
    // Track if welcome message was played to avoid loops
    const welcomePlayedRef = useRef(false);

    // Refs for camera elements
    const videoRef = useRef<HTMLVideoElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);

    // Hooks
    const isOnline = useNetworkStatus();
    
    // Dual Speech Systems: Native for UI (fast), AI for Content (high quality)
    const { speak: speakNative, cancel: cancelNative, isSpeaking: isNativeSpeaking } = useNativeSpeech();
    const { speak: speakAI, cancel: cancelAI, isSpeaking: isAISpeaking, isSupported: isAISupported, init: initAudio } = useSpeechSynthesis();

    const cancelAllSpeech = useCallback(() => {
        cancelNative();
        cancelAI();
    }, [cancelNative, cancelAI]);

    const isSpeaking = isNativeSpeaking || isAISpeaking;

    const {
        isListening,
        transcript,
        startListening,
        stopListening,
        isSupported: isSpeechRecognitionSupported,
    } = useSpeechRecognition();

    // Check for Standalone Mode (AppsGeyser or PWA installed)
    useEffect(() => {
        const checkStandalone = () => {
            const isStandaloneMode = window.matchMedia('(display-mode: standalone)').matches || 
                                     (window.navigator as any).standalone === true;
            setIsStandalone(isStandaloneMode);
        };
        
        checkStandalone();
        window.addEventListener('resize', checkStandalone); // Sometimes changes on orientation
        return () => window.removeEventListener('resize', checkStandalone);
    }, []);

    // Check for API Key on load
    useEffect(() => {
        const checkKey = async () => {
            if ((window as any).aistudio && (window as any).aistudio.hasSelectedApiKey) {
                const hasKey = await (window as any).aistudio.hasSelectedApiKey();
                if (!hasKey) {
                   // Don't block immediately, but be ready to show error
                }
            }
        };
        checkKey();
    }, []);

    // PWA Install Prompt Logic
    useEffect(() => {
        const handleBeforeInstallPrompt = (e: any) => {
            // Prevent the mini-infobar from appearing on mobile
            e.preventDefault();
            // Stash the event so it can be triggered later.
            setDeferredPrompt(e);
        };

        window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);

        return () => {
            window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
        };
    }, []);

    const handleInstallClick = useCallback(async () => {
        if (!deferredPrompt) return;
        
        // Show the install prompt
        deferredPrompt.prompt();
        
        // Wait for the user to respond to the prompt
        const { outcome } = await deferredPrompt.userChoice;
        
        if (outcome === 'accepted') {
            setDeferredPrompt(null);
            speakNative("Instalando aplicación.");
        }
    }, [deferredPrompt, speakNative]);

    const handleApiKeySelect = useCallback(async () => {
        if ((window as any).aistudio && (window as any).aistudio.openSelectKey) {
            try {
                await (window as any).aistudio.openSelectKey();
                setError(null);
                setIsApiKeyMissing(false);
                speakNative("Llave API seleccionada. Intente analizar de nuevo.");
            } catch (e) {
                console.error("Error selecting key", e);
            }
        }
    }, [speakNative]);

    // Camera setup
    const setupCamera = useCallback(async () => {
        setError(null); 
        
        // Security check
        if (!window.isSecureContext && window.location.hostname !== 'localhost') {
            setError("Se requiere conexión segura (HTTPS) para usar la cámara.");
            return;
        }

        // Cleanup existing stream
        if (videoRef.current && videoRef.current.srcObject) {
             const oldStream = videoRef.current.srcObject as MediaStream;
             oldStream.getTracks().forEach(track => track.stop());
             videoRef.current.srcObject = null;
        }

        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
             const errorMessage = "Tu navegador no soporta el acceso a la cámara.";
             setError(errorMessage);
             speakNative(errorMessage);
             return;
        }

        try {
            let stream: MediaStream | null = null;
            
            // Cascading fallback strategy
            try {
                // 1. Try environment camera (ideal)
                stream = await navigator.mediaDevices.getUserMedia({
                    video: { facingMode: 'environment' }
                });
            } catch (envError) {
                console.warn("Environment camera failed, trying generic.", envError);
                try {
                    // 2. Try generic video (works on laptops/webcams)
                    stream = await navigator.mediaDevices.getUserMedia({
                        video: true
                    });
                } catch (genError) {
                    console.warn("Generic camera failed, trying low res.", genError);
                    // 3. Try low resolution (works on old/constrained devices)
                    stream = await navigator.mediaDevices.getUserMedia({
                        video: { width: 320, height: 240 }
                    });
                }
            }

            if (stream && videoRef.current) {
                videoRef.current.srcObject = stream;
                
                // Important: handle play promise to catch autoplay blockers
                videoRef.current.play().then(() => {
                    setIsCameraReady(true);
                }).catch(e => {
                    console.warn("Autoplay blocked, waiting for user interaction", e);
                    // We don't set error here, we let the UI show the "Tap to start" overlay
                    // which will call setupCamera again (triggered by user)
                });
            } else {
                throw new Error("No se pudo iniciar ningún stream de video.");
            }

        } catch (err: any) {
            console.warn("Camera access fatal error:", err);
            
            let errorMessage = "Ocurrió un error al acceder a la cámara.";
            const errName = err.name || '';
            const errString = String(err).toLowerCase();

            if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError' || errString.includes('permission')) {
                 errorMessage = "Permiso denegado. Toca la pantalla para activar la cámara.";
            } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
                errorMessage = "No se encontró cámara.";
            } else if (errName === 'NotReadableError' || errName === 'TrackStartError') {
                errorMessage = "La cámara está en uso por otra app.";
            }

            setError(errorMessage);
            speakNative(errorMessage);
        }
    }, [speakNative]);

    // Initial setup on mount
    useEffect(() => {
        setupCamera();
        
        return () => {
            if (videoRef.current && videoRef.current.srcObject) {
                const stream = videoRef.current.srcObject as MediaStream;
                stream.getTracks().forEach(track => track.stop());
            }
        };
    }, [setupCamera]);
    
    // Auto-start listening on mount with welcome message (Once)
    useEffect(() => {
        if (isSpeechRecognitionSupported && !welcomePlayedRef.current) {
             startListening();
             speakNative("La aplicación está activada.");
             welcomePlayedRef.current = true;
        } else if (isSpeechRecognitionSupported && !isListening && welcomePlayedRef.current) {
             startListening();
        }
    }, [isSpeechRecognitionSupported, isListening, startListening, speakNative]);


    // Image capture and analysis
    const captureAndAnalyze = useCallback(async () => {
        // If camera is not ready, clicking acts as a "Start Camera" action
        if (!isCameraReady) {
            setupCamera();
            return;
        }

        if (isLoading || showHelp) return;

        // Initialize AudioContext immediately on interaction to prevent Autoplay blocks
        initAudio();

        cancelAllSpeech();
        speakNative("Analizando..."); // Use native for instant feedback
        setError(null);
        setIsApiKeyMissing(false);
        setIsLoading(true);
        setIsDanger(false);

        if (videoRef.current && canvasRef.current) {
            const video = videoRef.current;
            const canvas = canvasRef.current;
            
            const MAX_DIMENSION = 720;
            const { videoWidth, videoHeight } = video;
            let newWidth = videoWidth;
            let newHeight = videoHeight;

            if (videoWidth > MAX_DIMENSION || videoHeight > MAX_DIMENSION) {
                if (videoWidth > videoHeight) {
                    newWidth = MAX_DIMENSION;
                    newHeight = (videoHeight * MAX_DIMENSION) / videoWidth;
                } else {
                    newHeight = MAX_DIMENSION;
                    newWidth = (videoWidth * MAX_DIMENSION) / videoHeight;
                }
            }
            
            canvas.width = newWidth;
            canvas.height = newHeight;
            const context = canvas.getContext('2d');

            if (context) {
                context.drawImage(video, 0, 0, newWidth, newHeight);
                const base64ImageData = canvas.toDataURL('image/jpeg', 0.9).split(',')[1];
                
                if (!isOnline) {
                    const errorMessage = "Sin conexión a internet.";
                    setError(errorMessage);
                    speakNative(errorMessage);
                    setIsLoading(false);
                    return;
                }

                try {
                    const result = await getVisionAnalysis(base64ImageData, mode);
                    setLastSpokenText(result.spokenResponse);
                    setDistance(result.distance ?? null);
                    if (result.danger && result.danger.trim() !== '') {
                        setIsDanger(true);
                    }
                    
                    // Stop the "Analizando..." message before starting the result speech
                    cancelNative();

                    // Use AI voice for the main content if supported and online
                    if (isAISupported && isOnline) {
                        speakAI(result.spokenResponse);
                    } else {
                        speakNative(result.spokenResponse);
                    }
                    
                } catch (err: any) {
                    const errorMessage = err instanceof Error ? err.message : "Ocurrió un error desconocido.";
                    
                    if (errorMessage.includes("403") || errorMessage.includes("API Key")) {
                        setIsApiKeyMissing(true);
                        setError("Permiso denegado. Selecciona una API Key.");
                        speakNative("Error de permiso. Por favor, selecciona una llave A P I válida.");
                    } else {
                        setError(errorMessage);
                        speakNative(errorMessage);
                    }
                }
            }
        }
        setIsLoading(false);
    }, [isLoading, cancelAllSpeech, mode, isOnline, speakNative, speakAI, isCameraReady, showHelp, setupCamera, isAISupported, initAudio, cancelNative]);
    
    // Voice command handling
    useEffect(() => {
        if (transcript) {
            const command = transcript.toLowerCase();
            if (showHelp && (command.includes('cerrar') || command.includes('salir'))) {
                toggleHelp();
                return;
            }

            if (command.includes('ayuda') || command.includes('instrucciones')) {
                if (!showHelp) toggleHelp();
                return;
            }

            if (command.includes('analizar') || command.includes('foto') || command.includes('capturar')) {
                if (isCameraReady) captureAndAnalyze();
            } else if (command.includes('automático') || command.includes('auto')) {
                setMode(AppMode.Auto);
                speakNative("Modo automático inteligente activado.");
            } else if (command.includes('distancia')) {
                setMode(AppMode.Distance);
                speakNative("Modo distancia activado.");
            } else if (command.includes('texto')) {
                setMode(AppMode.Text);
                speakNative("Modo texto activado.");
            } else if (command.includes('documento') || command.includes('leer documento')) {
                setMode(AppMode.Document);
                speakNative("Modo documento activado.");
            } else if (command.includes('precisión') || command.includes('detalle')) {
                setMode(AppMode.HighPrecision);
                speakNative("Modo de alta precisión activado.");
            } else if (command.includes('repetir')) {
                if(lastSpokenText) {
                    // Try to repeat with AI voice for consistency if online
                    cancelNative();
                    if (isAISupported && isOnline) {
                         speakAI(lastSpokenText);
                    } else {
                         speakNative(lastSpokenText);
                    }
                } else {
                    speakNative("No hay nada que repetir.");
                }
            } else if (command.includes('parar') || command.includes('detener')) {
                cancelAllSpeech();
            }
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [transcript]);
    
    const toggleMode = () => {
        if (isLoading || showHelp) return;
        let newMode: AppMode;
        let newModeText: string;

        if (mode === AppMode.Auto) {
            newMode = AppMode.Distance;
            newModeText = 'distancia';
        } else if (mode === AppMode.Distance) {
            newMode = AppMode.Text;
            newModeText = 'texto';
        } else if (mode === AppMode.Text) {
            newMode = AppMode.Text;
            newModeText = 'texto';
        } else if (mode === AppMode.Document) {
            newMode = AppMode.Document;
            newModeText = 'documento';
        } else { // HighPrecision
            newMode = AppMode.Auto;
            newModeText = 'Automático Inteligente';
        }
        setMode(newMode);
        speakNative(`Modo ${newModeText} activado.`);
    };

    const toggleHelp = () => {
        const nextState = !showHelp;
        setShowHelp(nextState);
        if (nextState) {
            speakNative("Ayuda abierta. Pulse el botón de escuchar instrucciones para oírlas.");
        } else {
            speakNative("Ayuda cerrada.");
        }
    };

    const readHelpInstructions = () => {
        const textToRead = "Documentación de ayuda. Instalación: Esta aplicación funciona sin internet, pero requiere conexión para el análisis de inteligencia artificial. En Android o P C, pulse el botón de descarga en la esquina superior derecha o seleccione Instalar aplicación en el menú. En iPhone, pulse Compartir y seleccione Añadir a pantalla de inicio. Modos de Uso: 1, Automático: La IA decide si leer texto o describir el entorno. 2, Distancia: Detecta el objeto principal, estima la distancia y alerta de peligros. 3, Texto: Lee carteles y señales. 4, Documento: Identifica y lee cartas o facturas. Comandos de Voz: Diga Analizar para tomar una foto. Diga Modo Automático o Modo Distancia para cambiar.";
        speakNative(textToRead);
    };

    const handleKeyPress = (event: React.KeyboardEvent<HTMLElement>) => {
        if(event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            captureAndAnalyze();
        }
    };

    const getModeLabel = () => {
        switch(mode) {
            case AppMode.Auto: return 'Auto';
            case AppMode.Distance: return 'Distancia';
            case AppMode.Text: return 'Texto';
            case AppMode.Document: return 'Doc';
            case AppMode.HighPrecision: return 'Detalle';
            default: return '';
        }
    }

    return (
        <div className="app-container">
            <style>{`
                :root {
                    --primary-bg: #1a1a1a;
                    --secondary-bg: #2a2a2a;
                    --accent-color: #4a90e2;
                    --text-color: #f0f0f0;
                    --icon-color: #f0f0f0;
                    --error-color: #e24a4a;
                }
                body, html { margin: 0; padding: 0; height: 100%; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; }
                .app-container { display: flex; flex-direction: column; height: 100vh; background-color: var(--primary-bg); color: var(--text-color); position: relative; }
                .camera-view { flex: 1; position: relative; overflow: hidden; display: flex; justify-content: center; align-items: center; transition: opacity 0.2s, transform 0.2s, box-shadow 0.3s; outline: none; }
                .camera-view.clickable { cursor: pointer; }
                .camera-view.clickable:active { transform: scale(0.98); opacity: 0.8; }
                .camera-view.danger-detected { box-shadow: inset 0 0 0 8px var(--error-color); }
                .camera-video { width: 100%; height: 100%; object-fit: cover; }
                .focus-reticle {
                    position: absolute;
                    top: 50%;
                    left: 50%;
                    transform: translate(-50%, -50%);
                    width: 60px;
                    height: 60px;
                    border-radius: 50%;
                    border: 2px solid rgba(255, 255, 255, 0.7);
                    box-shadow: 0 0 10px rgba(0, 0, 0, 0.5);
                    pointer-events: none;
                    z-index: 5;
                    display: flex;
                    justify-content: center;
                    align-items: center;
                }
                .focus-reticle::after {
                    content: '';
                    width: 8px;
                    height: 8px;
                    border-radius: 50%;
                    background-color: rgba(255, 255, 255, 0.7);
                }
                .overlay { position: absolute; top: 0; left: 0; right: 0; bottom: 0; background: rgba(0,0,0,0.7); display: flex; flex-direction: column; justify-content: center; align-items: center; z-index: 10; pointer-events: none; }
                
                .speaking-indicator {
                    position: absolute;
                    bottom: 25%;
                    left: 50%;
                    transform: translateX(-50%);
                    background: rgba(0, 0, 0, 0.7);
                    color: white;
                    padding: 10px 20px;
                    border-radius: 20px;
                    display: flex;
                    align-items: center;
                    gap: 10px;
                    z-index: 25;
                    font-weight: 500;
                    animation: pulse-opacity 1.5s infinite ease-in-out;
                    box-shadow: 0 4px 10px rgba(0,0,0,0.3);
                }
                @keyframes pulse-opacity { 0% { opacity: 0.8; transform: translateX(-50%) scale(1); } 50% { opacity: 1; transform: translateX(-50%) scale(1.05); } 100% { opacity: 0.8; transform: translateX(-50%) scale(1); } }

                .action-overlay {
                    position: absolute; top: 0; left: 0; right: 0; bottom: 0;
                    background: rgba(0,0,0,0.8);
                    display: flex; flex-direction: column; justify-content: center; align-items: center;
                    z-index: 15;
                    cursor: pointer;
                }
                .big-start-button {
                    background: var(--accent-color);
                    color: white;
                    border: none;
                    padding: 20px 40px;
                    border-radius: 50px;
                    font-size: 1.5rem;
                    font-weight: bold;
                    display: flex;
                    align-items: center;
                    gap: 15px;
                    box-shadow: 0 4px 15px rgba(74, 144, 226, 0.4);
                    animation: pulse 2s infinite;
                }
                @keyframes pulse { 0% { transform: scale(1); } 50% { transform: scale(1.05); } 100% { transform: scale(1); } }

                .loading-spinner { animation: spin 1s linear infinite; width: 48px; height: 48px; }
                @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
                .error-banner { position: absolute; top: 20px; left: 20px; right: 20px; background: var(--error-color); color: white; padding: 1rem; border-radius: 8px; text-align: center; z-index: 20; display: flex; flex-direction: column; gap: 10px; align-items: center; }
                .error-button { background: white; color: var(--error-color); border: none; padding: 8px 16px; border-radius: 4px; font-weight: bold; cursor: pointer; pointer-events: auto; }
                .controls { display: flex; justify-content: space-around; align-items: center; padding: 1.5rem; background-color: var(--secondary-bg); flex-shrink: 0; }
                .control-button { background: none; border: none; color: var(--icon-color); cursor: pointer; display: flex; flex-direction: column; align-items: center; gap: 0.5rem; font-size: 0.8rem; padding: 0.5rem; border-radius: 8px; transition: background-color 0.2s; }
                .control-button:hover:not(:disabled) { background-color: rgba(255,255,255,0.1); }
                .control-button:disabled { opacity: 0.5; cursor: not-allowed; }
                .control-button .icon { width: 28px; height: 28px; }
                .control-button.large .icon { width: 48px; height: 48px; }
                .control-button.small .icon { width: 24px; height: 24px; }
                .control-button.listening { color: var(--accent-color); }
                .secondary-controls { display: flex; flex-direction: column; gap: 1rem; }
                
                .top-buttons { position: absolute; top: 20px; right: 20px; z-index: 30; display: flex; gap: 10px; }
                .icon-btn { background: rgba(0,0,0,0.5); border-radius: 50%; padding: 10px; border: none; color: white; cursor: pointer; display: flex; align-items: center; justify-content: center; }
                .icon-btn:active { background: rgba(0,0,0,0.8); }

                .help-modal { position: absolute; top: 0; left: 0; width: 100%; height: 100%; background: var(--primary-bg); z-index: 40; padding: 20px; box-sizing: border-box; overflow-y: auto; display: flex; flex-direction: column; }
                .help-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px; }
                .help-content { flex: 1; line-height: 1.6; font-size: 1.1rem; }
                .help-section { margin-bottom: 20px; }
                .help-section h3 { color: var(--accent-color); margin-bottom: 10px; border-bottom: 1px solid #333; padding-bottom: 5px; }
                .help-actions { display: flex; gap: 10px; margin-top: 20px; }
                .action-btn { flex: 1; padding: 15px; background: var(--secondary-bg); border: 1px solid #444; color: white; border-radius: 8px; font-size: 1rem; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 10px; }
                .action-btn:active { background: #333; }
            `}</style>
            
            <div className="top-buttons">
                <button className="icon-btn" onClick={handleApiKeySelect} aria-label="Configurar API Key">
                    <KeyIcon className="icon" style={{width: 24, height: 24}} />
                </button>
                {deferredPrompt && !isStandalone && (
                    <button className="icon-btn" onClick={handleInstallClick} aria-label="Instalar aplicación">
                        <DownloadIcon className="icon" style={{width: 24, height: 24}} />
                    </button>
                )}
                <button className="icon-btn" onClick={toggleHelp} aria-label="Abrir ayuda">
                    <HelpIcon className="icon" style={{width: 24, height: 24}} />
                </button>
            </div>

            {showHelp && (
                <div className="help-modal" role="dialog" aria-label="Ayuda y documentación">
                    <div className="help-header">
                        <h2>Documentación</h2>
                        <button className="control-button" onClick={toggleHelp} aria-label="Cerrar ayuda">
                            <CloseIcon className="icon" />
                        </button>
                    </div>
                    <div className="help-content">
                        <div className="help-section">
                            <h3>Instalación</h3>
                            <p>Esta aplicación funciona sin internet, pero requiere conexión para el análisis de IA.</p>
                            <p><strong>Android / Chrome PC:</strong> Pulse el botón de descarga en la esquina superior derecha o seleccione "Instalar aplicación" en el menú del navegador.</p>
                            <p><strong>iPhone (iOS):</strong> Pulse el botón "Compartir" de Safari y seleccione "Añadir a pantalla de inicio".</p>
                        </div>
                        <div className="help-section">
                            <h3>Modos de Uso</h3>
                            <p><strong>1. Automático (Recomendado):</strong> La IA decide si leer texto o describir el entorno automáticamente.</p>
                            <p><strong>2. Distancia:</strong> Detecta el objeto principal, estima la distancia en metros y alerta de peligros inmediatos.</p>
                            <p><strong>3. Texto:</strong> Lee carteles y señales. 4, Documento: Identifica y lee cartas o facturas.</p>
                        </div>
                    </div>
                    <div className="help-actions">
                         <button className="action-btn" onClick={readHelpInstructions}>
                            <SpeakerIcon className="icon" style={{width: 20, height: 20}} />
                            Escuchar Instrucciones
                         </button>
                         <button className="action-btn" onClick={toggleHelp}>
                            Cerrar
                         </button>
                    </div>
                </div>
            )}

            <main 
                className={`camera-view ${!isLoading && isCameraReady && !showHelp ? 'clickable' : ''} ${isDanger ? 'danger-detected' : ''}`}
                onClick={captureAndAnalyze}
                onKeyDown={handleKeyPress}
                role="button"
                aria-label="Tocar para analizar la escena"
                tabIndex={isCameraReady && !isLoading && !showHelp ? 0 : -1}
            >
                <video 
                    ref={videoRef} 
                    autoPlay 
                    playsInline 
                    muted 
                    className="camera-video" 
                />
                
                {isCameraReady && <div className="focus-reticle" aria-hidden="true"></div>}
                <canvas ref={canvasRef} style={{ display: 'none' }} />
                
                {isLoading && (
                    <div className="overlay">
                        <LoadingSpinner className="loading-spinner" />
                        <p>Analizando...</p>
                    </div>
                )}
                
                {/* Visual indicator when AI is speaking the result */}
                {isAISpeaking && !isLoading && (
                    <div className="speaking-indicator">
                        <SpeakerIcon className="icon" />
                        <span>Reproduciendo...</span>
                    </div>
                )}

                {/* Main Action Overlay for Camera Activation - Only show if camera is NOT ready */}
                {!isCameraReady && !isLoading && !showHelp && (
                    <div className="action-overlay" onClick={setupCamera}>
                        <button className="big-start-button">
                            <CameraIcon className="icon" />
                            {error ? "REINTENTAR CÁMARA" : "ACTIVAR CÁMARA"}
                        </button>
                        {error && <p style={{marginTop: 15, padding: '0 20px', textAlign: 'center'}}>{error}</p>}
                    </div>
                )}
                
                {/* Fallback error banner for API/Network errors */}
                {error && isCameraReady && (
                    <div className="error-banner">
                        <span>{error}</span>
                        {isApiKeyMissing && (
                            <button className="error-button" onClick={handleApiKeySelect}>
                                Seleccionar Llave
                            </button>
                        )}
                    </div>
                )}
            </main>

            <footer className="controls">
                <button onClick={toggleMode} disabled={isLoading || showHelp} className="control-button">
                    {mode === AppMode.Auto && <SparklesIcon className="icon" />}
                    {mode === AppMode.Distance && <RulerIcon className="icon" />}
                    {mode === AppMode.Text && <TextIcon className="icon" />}
                    {mode === AppMode.Document && <DocumentIcon className="icon" />}
                    {mode === AppMode.HighPrecision && <MagnifyingGlassPlusIcon className="icon" />}
                    <span>{getModeLabel()}</span>
                </button>

                <button onClick={captureAndAnalyze} disabled={isLoading || !isCameraReady || showHelp} className="control-button large">
                    <CameraIcon className="icon" />
                    <span>Analizar</span>
                </button>

                <div className="secondary-controls">
                     <button onClick={() => {
                         // Repeat logic
                         if (lastSpokenText) {
                             cancelNative();
                             if (isAISupported && isOnline) {
                                 speakAI(lastSpokenText);
                             } else {
                                 speakNative(lastSpokenText);
                             }
                         }
                     }} disabled={isLoading || isSpeaking || !lastSpokenText || showHelp} className="control-button small">
                        <RepeatIcon className="icon" />
                    </button>
                    <button onClick={isListening ? stopListening : startListening} disabled={!isSpeechRecognitionSupported || isLoading || showHelp} className={`control-button small ${isListening ? 'listening' : ''}`}>
                        <MicrophoneIcon className="icon" />
                    </button>
                </div>
            </footer>
        </div>
    );
};

export default App;