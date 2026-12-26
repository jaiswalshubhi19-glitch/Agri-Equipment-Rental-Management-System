import { GoogleGenAI } from '@google/genai';
import { getEffectiveGeminiApiKey } from './auth.ts';
import type { CropType, ServiceType } from '../src/shared/types.ts';

const MISSING_GEMINI_KEY_MSG =
  'Gemini API key is not configured. If you want to use AI features, add your own Gemini API key in Settings -> Rates & Rules.';

let cachedTextKey = '';
let cachedTextClient: GoogleGenAI | null = null;

function getClient(): GoogleGenAI | null {
  const apiKey = getEffectiveGeminiApiKey();
  if (!apiKey) return null;
  if (!cachedTextClient || cachedTextKey !== apiKey) {
    cachedTextClient = new GoogleGenAI({ apiKey });
    cachedTextKey = apiKey;
  }
  return cachedTextClient;
}

export interface ParsedVoiceExtraction {
  village_name?: string;
  service_type?: ServiceType;
  crop?: CropType;
  area_value?: number;
  area_unit?: 'acre' | 'bigha';
  preferred_date?: string;
  families_count?: number;
  notes?: string;
  provider: 'gemini' | 'local_rules';
}

export function parseTranscriptLocally(transcript: string, villages: string[]): ParsedVoiceExtraction {
  const lower = transcript.toLowerCase();

  let village_name: string | undefined;
  for (const v of villages) {
    if (lower.includes(v.toLowerCase())) {
      village_name = v;
      break;
    }
  }
  const hindiVillageMap: Record<string, string> = {
    सांवेर: 'Sanwer',
    देपालपुर: 'Depalpur',
    हातोद: 'Hatod',
    कम्पेल: 'Kampel',
    राऊ: 'Rau',
    महू: 'Mhow',
    सिमरोल: 'Simrol',
    गौतमपुरा: 'Gautampura',
  };
  if (!village_name) {
    for (const [hi, en] of Object.entries(hindiVillageMap)) {
      if (transcript.includes(hi)) {
        village_name = en;
        break;
      }
    }
  }

  let service_type: ServiceType | undefined;
  if (/rotavat|रोटावेटर|juta|जुताई|tillage|tractor/.test(lower)) service_type = 'rotavator';
  else if (/seed|drill|सीड|ड्रिल|buwai|बुवाई|sow/.test(lower)) service_type = 'seed_drill';
  else if (/harvest|combine|हार्वेस्टर|कम्बाइन|katai|कटाई/.test(lower)) service_type = 'combine_harvester';
  else if (/reaper|straw|रीपर|भूसा|पराली/.test(lower)) service_type = 'straw_reaper';

  let crop: CropType | undefined;
  if (/soybean|सोयाबीन|soya/.test(lower)) crop = 'soybean';
  else if (/wheat|gehu|गेहूँ|गेहूं/.test(lower)) crop = 'wheat';
  else if (/gram|chana|चना/.test(lower)) crop = 'gram';
  else if (/maize|makka|मक्का/.test(lower)) crop = 'maize';

  let area_value: number | undefined;
  let area_unit: 'acre' | 'bigha' | undefined;
  const areaMatch = transcript.match(/(\d+(?:\.\d+)?)\s*(bigha|beegha|बीघा|acre|ekad|एकड़)/i);
  if (areaMatch) {
    area_value = Number(areaMatch[1]);
    area_unit = /bigha|beegha|बीघा/i.test(areaMatch[2]) ? 'bigha' : 'acre';
  }

  let families_count: number | undefined;
  const famMatch = transcript.match(/(\d+)\s*(famil|parivar|परिवार|kisan|किसान)/i);
  if (famMatch) {
    families_count = Number(famMatch[1]);
  }

  const d = new Date();
  if (/kal|tomorrow|कल/.test(lower)) d.setDate(d.getDate() + 1);
  else if (/parso|परसों/.test(lower)) d.setDate(d.getDate() + 2);
  const preferred_date = d.toISOString().slice(0, 10);

  return {
    village_name,
    service_type,
    crop,
    area_value,
    area_unit,
    preferred_date,
    families_count,
    provider: 'local_rules',
  };
}

export async function extractVoiceWithGemini(
  transcript: string,
  villages: string[]
): Promise<ParsedVoiceExtraction> {
  const ai = getClient();
  if (!ai) {
    throw new Error(MISSING_GEMINI_KEY_MSG);
  }

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction:
      'You extract structured farm machinery booking requests from Hindi, Hinglish, or English speech transcripts for Dharti Agri Rentals in Indore, MP. Never fabricate missing facts; omit fields not clearly mentioned.',
    input: `Extract booking details from this transcript.\nAvailable villages: ${villages.join(', ')}.\nToday ISO date: ${new Date().toISOString().slice(0, 10)}.\nTranscript: "${transcript}"`,
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          village_name: { type: 'string' },
          service_type: {
            type: 'string',
            enum: ['rotavator', 'seed_drill', 'combine_harvester', 'straw_reaper'],
          },
          crop: {
            type: 'string',
            enum: ['soybean', 'wheat', 'gram', 'maize', 'other'],
          },
          area_value: { type: 'number' },
          area_unit: { type: 'string', enum: ['acre', 'bigha'] },
          preferred_date: { type: 'string' },
          families_count: { type: 'integer' },
          notes: { type: 'string' },
        },
      },
    },
  });

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('Empty response returned from Gemini extraction.');
  }
  const parsed = JSON.parse(text) as Partial<ParsedVoiceExtraction>;
  return { ...parsed, provider: 'gemini' };
}

const AUDIO_ALLOWED_MIMES = new Set([
  'audio/webm',
  'audio/mp3',
  'audio/mpeg',
  'audio/wav',
  'audio/ogg',
  'audio/mp4',
  'audio/m4a',
  'audio/aac',
  'audio/flac',
]);

let cachedAudioKey = '';
let cachedAudioClient: GoogleGenAI | null = null;
function getAudioClient(): GoogleGenAI | null {
  const apiKey = getEffectiveGeminiApiKey();
  if (!apiKey) return null;
  if (!cachedAudioClient || cachedAudioKey !== apiKey) {
    cachedAudioClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
    });
    cachedAudioKey = apiKey;
  }
  return cachedAudioClient;
}

export interface ParsedAudioResult {
  transcript: string;
  extracted: ParsedVoiceExtraction;
}

export async function transcribeAndExtractAudioWithGemini(
  audioBase64: string,
  mimeType: string,
  villages: string[]
): Promise<ParsedAudioResult> {
  const cleanMime = mimeType.split(';')[0].trim().toLowerCase();
  if (!AUDIO_ALLOWED_MIMES.has(cleanMime)) {
    throw new Error(`Unsupported audio format: ${cleanMime || 'unknown'}`);
  }
  const audioAi = getAudioClient();
  if (!audioAi) {
    throw new Error(MISSING_GEMINI_KEY_MSG);
  }

  const transcription = await audioAi.interactions.create({
    model: 'gemini-3.5-transcribe',
    input: [
      {
        type: 'audio',
        data: audioBase64,
        mime_type: cleanMime,
      },
      {
        type: 'text',
        text: 'Transcribe this farm machinery rental voice message accurately in its original language (Hindi, Hinglish, or English). Return only the transcript.',
      },
    ],
    store: false,
  });

  const transcript = transcription.output_text?.trim();
  if (!transcript) {
    throw new Error('Could not transcribe any speech from the audio clip.');
  }

  let extracted: ParsedVoiceExtraction;
  try {
    extracted = await extractVoiceWithGemini(transcript, villages);
  } catch {
    extracted = parseTranscriptLocally(transcript, villages);
  }
  return { transcript, extracted };
}

export async function generateMorningBriefWithGemini(
  summaryJson: Record<string, unknown>,
  language: 'en' | 'hi'
): Promise<string> {
  const ai = getClient();
  if (!ai) {
    throw new Error(MISSING_GEMINI_KEY_MSG);
  }

  const langRule =
    language === 'hi'
      ? 'Write the daily brief in clear, simple, practical Hindi (Devanagari) suitable for WhatsApp delivery to the owner.'
      : 'Write the daily brief in concise, plain English suitable for WhatsApp delivery to the owner.';

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction: `You are preparing the daily morning operations WhatsApp brief for the owner of Dharti Agri Rentals (Indore). ${langRule} Keep it under 140 words with short bullet points covering bookings, dues, alerts (overdue machines, diesel anomalies, overdue tools), and one clear action priority.`,
    input: JSON.stringify(summaryJson),
    store: false,
  });

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('Empty response returned from Gemini brief generator.');
  }
  return text;
}
