import {
  FaceLandmarker,
  FilesetResolver,
  HandLandmarker,
  type NormalizedLandmark,
} from '@mediapipe/tasks-vision';
import { type HandGestureDelta, type HeadPose, type HoloTrackerState } from './types';
import { PlayerLock, inFrame } from './playerLock';

export class HoloTracker {
  private faceLandmarker: FaceLandmarker | null = null;
  private handLandmarker: HandLandmarker | null = null;
  private readonly face = new PlayerLock();
  private videoEl: HTMLVideoElement | null = null;
  private stream: MediaStream | null = null;
  private loading = false;
  private lastVideoTime = -1;
  private lastInferMs = 0;
  private hasNewVideoFrame = false;
  private vfcHandle: number | null = null;
  private slowFaceGpuFrames = 0;
  private slowHandGpuFrames = 0;
  private lastTs = 0;
  private handFrameSkip = 0;
  private faceErrors = 0;
  private handErrors = 0;
  private faceDelegate: 'GPU' | 'CPU' = 'GPU';
  private handDelegate: 'GPU' | 'CPU' = 'GPU';

  private handsEnabled = true;

  // Head calibration baseline
  private headCal = { initialized: false, cx: 0.5, cy: 0.48, eyeDist: 0.14 };
  private smoothHead: HeadPose = { x: 0, y: 0, z: 1.0, detected: false };

  // Hand gesture previous-frame state
  private prevPinchPos: { x: number; y: number } | null = null;
  private prevTwoHandDist: number | null = null;
  private palmHistory: Array<{ x: number; t: number }> = [];
  private lastSwipeMs = 0;

  // Mouse fallback head parallax
  private mouseHead = { x: 0, y: 0 };

  private state: HoloTrackerState = {
    cameraActive: false,
    faceReady: false,
    handReady: false,
    handsEnabled: true,
    head: { x: 0, y: 0, z: 1, detected: false },
    hand: this.emptyHandDelta(),
    facePreview: null,
    statusText: 'Enable webcam for real 3D holographic head tracking (or move mouse to preview!)',
    error: null,
  };

  private emptyHandDelta(): HandGestureDelta {
    return {
      handsDetected: 0,
      pinchingHands: 0,
      mode: 'idle',
      rotYawDelta: 0,
      rotPitchDelta: 0,
      scaleDelta: 0,
      swipeDir: 0,
      rawMirroredHands: [],
    };
  }

  public getState(): HoloTrackerState {
    return this.state;
  }

  public setHandsEnabled(enabled: boolean): void {
    this.handsEnabled = enabled;
    this.state.handsEnabled = enabled;
    if (!enabled) {
      this.prevPinchPos = null;
      this.prevTwoHandDist = null;
      this.palmHistory = [];
      this.state.hand = this.emptyHandDelta();
    } else if (this.state.cameraActive && !this.handLandmarker) {
      void this.loadHandModel();
    }
  }

  public setMouseParallax(nx: number, ny: number): void {
    // nx, ny in 0..1 -> -1..+1
    this.mouseHead.x = clamp((nx - 0.5) * 1.8, -1, 1);
    this.mouseHead.y = clamp((0.5 - ny) * 1.4, -1, 1);
  }

  public recenterHead(): void {
    this.headCal.initialized = false;
  }

  private async loadFaceModel(forceCpu = false): Promise<void> {
    const base = import.meta.env.BASE_URL;
    const vision = await FilesetResolver.forVisionTasks(`${base}wasm`);
    if (this.faceLandmarker) {
      try {
        this.faceLandmarker.close();
      } catch {
        // ignore
      }
      this.faceLandmarker = null;
    }
    const build = async (delegate: 'GPU' | 'CPU') => {
      this.faceDelegate = delegate;
      return FaceLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: `${base}models/face_landmarker.task`,
          delegate,
        },
        runningMode: 'VIDEO',
        numFaces: 2,
        minFaceDetectionConfidence: 0.35,
        minFacePresenceConfidence: 0.45,
        minTrackingConfidence: 0.45,
      });
    };
    const isFirefox = /firefox/i.test(navigator.userAgent);
    if (forceCpu || isFirefox) {
      this.faceLandmarker = await build('CPU');
    } else {
      try {
        this.faceLandmarker = await build('GPU');
      } catch {
        this.faceLandmarker = await build('CPU');
      }
    }
    this.faceErrors = 0;
    this.slowFaceGpuFrames = 0;
    this.state.faceReady = true;
  }

  private async loadHandModel(forceCpu = false): Promise<void> {
    const base = import.meta.env.BASE_URL;
    const vision = await FilesetResolver.forVisionTasks(`${base}wasm`);
    if (this.handLandmarker) {
      try {
        this.handLandmarker.close();
      } catch {
        // ignore
      }
      this.handLandmarker = null;
    }
    const build = async (delegate: 'GPU' | 'CPU') => {
      this.handDelegate = delegate;
      return HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: `${base}models/hand_landmarker.task`,
          delegate,
        },
        runningMode: 'VIDEO',
        numHands: 2,
        minHandDetectionConfidence: 0.35,
        minHandPresenceConfidence: 0.45,
        minTrackingConfidence: 0.45,
      });
    };
    const isFirefox = /firefox/i.test(navigator.userAgent);
    if (forceCpu || isFirefox) {
      this.handLandmarker = await build('CPU');
    } else {
      try {
        this.handLandmarker = await build('GPU');
      } catch {
        this.handLandmarker = await build('CPU');
      }
    }
    this.handErrors = 0;
    this.slowHandGpuFrames = 0;
    this.state.handReady = true;
  }

  public async startWebcam(videoEl: HTMLVideoElement): Promise<boolean> {
    if (this.loading) return false;
    this.loading = true;
    this.videoEl = videoEl;
    this.state.error = null;
    this.state.statusText = 'Requesting webcam & loading Face + Hand AI...';

    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('Webcam API unavailable in this browser.');
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 960 },
          height: { ideal: 540 },
          frameRate: { ideal: 30 },
          facingMode: 'user',
        },
        audio: false,
      });

      this.stream = stream;
      videoEl.srcObject = stream;
      videoEl.playsInline = true;
      videoEl.muted = true;
      await videoEl.play();

      // Keep the preview and normalized overlay in the same camera coordinates.
      videoEl.parentElement!.style.aspectRatio = `${videoEl.videoWidth} / ${videoEl.videoHeight}`;
      this.startVideoFramePump(videoEl);
      this.state.cameraActive = true;

      await this.loadFaceModel();
      if (this.handsEnabled) {
        await this.loadHandModel();
      }

      this.recenterHead();
      this.state.statusText = 'Head tracking live! Move your head to look around the 3D exhibit!';
      return true;
    } catch (err) {
      this.stopWebcam();
      const msg = err instanceof Error ? err.message : String(err);
      this.state.error = msg;
      this.state.statusText = `Camera unavailable: ${msg}`;
      return false;
    } finally {
      this.loading = false;
    }
  }

  private startVideoFramePump(videoEl: HTMLVideoElement): void {
    this.stopVideoFramePump();
    this.face.reset();
    this.lastVideoTime = -1;
    this.lastInferMs = 0;
    this.hasNewVideoFrame = false;
    const vAny = videoEl as HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: () => void) => number;
    };
    if (typeof vAny.requestVideoFrameCallback === 'function') {
      const onFrame = () => {
        this.hasNewVideoFrame = true;
        if (this.videoEl === videoEl && this.stream) {
          this.vfcHandle = vAny.requestVideoFrameCallback!(onFrame);
        }
      };
      this.vfcHandle = vAny.requestVideoFrameCallback(onFrame);
    }
  }

  private stopVideoFramePump(): void {
    if (this.vfcHandle !== null && this.videoEl) {
      const vAny = this.videoEl as HTMLVideoElement & {
        cancelVideoFrameCallback?: (handle: number) => void;
      };
      if (typeof vAny.cancelVideoFrameCallback === 'function') {
        try {
          vAny.cancelVideoFrameCallback(this.vfcHandle);
        } catch {
          // ignore
        }
      }
    }
    this.vfcHandle = null;
    this.hasNewVideoFrame = false;
  }

  public stopWebcam(): void {
    this.stopVideoFramePump();
    if (this.stream) {
      for (const t of this.stream.getTracks()) t.stop();
      this.stream = null;
    }
    if (this.videoEl) this.videoEl.srcObject = null;
    this.state.cameraActive = false;
    this.smoothHead.detected = false;
    this.state.facePreview = null;
    this.processHands([]);
    this.state.hand = this.emptyHandDelta();
    this.state.statusText = 'Webcam off — move mouse for parallax preview';
  }

  public update(dt: number, nowMs: number): HoloTrackerState {
    // Reset per-frame hand motion deltas
    this.state.hand.rotYawDelta = 0;
    this.state.hand.rotPitchDelta = 0;
    this.state.hand.scaleDelta = 0;
    this.state.hand.swipeDir = 0;

    if (
      !this.state.cameraActive ||
      !this.videoEl ||
      this.videoEl.readyState < 2 ||
      this.videoEl.videoWidth <= 0 ||
      this.videoEl.videoHeight <= 0
    ) {
      // Smooth mouse-parallax fallback when camera is off
      const blend = 1 - Math.exp(-8 * dt);
      this.smoothHead.x += (this.mouseHead.x - this.smoothHead.x) * blend;
      this.smoothHead.y += (this.mouseHead.y - this.smoothHead.y) * blend;
      this.smoothHead.z += (1.0 - this.smoothHead.z) * blend;
      this.smoothHead.detected = false;
      this.state.head = { ...this.smoothHead };
      return this.state;
    }

    if (nowMs - this.lastInferMs > 250) {
      this.smoothHead.detected = false;
      this.state.facePreview = null;
      this.processHands([]);
    }
    const vTime = this.videoEl.currentTime;
    const usesVfc = this.vfcHandle !== null;
    const shouldInfer = usesVfc
      ? this.hasNewVideoFrame
      : vTime !== this.lastVideoTime;

    if (shouldInfer) {
      this.hasNewVideoFrame = false;
      this.lastVideoTime = vTime;
      // Filters and velocities run on camera time, independent of display refresh.
      const frameDt = Math.min(0.15, (nowMs - this.lastInferMs) / 1000);
      this.lastInferMs = nowMs;
      const ts = Math.max(this.lastTs + 1, Math.floor(nowMs));
      this.lastTs = ts;

      // 1. Face Head Tracking (every video frame)
      if (this.faceLandmarker) {
        try {
          const t0 = performance.now();
          const faceRes = this.faceLandmarker.detectForVideo(this.videoEl, ts);
          const faceMs = performance.now() - t0;
          this.faceErrors = 0;
          if (this.faceDelegate === 'GPU') {
            if (faceMs > 140) {
              this.slowFaceGpuFrames += 1;
              if (this.slowFaceGpuFrames >= 25) {
                this.slowFaceGpuFrames = 0;
                void this.loadFaceModel(true);
              }
            } else {
              this.slowFaceGpuFrames = 0;
            }
          }
          const face = this.face.select(faceRes.faceLandmarks, nowMs);
          if (face) {
            this.processFace(face, frameDt);
          } else {
            this.smoothHead.detected = false;
            this.state.facePreview = null;
            this.state.statusText = 'Face not detected — look toward the camera';
          }
        } catch (err) {
          this.faceErrors += 1;
          console.warn('FaceLandmarker error:', err);
          if (this.faceErrors >= 3 && this.faceDelegate === 'GPU') {
            void this.loadFaceModel(true);
          }
        }
      }

      // 2. Bonus Hand Pinch / Grab / Push Tracking (runs every 2nd video frame to stay ultra-lightweight!)
      this.handFrameSkip = (this.handFrameSkip + 1) % 2;
      if (this.handsEnabled && this.handLandmarker && this.handFrameSkip === 0) {
        try {
          const handTs = ts + 1;
          this.lastTs = handTs;
          const t0 = performance.now();
          const handRes = this.handLandmarker.detectForVideo(this.videoEl, handTs);
          const handMs = performance.now() - t0;
          this.handErrors = 0;
          if (this.handDelegate === 'GPU') {
            if (handMs > 140) {
              this.slowHandGpuFrames += 1;
              if (this.slowHandGpuFrames >= 25) {
                this.slowHandGpuFrames = 0;
                void this.loadHandModel(true);
              }
            } else {
              this.slowHandGpuFrames = 0;
            }
          }
          this.processHands(handRes.landmarks.filter((hand) => inFrame(hand[0]) && inFrame(hand[9])));
        } catch (err) {
          this.handErrors += 1;
          console.warn('HandLandmarker error:', err);
          if (this.handErrors >= 3 && this.handDelegate === 'GPU') {
            void this.loadHandModel(true);
          }
        }
      }
    }

    this.state.head = { ...this.smoothHead };
    return this.state;
  }

  private processFace(lms: NormalizedLandmark[], dt: number): void {
    // Bridge between eyes (#168), outer eye corners (#33, #263)
    const bridge = lms[168] ?? lms[1];
    const eyeA = lms[33];
    const eyeB = lms[263];
    if (!bridge || !eyeA || !eyeB) return;

    const mx = 1 - bridge.x;
    const my = bridge.y;
    const aspect = this.videoEl!.videoWidth / this.videoEl!.videoHeight;
    const eyeDist = Math.hypot(eyeB.x - eyeA.x, (eyeB.y - eyeA.y) / aspect);

    if (!Number.isFinite(mx) || !Number.isFinite(my) || !Number.isFinite(eyeDist) || eyeDist < 0.012) {
      return;
    }

    if (!this.headCal.initialized) {
      this.headCal.cx = clamp(mx, 0.25, 0.75);
      this.headCal.cy = clamp(my, 0.22, 0.78);
      this.headCal.eyeDist = clamp(eyeDist, 0.025, 0.35);
      this.headCal.initialized = true;
    }

    // Map natural head sway across camera into [-1..+1] hologram range
    const rawX = clamp((mx - this.headCal.cx) / 0.24, -1.25, 1.25);
    const rawY = clamp((this.headCal.cy - my) / 0.20, -1.0, 1.0);
    // Closer face -> larger eyeDist -> smaller Z (< 1.0)
    const rawZ = clamp(this.headCal.eyeDist / Math.max(0.03, eyeDist), 0.58, 1.55);

    const speed = Math.hypot(rawX - this.smoothHead.x, rawY - this.smoothHead.y) / Math.max(dt, 0.008);
    const cutoff = 7.0 + Math.min(20, speed * 5.0);
    const alpha = 1 - Math.exp(-cutoff * Math.max(dt, 0.008));

    this.smoothHead.x += (rawX - this.smoothHead.x) * alpha;
    this.smoothHead.y += (rawY - this.smoothHead.y) * alpha;
    this.smoothHead.z += (rawZ - this.smoothHead.z) * (1 - Math.exp(-5.5 * Math.max(dt, 0.008)));
    this.smoothHead.detected = true;

    this.state.facePreview = {
      x: mx,
      y: my,
      leftEye: { x: 1 - eyeA.x, y: eyeA.y },
      rightEye: { x: 1 - eyeB.x, y: eyeB.y },
    };

    if (this.state.hand.mode === 'idle') {
      this.state.statusText = 'Head locked! Lean left, right, up, or closer to peek around!';
    }
  }

  private processHands(hands: NormalizedLandmark[][]): void {
    const hd = this.state.hand;
    hd.handsDetected = hands.length;
    hd.rawMirroredHands = [];
    hd.mode = 'idle';

    if (hands.length === 0) {
      hd.pinchingHands = 0;
      this.prevPinchPos = null;
      this.prevTwoHandDist = null;
      this.palmHistory = [];
      return;
    }

    const aspect = this.videoEl!.videoWidth / this.videoEl!.videoHeight;
    const parsed = hands.map((lms) => {
      const wrist = lms[0];
      const thumbTip = lms[4];
      const indexTip = lms[8];
      const middleMcp = lms[9];
      const palmSize = Math.max(0.04, Math.hypot((middleMcp.x - wrist.x) * aspect, middleMcp.y - wrist.y));
      const pinchDist = Math.hypot((thumbTip.x - indexTip.x) * aspect, thumbTip.y - indexTip.y);
      const pinching = pinchDist / palmSize < 0.42;

      const pinchCenter = {
        x: 1 - (thumbTip.x + indexTip.x) * 0.5,
        y: (thumbTip.y + indexTip.y) * 0.5,
      };
      const palmCenter = {
        x: 1 - middleMcp.x,
        y: middleMcp.y,
      };

      hd.rawMirroredHands.push({
        pinching,
        landmarks: lms.map((p) => ({ x: 1 - p.x, y: p.y })),
      });

      return { pinching, pinchCenter, palmCenter };
    });

    const pinched = parsed.filter((h) => h.pinching);
    hd.pinchingHands = pinched.length;

    // 1. TWO-HAND PINCH -> Zoom / Scale exhibit bigger or smaller!
    if (pinched.length >= 2) {
      hd.mode = 'two-hand-zoom';
      const dist = Math.hypot(
        pinched[1].pinchCenter.x - pinched[0].pinchCenter.x,
        pinched[1].pinchCenter.y - pinched[0].pinchCenter.y
      );
      if (this.prevTwoHandDist !== null) {
        hd.scaleDelta = clamp((dist - this.prevTwoHandDist) * 2.8, -0.18, 0.18);
      }
      this.prevTwoHandDist = dist;
      this.prevPinchPos = null;
      this.palmHistory = [];
      this.state.statusText = '👌👌 Two-Hand Pinch: Pull apart to zoom in, squeeze to shrink!';
      return;
    }

    this.prevTwoHandDist = null;

    // 2. SINGLE-HAND PINCH -> Grab & Spin exhibit in 3D!
    if (pinched.length === 1) {
      hd.mode = 'grab-rotate';
      const p = pinched[0].pinchCenter;
      if (this.prevPinchPos !== null) {
        hd.rotYawDelta = clamp((p.x - this.prevPinchPos.x) * 5.2, -0.35, 0.35);
        hd.rotPitchDelta = clamp((p.y - this.prevPinchPos.y) * 3.2, -0.25, 0.25);
      }
      this.prevPinchPos = { ...p };
      this.palmHistory = [];
      this.state.statusText = '👌 Hand Grab active: Drag to rotate the 3D exhibit!';
      return;
    }

    this.prevPinchPos = null;

    // 3. OPEN-PALM SWIPE LEFT/RIGHT -> Swap to Next / Previous Museum Exhibit!
    // Detection order can swap between frames. Never interpret two open
    // hands exchanging places in the result array as a swipe.
    if (parsed.length !== 1) {
      this.palmHistory = [];
      return;
    }
    const now = performance.now();
    const palmX = parsed[0].palmCenter.x;
    this.palmHistory.push({ x: palmX, t: now });
    // Keep only recent 280ms of palm positions
    while (this.palmHistory.length > 0 && now - this.palmHistory[0].t > 280) {
      this.palmHistory.shift();
    }

    if (this.palmHistory.length >= 3 && now - this.lastSwipeMs > 1100) {
      const oldest = this.palmHistory[0];
      const dx = palmX - oldest.x;
      const dtSec = Math.max(0.04, (now - oldest.t) / 1000);
      const velocity = dx / dtSec;
      if (Math.abs(dx) > 0.22 && Math.abs(velocity) > 0.95) {
        this.lastSwipeMs = now;
        this.palmHistory = [];
        if (dx > 0) {
          hd.swipeDir = 1;
          hd.mode = 'swipe-next';
          this.state.statusText = '👉 Hand Swipe Right -> Next Exhibit!';
        } else {
          hd.swipeDir = -1;
          hd.mode = 'swipe-prev';
          this.state.statusText = '👈 Hand Swipe Left -> Previous Exhibit!';
        }
      }
    }
  }
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}
