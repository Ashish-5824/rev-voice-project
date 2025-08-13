const logEl = document.getElementById('log');
const connEl = document.getElementById('conn');
const dotEl = document.getElementById('dot');
const btnMic = document.getElementById('btnMic');
const btnInterrupt = document.getElementById('btnInterrupt');

let ws;
let mediaStream, inputCtx, workletNode;
let playCtx, playQueue = [], playingNode, isPlaying = false;

function log(tag, msg) {
  const row = document.createElement('div');
  row.className = 'row';
  const t = document.createElement('span'); t.className = 'tag'; t.textContent = tag;
  const m = document.createElement('span'); m.textContent = msg;
  row.appendChild(t); row.appendChild(m);
  logEl.prepend(row);
}

function connectWS() {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/voice`);
  ws.onopen = () => { connEl.textContent = 'Connected'; dotEl.className = 'dot on'; };
  ws.onclose = () => { connEl.textContent = 'Disconnected'; dotEl.className = 'dot off'; };
  ws.onerror = (e) => log('error', e?.message || 'ws error');
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.type === 'status') log('gemini', msg.value);
    if (msg.type === 'error') log('error', msg.value);
    if (msg.type === 'turnComplete') log('gemini', 'turn complete');
    if (msg.type === 'audio' && msg.data) handleBotAudio(msg.data);
  };
}
connectWS();

function handleBotAudio(base64pcm16) {
  const raw = atob(base64pcm16);
  const pcm = new Int16Array(raw.length / 2);
  for (let i = 0; i < pcm.length; i++) pcm[i] = (raw.charCodeAt(2*i+1) << 8) | raw.charCodeAt(2*i);
  const f32 = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) f32[i] = Math.max(-1, Math.min(1, pcm[i] / 32768));
  enqueuePlayback(f32, 24000);
}

function enqueuePlayback(float32, sampleRate) {
  if (!playCtx) playCtx = new AudioContext({ sampleRate: 24000 });
  const buffer = playCtx.createBuffer(1, float32.length, sampleRate);
  buffer.copyToChannel(float32, 0);
  playQueue.push(buffer);
  if (!isPlaying) playNext();
}

function playNext() {
  if (!playCtx || playQueue.length === 0) { isPlaying = false; return; }
  isPlaying = true;
  const buffer = playQueue.shift();
  const src = playCtx.createBufferSource();
  src.buffer = buffer; src.connect(playCtx.destination);
  src.onended = playNext; playingNode = src; src.start();
}

function stopPlayback() {
  try { playingNode?.stop(); } catch {}
  playQueue = []; isPlaying = false;
}

async function toggleMic() {
  if (mediaStream) {
    workletNode?.port.postMessage({ type: 'stop' });
    mediaStream.getTracks().forEach(t => t.stop());
    inputCtx?.close();
    mediaStream = null; btnMic.textContent = '🎙️ Start / Stop';
    return;
  }
  inputCtx = new AudioContext({ sampleRate: 16000 });
  await inputCtx.audioWorklet.addModule('./pcm-worklet.js');
  mediaStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const src = inputCtx.createMediaStreamSource(mediaStream);
  workletNode = new AudioWorkletNode(inputCtx, 'pcm-writer');
  workletNode.port.onmessage = (e) => {
    if (e.data?.type === 'chunk' && ws?.readyState === 1) {
      ws.send(JSON.stringify({ type: 'audio', data: e.data.base64 }));
    }
  };
  src.connect(workletNode);
  btnMic.textContent = '🛑 Stop Mic';
}

btnMic.addEventListener('click', async () => {
  await toggleMic();
});

btnInterrupt.addEventListener('click', () => {
  stopPlayback();
  if (ws?.readyState === 1) ws.send(JSON.stringify({ type: 'interrupt' }));
});
