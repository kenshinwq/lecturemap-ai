// Records the voice and measures its loudness. The recording is sent once and is not stored anywhere.
const TYPES = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"];
const BITS = 32_000; // enough for speech, two minutes take about half a megabyte

export const canRecord = () => Boolean(navigator.mediaDevices?.getUserMedia && globalThis.MediaRecorder && TYPES.some((t) => MediaRecorder.isTypeSupported(t)));

const toBase64 = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(",") + 1));
  reader.onerror = () => reject(new Error("Запись не прочиталась. Попробуй ещё раз."));
  reader.readAsDataURL(blob);
});

export async function record() {
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
  catch { throw new Error("Нет доступа к микрофону. Разреши его в браузере или ответь текстом."); }
  const type = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
  const recorder = new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: BITS });
  const chunks = [];
  recorder.ondataavailable = (e) => chunks.push(e.data);
  const context = new AudioContext();
  const analyser = context.createAnalyser();
  analyser.fftSize = 512;
  context.createMediaStreamSource(stream).connect(analyser);
  const wave = new Uint8Array(analyser.fftSize);
  const release = () => { stream.getTracks().forEach((t) => t.stop()); if (context.state !== "closed") context.close(); };
  recorder.start();
  return {
    /** From 0 in silence to about 1 in loud speech. */
    level() {
      analyser.getByteTimeDomainData(wave);
      return Math.min(1, Math.sqrt(wave.reduce((sum, v) => sum + ((v - 128) / 128) ** 2, 0) / wave.length) * 5);
    },
    stop: () => new Promise((resolve, reject) => {
      recorder.onstop = () => { release(); toBase64(new Blob(chunks, { type })).then((audio) => resolve({ audio, type }), reject); };
      recorder.stop();
    }),
    cancel() { if (recorder.state !== "inactive") recorder.stop(); release(); },
  };
}
