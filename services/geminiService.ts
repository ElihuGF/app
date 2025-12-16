
import { GoogleGenAI, Modality, Type } from "@google/genai";
import { AppMode } from '../types';

export interface AnalysisResult {
  spokenResponse: string;
  distance?: number;
  danger?: string | null;
}

export const getVisionAnalysis = async (base64ImageData: string, mode: AppMode): Promise<AnalysisResult> => {
  if (!process.env.API_KEY) {
    throw new Error("API_KEY environment variable not set");
  }

  // Always create a new instance to ensure the latest API key is used
  const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
  
  const imagePart = {
    inlineData: {
      mimeType: 'image/jpeg',
      data: base64ImageData,
    },
  };

  try {
    if (mode === AppMode.Auto) {
        // AUTO MODE: Smart detection of context
        const textPart = {
            text: "Actúa como los ojos de una persona invidente. Analiza la imagen y genera una descripción útil, segura y natural.\n\n" +
                  "Responde ESTRICTAMENTE con este esquema JSON:\n" +
                  "1. `category`: 'SCENE' (entorno), 'TEXT' (carteles/letreros), o 'DOCUMENT' (papeles con mucho texto).\n" +
                  "2. `conversationalResponse`: Una frase amable y natural en ESPAÑOL para decirle al usuario. Integra qué es, la distancia aproximada y si hay peligros. Ejemplo: 'Veo una silla vacía a dos metros', 'Hay un cartel que dice Salida', 'Cuidado, hay escaleras bajando justo enfrente'.\n" +
                  "3. `distance`: Número estimado en metros (solo si aplica).\n" +
                  "4. `danger`: Breve alerta de peligro si lo hay (o null)."
        };

        const response = await ai.models.generateContent({
            model: 'gemini-2.5-flash',
            contents: { parts: [imagePart, textPart] },
            config: {
                responseMimeType: "application/json",
                responseSchema: {
                    type: Type.OBJECT,
                    properties: {
                        category: {
                            type: Type.STRING,
                            enum: ["SCENE", "TEXT", "DOCUMENT"],
                            description: "Categoría principal de la imagen."
                        },
                        conversationalResponse: {
                            type: Type.STRING,
                            description: "La frase exacta que dirá la IA al usuario. Debe ser natural, descriptiva y mencionar distancias o peligros de forma fluida."
                        },
                        distance: {
                            type: Type.NUMBER,
                            description: "Distancia estimada en metros al objeto principal."
                        },
                        danger: {
                            type: Type.STRING,
                            description: "Alerta de peligro corta (ej: 'Suelo mojado', 'Escalones')."
                        }
                    },
                    required: ["category", "conversationalResponse"]
                }
            }
        });

        try {
            const resultJson = JSON.parse(response.text);
            
            // Fallback safety if conversationalResponse is empty
            let finalSpeech = resultJson.conversationalResponse;
            if (!finalSpeech) {
                finalSpeech = "No pude entender la escena claramente.";
            }

            return {
                spokenResponse: finalSpeech,
                distance: resultJson.distance,
                danger: resultJson.danger
            };

        } catch (e) {
            console.error("Error parsing Auto JSON", e);
            return { spokenResponse: "No pude analizar la imagen automáticamente." };
        }

    } else if (mode === AppMode.Distance) {
        const textPart = {
            text: "Actúa como un asistente de movilidad para ciegos. Analiza la imagen enfocándote en la profundidad y los obstáculos.\n" +
                  "Responde en JSON:\n" +
                  "1. `conversationalResponse`: Frase directa sobre qué hay enfrente, a qué distancia y si es seguro avanzar. Ejemplo: 'Camino libre, hay una puerta abierta a tres metros'.\n" +
                  "2. `distance`: Metros numéricos.\n" +
                  "3. `danger`: Alerta de seguridad.",
        };
        const response = await ai.models.generateContent({
            model: 'gemini-2.5-flash',
            contents: { parts: [imagePart, textPart] },
            config: {
                responseMimeType: "application/json",
                responseSchema: {
                    type: Type.OBJECT,
                    properties: {
                        conversationalResponse: {
                            type: Type.STRING,
                            description: "Descripción de movilidad enfocada en distancia y seguridad."
                        },
                        distance: {
                            type: Type.NUMBER,
                            description: "La distancia estimada en metros."
                        },
                        danger: {
                            type: Type.STRING,
                            description: "Peligro inmediato."
                        }
                    },
                    required: ["conversationalResponse", "distance"]
                }
            }
        });
        
        try {
            const resultJson = JSON.parse(response.text);
            return {
                spokenResponse: resultJson.conversationalResponse || "Objeto detectado.",
                distance: resultJson.distance,
                danger: resultJson.danger,
            };
        } catch(e) {
            console.error("Error parsing JSON response from Gemini:", e);
            return { spokenResponse: response.text };
        }

    } else { // Handle Text, Document and HighPrecision modes
        let promptText = '';
        if (mode === AppMode.Text) {
            promptText = "Lee el texto visible en la imagen. Si es poco texto, léelo directamente. Si no hay texto, dilo. Responde solo con el texto a leer, sin explicaciones extra.";
        } else if (mode === AppMode.Document) {
            promptText = "Este es un documento. Identifica qué es (factura, carta, menú) y lee la información más relevante de forma estructurada y clara para alguien que solo está escuchando. Ignora encabezados irrelevantes.";
        } else if (mode === AppMode.HighPrecision) {
            promptText = "Describe esta escena con gran detalle para una persona invidente. Menciona colores, iluminación, ambiente, ubicación de las cosas y detalles sutiles. Usa un lenguaje descriptivo y rico.";
        }

        const textPart = { text: promptText };
        const response = await ai.models.generateContent({
            model: 'gemini-2.5-flash',
            contents: { parts: [imagePart, textPart] },
        });
        return { spokenResponse: response.text };
    }
  } catch (error: any) {
    console.error("Error calling Gemini API:", error);
    if (error.status === 403 || (error.message && error.message.includes("403"))) {
         throw new Error("Error 403: Permiso denegado. Verifica tu API Key.");
    }
    throw new Error("La IA no pudo procesar la imagen.");
  }
};

export const getTextToSpeech = async (text: string): Promise<string | null> => {
  if (!process.env.API_KEY) {
     console.error("API_KEY not set for TTS");
     return null;
  }
  // Always create new instance
  const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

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
