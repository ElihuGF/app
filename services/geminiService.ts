
import { GoogleGenAI, Modality, Type } from "@google/genai";
import { AppMode } from '../types';

// Optimization: Create a single, shared AI instance to avoid re-initialization on every call.
const getAi = (() => {
    let ai: GoogleGenAI | null = null;
    return () => {
        if (!process.env.API_KEY) {
            throw new Error("API_KEY environment variable not set");
        }
        if (!ai) {
            ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
        }
        return ai;
    };
})();


export interface AnalysisResult {
  spokenResponse: string;
  distance?: number;
  danger?: string | null;
}

export const getVisionAnalysis = async (base64ImageData: string, mode: AppMode): Promise<AnalysisResult> => {
  const ai = getAi();
  
  const imagePart = {
    inlineData: {
      mimeType: 'image/jpeg',
      data: base64ImageData,
    },
  };

  try {
    if (mode === AppMode.Distance) {
        const textPart = {
            text: "Eres un asistente para una persona con discapacidad visual. Analiza esta imagen y proporciona información vital de forma concisa. Describe el sujeto principal, menciona cualquier peligro inmediato, estima la distancia en metros, y transcribe cualquier texto legible que encuentres. Responde únicamente con el formato JSON solicitado.",
        };
        const response = await ai.models.generateContent({
            model: 'gemini-2.5-flash',
            contents: { parts: [imagePart, textPart] },
            config: {
                responseMimeType: "application/json",
                responseSchema: {
                    type: Type.OBJECT,
                    properties: {
                        description: {
                            type: Type.STRING,
                            description: "La descripción concisa de la escena o sujeto principal."
                        },
                        distance: {
                            type: Type.NUMBER,
                            description: "La distancia estimada en metros al objeto principal."
                        },
                        danger: {
                            type: Type.STRING,
                            description: "Una descripción concisa del peligro más inmediato. Si no hay peligro, este campo debe ser una cadena vacía."
                        },
                        readText: {
                            type: Type.STRING,
                            description: "El texto transcrito de la imagen. Si no hay texto, este campo debe ser una cadena vacía."
                        }
                    },
                    required: ["description", "distance", "danger", "readText"]
                }
            }
        });
        
        try {
            const resultJson = JSON.parse(response.text);
            const spokenParts: string[] = [];
    
            // 1. Danger first, if present
            if (resultJson.danger && resultJson.danger.trim() !== "") {
                spokenParts.push(`¡Atención! ${resultJson.danger}.`);
            }
    
            // 2. Main description with distance
            let mainDescription = resultJson.description;
            if (resultJson.distance != null) {
                const distanceStr = Number(resultJson.distance).toFixed(1);
                mainDescription += ` a unos ${distanceStr} metros`;
            }
            spokenParts.push(mainDescription + '.');
            
            // 3. Read text, if present
            if (resultJson.readText && resultJson.readText.trim() !== "") {
                spokenParts.push(`El texto dice: "${resultJson.readText}".`);
            }
    
            const spokenResponse = spokenParts.join(' ').trim();
            
            return {
                spokenResponse: spokenResponse,
                distance: resultJson.distance,
                danger: resultJson.danger,
            };
        } catch(e) {
            // Si el JSON falla, devuelve la respuesta de texto plano
            console.error("Error parsing JSON response from Gemini:", e);
            return { spokenResponse: response.text };
        }

    } else { // Handle Text, Document and HighPrecision modes
        let promptText = '';
        if (mode === AppMode.Text) {
            promptText = "Lee todo el texto visible en esta imagen, en orden. Si no hay texto, di 'No se encontró texto'.";
        } else if (mode === AppMode.Document) {
            promptText = "Analiza esta imagen como un documento escaneado. Primero identifica qué tipo de documento es (por ejemplo: carta, factura, menú, formulario, etc.) y resume brevemente su propósito. Luego, lee el contenido principal de forma clara, estructurada y en orden lógico para una persona con discapacidad visual. Omite detalles irrelevantes como pies de página estándar o códigos si no son vitales.";
        } else if (mode === AppMode.HighPrecision) {
            promptText = "Eres un asistente para una persona con discapacidad visual. Describe la escena en esta imagen con el mayor detalle posible. Incluye colores, texturas, la disposición de los objetos, la iluminación y cualquier elemento que pueda ser de interés para entender completamente el entorno. Sé descriptivo y exhaustivo.";
        }

        const textPart = { text: promptText };
        const response = await ai.models.generateContent({
            model: 'gemini-2.5-flash',
            contents: { parts: [imagePart, textPart] },
        });
        return { spokenResponse: response.text };
    }
  } catch (error) {
    console.error("Error calling Gemini API:", error);
    throw new Error("La IA no pudo procesar la imagen.");
  }
};

export const getTextToSpeech = async (text: string): Promise<string | null> => {
  const ai = getAi();

  try {
    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash-preview-tts",
      contents: [{ parts: [{ text: text }] }],
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Zephyr' },
            },
        },
      },
    });
    
    const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (!base64Audio) {
      throw new Error("No audio data received from API.");
    }
    return base64Audio;
  } catch (error) {
    console.error("Error calling Gemini TTS API:", error);
    return null;
  }
};
