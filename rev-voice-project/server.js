import 'dotenv/config';
import express from 'express';
import http from 'http';
import { WebSocketServer } from 'ws';
import { GoogleGenAI, Modality } from '@google/genai';

const PORT = process.env.PORT || 3000;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash-preview-native-audio-dialog';

if (!GEMINI_API_KEY) {
  console.error('\n[ERROR] Missing GEMINI_API_KEY in environment. Create a .env with your key.');
  process.exit(1);
}

const app = express();
const server = http.createServer(app);

// Serve static front-end files
app.use(express.static('public'));

// WebSocket: /voice — browser connects here; server bridges to Gemini Live
const wss = new WebSocketServer({ server, path: '/voice' });

wss.on('connection', async (clientWs) => {
  const ai = new GoogleGenAI({ apiKey: GEMINI_API_KEY });

  // Open a Live session with Gemini; we request audio responses
  const session = await ai.live.connect({
    model: MODEL,
    config: {
      responseModalities: [Modality.AUDIO],
      systemInstruction:
        'You are Rev, Revolt Motors’ voice assistant. Answer only questions about Revolt Motors products, services, pricing, features, bookings, support, service centers, and official updates. If asked anything else, politely steer back to Revolt topics. Keep responses concise and conversational.',
    },
    callbacks: {
      onopen: () => {
        clientWs.send(JSON.stringify({ type: 'status', value: 'gemini_connected' }));
      },
      onerror: (e) => {
        clientWs.send(JSON.stringify({ type: 'error', value: e?.message || String(e) }));
      },
      onclose: () => {
        try { clientWs.close(); } catch {}
      },
      onmessage: (msg) => {
        if (msg?.data) {
          clientWs.send(JSON.stringify({ type: 'audio', data: msg.data }));
        }
        if (msg?.serverContent?.turnComplete) {
          clientWs.send(JSON.stringify({ type: 'turnComplete' }));
        }
      },
    },
  });

  clientWs.on('message', (raw) => {
    try {
      const m = JSON.parse(raw.toString());
      if (m.type === 'audio' && m.data) {
        session.sendRealtimeInput({
          audio: { data: m.data, mimeType: 'audio/pcm;rate=16000' },
        });
      }
      if (m.type === 'text' && m.text) {
        session.sendRealtimeInput({ text: m.text });
      }
      if (m.type === 'interrupt') {
        // Future explicit cancel can go here
      }
    } catch (e) {
      clientWs.send(JSON.stringify({ type: 'error', value: e?.message || String(e) }));
    }
  });

  clientWs.on('close', () => {
    try { session.close(); } catch {}
  });
});

server.listen(PORT, () => {
  console.log(`\nRev voice server running → http://localhost:${PORT}`);
  console.log('Open / in your browser to start talking to Rev.');
});
