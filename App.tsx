
import React, { useState, useRef, useEffect, useCallback } from 'react';
import { AppMode } from './types';
import { getVisionAnalysis } from './services/geminiService';
import { useSpeechRecognition } from './hooks/useSpeechRecognition';
import { useNativeSpeech } from './hooks/useNativeSpeech'; // Switched to native speech for maximum speed
import { useNetworkStatus } from './hooks/useNetworkStatus';
import { CameraIcon, TextIcon, RulerIcon, RepeatIcon, LoadingSpinner, MicrophoneIcon, MagnifyingGlassPlusIcon, DocumentIcon, HelpIcon, CloseIcon } from './components/icons';

const App: React.FC = () => {
    // State management
    const [mode, setMode] = useState<AppMode>(AppMode.Distance);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [lastSpokenText, setLastSpokenText] = useState<string>('');
    const [, setDistance] = useState<number | null>(null);
    const [isCameraReady, setIsCameraReady] = useState(false);
    const [isDanger, setIsDanger] = useState<boolean>(false);
    const [showHelp, setShowHelp] = useState(false);

    // Refs for camera elements
    const videoRef = useRef<HTMLVideoElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);

    // Hooks
    const isOnline = useNetworkStatus();
    const { speak, cancel: cancelSpeech, isSpeaking } = useNativeSpeech(); // Using native speech for maximum speed
    const {
        isListening,
        transcript,
        startListening,
        stopListening,
        isSupported: isSpeechRecognitionSupported,
    } = useSpeechRecognition();

    // Camera setup
    const setupCamera = useCallback(async () => {
        if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
            try {
                const stream = await navigator.mediaDevices.getUserMedia({
                    video: { facingMode: 'environment' }
                });
                if (videoRef.current) {
                    videoRef.current.srcObject = stream;
                    videoRef.current.onloadedmetadata = () => {
                        setIsCameraReady(true);
                    };
                }
            } catch (err: any) {
                console.error("Error accessing camera:", err);
                let errorMessage = "Ocurrió un error al acceder a la cámara.";

                if (err.name) {
                    switch (err.name) {
                        case 'NotAllowedError':
                        case 'PermissionDeniedError': // Obsolete, but for safety
                            errorMessage = "Permiso para la cámara denegado. Por favor, habilita el acceso en la configuración de tu navegador.";
                            break;
                        case 'NotFoundError':
                        case 'DevicesNotFoundError': // Obsolete, but for safety
                            errorMessage = "No se encontró una cámara compatible. Asegúrate de que tu dispositivo tenga una cámara trasera.";
                            break;
                        case 'NotReadableError':
                        case 'TrackStartError':
                            errorMessage = "La cámara ya está en uso por otra aplicación.";
                            break;
                        case 'OverconstrainedError':
                        case 'ConstraintNotSatisfiedError':
                             errorMessage = "No se pudo usar la cámara trasera. Puede que tu dispositivo no la tenga o no cumpla los requisitos.";
                             break;
                        default:
                            errorMessage = `No se pudo acceder a la cámara (${err.name}). Revisa los permisos.`;
                            break;
                    }
                }
                
                setError(errorMessage);
                speak(errorMessage);
            }
        } else {
            const errorMessage = "Tu navegador no soporta el acceso a la cámara.";
            setError(errorMessage);
            speak(errorMessage);
        }
    }, [speak]);

    useEffect(() => {
        setupCamera();
    }, [setupCamera]);

    // Image capture and analysis
    const captureAndAnalyze = useCallback(async () => {
        if (isLoading || isSpeaking || !isCameraReady || showHelp) return;

        cancelSpeech();
        setError(null);
        setIsLoading(true);
        setIsDanger(false);

        if (videoRef.current && canvasRef.current) {
            const video = videoRef.current;
            const canvas = canvasRef.current;
            
            // --- Optimization: Resize image before sending to API ---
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
                // Compress JPEG for smaller file size
                const base64ImageData = canvas.toDataURL('image/jpeg', 0.9).split(',')[1];
                
                if (!isOnline) {
                    const errorMessage = "Sin conexión a internet.";
                    setError(errorMessage);
                    speak(errorMessage);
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
                    speak(result.spokenResponse);
                } catch (err) {
                    const errorMessage = err instanceof Error ? err.message : "Ocurrió un error desconocido.";
                    setError(errorMessage);
                    speak(errorMessage);
                }
            }
        } else {
            const errorMessage = "La cámara no está lista.";
            setError(errorMessage);
            speak(errorMessage);
        }
        setIsLoading(false);
    }, [isLoading, isSpeaking, cancelSpeech, mode, isOnline, speak, isCameraReady, showHelp]);
    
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
                captureAndAnalyze();
            } else if (command.includes('distancia')) {
                setMode(AppMode.Distance);
                speak("Modo distancia activado.");
            } else if (command.includes('texto')) {
                setMode(AppMode.Text);
                speak("Modo texto activado.");
            } else if (command.includes('documento') || command.includes('leer documento')) {
                setMode(AppMode.Document);
                speak("Modo documento activado.");
            } else if (command.includes('precisión') || command.includes('detalle')) {
                setMode(AppMode.HighPrecision);
                speak("Modo de alta precisión activado.");
            } else if (command.includes('repetir')) {
                if(lastSpokenText) {
                    speak(lastSpokenText);
                } else {
                    speak("No hay nada que repetir.");
                }
            } else if (command.includes('parar') || command.includes('detener')) {
                cancelSpeech();
            }
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [transcript]);
    
    const toggleMode = () => {
        if (isLoading || showHelp) return;
        let newMode: AppMode;
        let newModeText: string;

        if (mode === AppMode.Distance) {
            newMode = AppMode.Text;
            newModeText = 'texto';
        } else if (mode === AppMode.Text) {
            newMode = AppMode.Document;
            newModeText = 'documento';
        } else if (mode === AppMode.Document) {
            newMode = AppMode.HighPrecision;
            newModeText = 'alta precisión';
        } else { // HighPrecision
            newMode = AppMode.Distance;
            newModeText = 'distancia';
        }
        setMode(newMode);
        speak(`Modo ${newModeText} activado.`);
    };

    const toggleHelp = () => {
        const nextState = !showHelp;
        setShowHelp(nextState);
        if (nextState) {
            speak("Ayuda abierta. Pulse el botón de leer para escuchar las instrucciones.");
        } else {
            speak("Ayuda cerrada.");
        }
    };

    const readHelpInstructions = () => {
        const instructions = `
            Bienvenido a Visión Asistida. Esta aplicación tiene 4 modos.
            Modo Distancia: Detecta objetos, estima distancias y avisa de peligros.
            Modo Texto: Lee textos cortos como carteles o etiquetas.
            Modo Documento: Escanea y resume documentos como cartas o facturas.
            Modo Precisión: Describe detalladamente todo el entorno.
            
            Puede usar comandos de voz diciendo: Analizar, Distancia, Texto, Documento, o Ayuda.
        `;
        speak(instructions);
    };

    const handleKeyPress = (event: React.KeyboardEvent<HTMLElement>) => {
        if(event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            captureAndAnalyze();
        }
    };

    const getModeLabel = () => {
        switch(mode) {
            case AppMode.Distance: return 'Distancia';
            case AppMode.Text: return 'Texto';
            case AppMode.Document: return 'Documento';
            case AppMode.HighPrecision: return 'Precisión';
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
                .loading-spinner { animation: spin 1s linear infinite; width: 48px; height: 48px; }
                @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
                .error-banner { position: absolute; top: 20px; left: 20px; right: 20px; background: var(--error-color); color: white; padding: 1rem; border-radius: 8px; text-align: center; z-index: 20; }
                .controls { display: flex; justify-content: space-around; align-items: center; padding: 1.5rem; background-color: var(--secondary-bg); flex-shrink: 0; }
                .control-button { background: none; border: none; color: var(--icon-color); cursor: pointer; display: flex; flex-direction: column; align-items: center; gap: 0.5rem; font-size: 0.8rem; padding: 0.5rem; border-radius: 8px; transition: background-color 0.2s; }
                .control-button:hover:not(:disabled) { background-color: rgba(255,255,255,0.1); }
                .control-button:disabled { opacity: 0.5; cursor: not-allowed; }
                .control-button .icon { width: 28px; height: 28px; }
                .control-button.large .icon { width: 48px; height: 48px; }
                .control-button.small .icon { width: 24px; height: 24px; }
                .control-button.listening { color: var(--accent-color); }
                .secondary-controls { display: flex; flex-direction: column; gap: 1rem; }
                
                .help-toggle { position: absolute; top: 20px; right: 20px; z-index: 30; background: rgba(0,0,0,0.5); border-radius: 50%; padding: 10px; border: none; color: white; cursor: pointer; }
                .help-modal { position: absolute; top: 0; left: 0; width: 100%; height: 100%; background: var(--primary-bg); z-index: 40; padding: 20px; box-sizing: border-box; overflow-y: auto; display: flex; flex-direction: column; }
                .help-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px; }
                .help-content { flex: 1; line-height: 1.6; font-size: 1.1rem; }
                .help-section { margin-bottom: 20px; }
                .help-section h3 { color: var(--accent-color); margin-bottom: 10px; border-bottom: 1px solid #333; padding-bottom: 5px; }
                .help-actions { display: flex; gap: 10px; margin-top: 20px; }
                .action-btn { flex: 1; padding: 15px; background: var(--secondary-bg); border: 1px solid #444; color: white; border-radius: 8px; font-size: 1rem; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 10px; }
                .action-btn:active { background: #333; }
            `}</style>
            
            <button className="help-toggle" onClick={toggleHelp} aria-label="Abrir ayuda">
                <HelpIcon className="icon" />
            </button>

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
                            <h3>Modos de Uso</h3>
                            <p><strong>1. Distancia:</strong> Detecta el objeto principal, estima la distancia en metros y alerta de peligros inmediatos.</p>
                            <p><strong>2. Texto:</strong> Lee carteles, señales y textos cortos visibles en la cámara.</p>
                            <p><strong>3. Documento:</strong> Optimizado para cartas y facturas. Identifica el tipo de documento y lee su contenido ordenadamente.</p>
                            <p><strong>4. Precisión:</strong> Describe detalladamente el entorno, colores y ubicación de objetos.</p>
                        </div>
                        <div className="help-section">
                            <h3>Comandos de Voz</h3>
                            <p>Diga: <em>"Analizar"</em> para tomar una foto.</p>
                            <p>Diga: <em>"Modo [Nombre del modo]"</em> para cambiar.</p>
                            <p>Diga: <em>"Ayuda"</em> para abrir esta pantalla.</p>
                        </div>
                    </div>
                    <div className="help-actions">
                         <button className="action-btn" onClick={readHelpInstructions}>
                            <MicrophoneIcon className="icon" style={{width: 20, height: 20}} />
                            Leer Instrucciones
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
                <video ref={videoRef} autoPlay playsInline className="camera-video" />
                <div className="focus-reticle" aria-hidden="true"></div>
                <canvas ref={canvasRef} style={{ display: 'none' }} />
                
                {isLoading && (
                    <div className="overlay">
                        <LoadingSpinner className="loading-spinner" />
                        <p>Analizando...</p>
                    </div>
                )}

                {!isCameraReady && !error && (
                    <div className="overlay">
                        <p>Iniciando cámara...</p>
                    </div>
                )}
                
                {error && <div className="error-banner">{error}</div>}
            </main>

            <footer className="controls">
                <button onClick={toggleMode} disabled={isLoading || showHelp} className="control-button">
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
                     <button onClick={() => lastSpokenText && speak(lastSpokenText)} disabled={isLoading || isSpeaking || !lastSpokenText || showHelp} className="control-button small">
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
