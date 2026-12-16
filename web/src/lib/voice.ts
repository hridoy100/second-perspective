// Browser side of voice: recording a short clip for speak-to-type, and a live WebRTC connection to the OpenAI
// Realtime API for the "Talk it through" conversation. The server only hands out a short-lived key; audio goes
// from the browser straight to OpenAI.

export const voiceSupported = () =>
  typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined";
export const liveVoiceSupported = () => voiceSupported() && typeof RTCPeerConnection !== "undefined";

export function micErrorMessage(e: unknown) {
  const name = e instanceof DOMException ? e.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "The microphone is blocked. Allow it in your browser, or keep typing.";
  if (name === "NotFoundError") return "No microphone was found. You can keep typing.";
  return e instanceof Error && e.message ? e.message : "Could not use the microphone.";
}

export async function getMic(): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
}

/** Records from the microphone until stop() is called. */
export class Recorder {
  private chunks: Blob[] = [];
  private rec: MediaRecorder;
  readonly mime: string;
  constructor(private stream: MediaStream) {
    const preferred = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
    this.mime = preferred.find((m) => MediaRecorder.isTypeSupported(m)) ?? "";
    this.rec = new MediaRecorder(stream, this.mime ? { mimeType: this.mime } : undefined);
    this.rec.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    this.rec.start();
  }
  stop(): Promise<Blob> {
    return new Promise((resolve) => {
      this.rec.onstop = () => {
        this.stream.getTracks().forEach((t) => t.stop());
        resolve(new Blob(this.chunks, { type: this.rec.mimeType || this.mime || "audio/webm" }));
      };
      if (this.rec.state !== "inactive") this.rec.stop();
      else this.rec.onstop(new Event("stop"));
    });
  }
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = "";
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Server events the page uses. Unknown events are ignored. */
export type RealtimeEvent = { type: string; transcript?: string; delta?: string; item_id?: string; error?: { message?: string } };

export type RealtimeCall = { send: (event: object) => void; close: () => void };

/** Opens a live conversation over WebRTC with a short-lived key. Resolves once the event channel is open. */
export async function connectRealtime(token: string, mic: MediaStream, onEvent: (e: RealtimeEvent) => void): Promise<RealtimeCall> {
  const pc = new RTCPeerConnection();
  const speaker = new Audio();
  speaker.autoplay = true;
  pc.ontrack = (e) => {
    speaker.srcObject = e.streams[0];
  };
  mic.getAudioTracks().forEach((t) => pc.addTrack(t, mic));
  const channel = pc.createDataChannel("oai-events");
  channel.onmessage = (m) => {
    try {
      onEvent(JSON.parse(m.data));
    } catch {
      /* ignore malformed events */
    }
  };
  const close = () => {
    try {
      channel.close();
    } catch { /* already closed */ }
    pc.close();
    mic.getTracks().forEach((t) => t.stop());
    speaker.srcObject = null;
  };
  try {
    const opened = new Promise<void>((resolve, reject) => {
      channel.onopen = () => resolve();
      setTimeout(() => reject(new Error("The voice connection timed out.")), 15000);
    });
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    const res = await fetch("https://api.openai.com/v1/realtime/calls", {
      method: "POST",
      body: offer.sdp,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/sdp" },
    });
    if (!res.ok) throw new Error("Could not connect the voice conversation.");
    await pc.setRemoteDescription({ type: "answer", sdp: await res.text() });
    await opened;
  } catch (e) {
    close();
    throw e;
  }
  return {
    send: (event) => channel.readyState === "open" && channel.send(JSON.stringify(event)),
    close,
  };
}
