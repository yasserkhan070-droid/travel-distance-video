// Records the story frame by frame into an MP4, inside the browser.
import { Muxer, ArrayBufferTarget } from '../vendor/mp4-muxer.mjs';

export const canExport = () => 'VideoEncoder' in window && 'VideoFrame' in window;

async function pickVideo(w, h, fps) {
  const base = { width: w, height: h, framerate: fps, bitrate: 10_000_000 };
  for (const [codec, mux] of [['avc1.640032', 'avc'], ['avc1.640028', 'avc'], ['avc1.4d0032', 'avc'], ['avc1.420032', 'avc'], ['vp09.00.50.08', 'vp9'], ['av01.0.09M.08', 'av1']]) {
    const c = { ...base, codec, ...(mux === 'avc' ? { avc: { format: 'avc' } } : {}) };
    try { if ((await VideoEncoder.isConfigSupported(c)).supported) return { c, mux }; } catch { /* try the next one */ }
  }
  throw new Error('This browser cannot make videos. Open this page in Chrome or Edge on a computer.');
}
async function pickAudio(rate) {
  if (!('AudioEncoder' in window)) return null;
  for (const [codec, mux] of [['mp4a.40.2', 'aac'], ['opus', 'opus']]) {
    const c = { codec, sampleRate: rate, numberOfChannels: 2, bitrate: 160_000 };
    try { if ((await AudioEncoder.isConfigSupported(c)).supported) return { c, mux }; } catch { /* try the next one */ }
  }
  return null;
}

/** Fits a track to the video: loops it if needed and fades the end. */
export async function fitMusic(arrayBuffer, seconds, loop) {
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * 48000), 48000);
  const buf = await ctx.decodeAudioData(arrayBuffer.slice(0)), g = ctx.createGain(); g.connect(ctx.destination);
  const s = ctx.createBufferSource(); s.buffer = buf; s.connect(g);
  if (buf.duration < seconds) { s.loop = true; s.loopStart = loop ? loop[0] : 0; s.loopEnd = loop ? loop[1] : buf.duration; }
  g.gain.setValueAtTime(1, Math.max(0, seconds - 2)); g.gain.linearRampToValueAtTime(0, seconds - .05); s.start();
  return ctx.startRendering();
}

export async function exportVideo({ stage, seconds, fps = 30, music, onProgress, signal }) {
  const { canvas } = stage, video = await pickVideo(canvas.width, canvas.height, fps), audio = music ? await pickAudio(48000) : null;
  const muxer = new Muxer({
    target: new ArrayBufferTarget(), fastStart: 'in-memory', firstTimestampBehavior: 'offset',
    video: { codec: video.mux, width: canvas.width, height: canvas.height, frameRate: fps },
    ...(audio ? { audio: { codec: audio.mux, sampleRate: 48000, numberOfChannels: 2 } } : {}),
  });
  let failed = null;
  const enc = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: e => { failed = e; } }); enc.configure(video.c);
  const N = Math.round(seconds * fps); let slow = 0;
  stage.labels.clear();
  for (let i = 0; i < N; i++) {
    if (signal?.aborted) { enc.close(); throw new DOMException('Stopped', 'AbortError'); }
    if (failed) throw failed;
    // if the map server is unreachable, stop waiting long for every frame
    if (!await stage.settle(i / fps, slow > 5 ? 150 : 9000)) slow++;
    stage.draw(i / fps, { steady: i === 0 });
    const f = new VideoFrame(canvas, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) });
    enc.encode(f, { keyFrame: i % (fps * 2) === 0 }); f.close();
    while (enc.encodeQueueSize > 5) await new Promise(r => setTimeout(r, 4));
    if (i % 5 === 0) { onProgress?.(i / N); await new Promise(r => setTimeout(r)); }
  }
  await enc.flush(); enc.close();
  if (audio) {
    const ae = new AudioEncoder({ output: (c, m) => muxer.addAudioChunk(c, m), error: e => { failed = e; } }); ae.configure(audio.c);
    const L = music.getChannelData(0), Rr = music.getChannelData(music.numberOfChannels > 1 ? 1 : 0), step = 4800;
    for (let i = 0; i < L.length; i += step) {
      const n = Math.min(step, L.length - i), d = new Float32Array(n * 2); d.set(L.subarray(i, i + n), 0); d.set(Rr.subarray(i, i + n), n);
      const a = new AudioData({ format: 'f32-planar', sampleRate: 48000, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round(i * 1e6 / 48000), data: d }); ae.encode(a); a.close();
    }
    await ae.flush(); ae.close();
  }
  if (failed) throw failed;
  muxer.finalize(); onProgress?.(1);
  return { blob: new Blob([muxer.target.buffer], { type: 'video/mp4' }), codec: video.c.codec, sound: audio?.c.codec || null, missingMap: slow };
}
