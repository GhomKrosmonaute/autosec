import type { WorkerBridge } from "../../shared/api";

const bridge = (window as unknown as { autosecWorker: WorkerBridge }).autosecWorker;

let audio: AudioContext | null = null;
bridge.onSiren(async (seconds) => {
  await audio?.close();
  audio = null;
  if (seconds === 0) return;
  audio = new AudioContext();
  const tone = audio.createOscillator();
  const sweep = audio.createOscillator();
  const depth = audio.createGain();
  tone.type = "square";
  tone.frequency.value = 1100;
  sweep.frequency.value = 2.5;
  depth.gain.value = 450;
  sweep.connect(depth).connect(tone.frequency);
  tone.connect(audio.destination);
  tone.start();
  sweep.start();
  const mine = audio;
  setTimeout(() => {
    if (audio === mine) audio = null;
    if (mine.state !== "closed") void mine.close();
  }, seconds * 1000);
});

bridge.onPhoto(async () => {
  let stream: MediaStream | undefined;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 } } });
    const video = document.createElement("video");
    video.muted = true;
    video.srcObject = stream;
    await video.play();
    // The first frames are dark while the sensor adjusts.
    await new Promise((r) => setTimeout(r, 900));
    const canvas = document.createElement("canvas");
    canvas.width = Math.min(960, video.videoWidth);
    canvas.height = Math.round((canvas.width * video.videoHeight) / video.videoWidth);
    canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
    bridge.photoDone({ image: canvas.toDataURL("image/jpeg", 0.72).split(",")[1] });
  } catch (error) {
    const missing = error instanceof DOMException && error.name === "NotFoundError";
    bridge.photoDone({
      error: missing ? "aucune caméra sur ce PC" : "caméra occupée ou refusée par le système",
    });
  } finally {
    for (const track of stream?.getTracks() ?? []) track.stop();
  }
});
