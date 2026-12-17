import { HoloTracker } from './holoTracker';
import { MuseumScene } from './museumScene';
import { EXHIBITS, type ExhibitId, type ViewMode } from './types';

const HAND_EDGES: Array<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

class HoloMuseumApp {
  private readonly stageContainer = document.getElementById('stage-container')!;
  private readonly museum: MuseumScene;
  private readonly tracker = new HoloTracker();

  private readonly videoEl = document.getElementById('webcam-video') as HTMLVideoElement;
  private readonly overlayCanvas = document.getElementById('overlay-canvas') as HTMLCanvasElement;
  private readonly overlayCtx = this.overlayCanvas.getContext('2d')!;
  private readonly pipPlaceholder = document.getElementById('pip-placeholder')!;
  private readonly pipDot = document.getElementById('pip-dot')!;
  private readonly pipStatus = document.getElementById('pip-status')!;
  private readonly gestureBadge = document.getElementById('gesture-badge')!;

  private readonly loaderPill = document.getElementById('loader-pill')!;
  private readonly loaderText = document.getElementById('loader-text')!;
  private readonly swipeToast = document.getElementById('swipe-toast')!;

  private readonly btnWebcam = document.getElementById('btn-webcam') as HTMLButtonElement;
  private readonly btnRecenter = document.getElementById('btn-recenter') as HTMLButtonElement;
  private readonly chkHands = document.getElementById('chk-hands') as HTMLInputElement;
  private readonly chkAutoRotate = document.getElementById('chk-autorotate') as HTMLInputElement;
  private readonly depthSlider = document.getElementById('depth-slider') as HTMLInputElement;
  private readonly depthVal = document.getElementById('depth-val')!;

  private readonly plaqueEra = document.getElementById('plaque-era')!;
  private readonly plaqueTitle = document.getElementById('plaque-title')!;
  private readonly plaqueTagline = document.getElementById('plaque-tagline')!;
  private readonly plaqueDesc = document.getElementById('plaque-desc')!;
  private readonly plaqueCredit = document.getElementById('plaque-credit')!;
  private readonly dockEl = document.getElementById('exhibit-dock')!;

  private currentIndex = 0;
  private dragging = false;
  private lastPointer = { x: 0, y: 0 };
  private lastFrameMs = performance.now();
  private swipeToastTimer: number | null = null;

  constructor() {
    this.museum = new MuseumScene(this.stageContainer);
    this.museum.onLoadingChange = (loading, label, error) => {
      if (error) {
        this.loaderPill.classList.remove('hidden');
        this.loaderText.textContent = error;
      } else if (loading) {
        this.loaderPill.classList.remove('hidden');
        this.loaderText.textContent = label ?? 'Loading 3D exhibit...';
      } else {
        this.loaderPill.classList.add('hidden');
      }
    };

    this.buildExhibitDock();
    this.selectExhibit(EXHIBITS[0].id);
    this.bindUI();
    requestAnimationFrame(this.loop);
  }

  private buildExhibitDock(): void {
    this.dockEl.innerHTML = '';
    EXHIBITS.forEach((ex, i) => {
      const btn = document.createElement('button');
      btn.className = 'dock-btn';
      btn.dataset.exhibit = ex.id;
      btn.innerHTML = `<span>${ex.icon}</span><span>${i + 1}. ${ex.shortLabel}</span>`;
      btn.addEventListener('click', () => this.selectExhibit(ex.id));
      this.dockEl.appendChild(btn);
    });

    const resetBtn = document.createElement('button');
    resetBtn.className = 'dock-btn reset-btn';
    resetBtn.title = 'Reset rotation & zoom';
    resetBtn.textContent = '↺ Reset';
    resetBtn.addEventListener('click', () => {
      this.museum.resetExhibitTransform(EXHIBITS[this.currentIndex].id);
      this.tracker.recenterHead();
    });
    this.dockEl.appendChild(resetBtn);
  }

  private bindUI(): void {
    // Webcam On/Off toggle
    this.btnWebcam.addEventListener('click', async () => {
      if (this.tracker.getState().cameraActive) {
        this.tracker.stopWebcam();
        this.btnWebcam.textContent = '📷 Enable Head & Hand Tracking';
        this.btnWebcam.classList.remove('active-live');
        this.btnWebcam.classList.add('primary');
        this.btnRecenter.classList.add('hidden');
        this.pipPlaceholder.classList.remove('hidden');
        return;
      }

      this.btnWebcam.disabled = true;
      this.btnWebcam.textContent = 'Loading Face + Hand AI...';
      const ok = await this.tracker.startWebcam(this.videoEl);
      this.btnWebcam.disabled = false;

      if (ok) {
        this.btnWebcam.textContent = '🟢 Tracking Live (Turn Off)';
        this.btnWebcam.classList.remove('primary');
        this.btnWebcam.classList.add('active-live');
        this.btnRecenter.classList.remove('hidden');
        this.pipPlaceholder.classList.add('hidden');
      } else {
        this.btnWebcam.textContent = '📷 Retry Webcam';
      }
    });

    this.btnRecenter.addEventListener('click', () => {
      this.tracker.recenterHead();
    });

    document.querySelectorAll<HTMLButtonElement>('#view-mode-toggle .mini-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.view as ViewMode;
        this.museum.setViewMode(mode);
        document.querySelectorAll('#view-mode-toggle .mini-pill').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
      });
    });

    this.chkHands.addEventListener('change', () => {
      this.tracker.setHandsEnabled(this.chkHands.checked);
    });

    this.chkAutoRotate.addEventListener('change', () => {
      this.museum.setAutoRotate(this.chkAutoRotate.checked);
    });

    this.depthSlider.addEventListener('input', () => {
      const val = Number(this.depthSlider.value) / 100;
      this.museum.setDepthStrength(val);
      this.depthVal.textContent = `${val.toFixed(2)}×`;
    });

    // Keyboard shortcuts 1-6, Left/Right arrows, R to reset
    window.addEventListener('keydown', (e) => {
      const num = Number(e.key);
      if (num >= 1 && num <= EXHIBITS.length) {
        this.selectExhibit(EXHIBITS[num - 1].id);
      } else if (e.key === 'ArrowRight') {
        this.cycleExhibit(1);
      } else if (e.key === 'ArrowLeft') {
        this.cycleExhibit(-1);
      } else if (e.key.toLowerCase() === 'r') {
        this.museum.resetExhibitTransform(EXHIBITS[this.currentIndex].id);
        this.tracker.recenterHead();
      }
    });

    // Mouse parallax preview + drag-to-spin + wheel-to-zoom
    window.addEventListener('pointermove', (e) => {
      this.tracker.setMouseParallax(
        e.clientX / Math.max(1, window.innerWidth),
        e.clientY / Math.max(1, window.innerHeight)
      );
      if (this.dragging) {
        const dx = (e.clientX - this.lastPointer.x) / 140;
        const dy = (e.clientY - this.lastPointer.y) / 140;
        this.museum.applyInteractiveDelta(dx, dy, 0);
        this.lastPointer = { x: e.clientX, y: e.clientY };
      }
    });

    this.stageContainer.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.lastPointer = { x: e.clientX, y: e.clientY };
    });
    window.addEventListener('pointerup', () => {
      this.dragging = false;
    });
    this.stageContainer.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.museum.applyInteractiveDelta(0, 0, -Math.sign(e.deltaY) * 0.08);
      },
      { passive: false }
    );
  }

  private cycleExhibit(dir: -1 | 1, fromGesture = false): void {
    const nextIdx = (this.currentIndex + dir + EXHIBITS.length) % EXHIBITS.length;
    const next = EXHIBITS[nextIdx];
    this.selectExhibit(next.id);
    if (fromGesture) {
      this.showSwipeToast(`${dir > 0 ? '👉' : '👈'} ${next.icon} ${next.title}`);
    }
  }

  private showSwipeToast(text: string): void {
    this.swipeToast.textContent = text;
    this.swipeToast.classList.remove('hidden');
    if (this.swipeToastTimer !== null) window.clearTimeout(this.swipeToastTimer);
    this.swipeToastTimer = window.setTimeout(() => {
      this.swipeToast.classList.add('hidden');
      this.swipeToastTimer = null;
    }, 1150);
  }

  private selectExhibit(id: ExhibitId): void {
    const idx = EXHIBITS.findIndex((e) => e.id === id);
    this.currentIndex = idx >= 0 ? idx : 0;
    const info = EXHIBITS[this.currentIndex];
    void this.museum.loadExhibit(info.id);

    this.plaqueEra.textContent = info.era;
    this.plaqueTitle.textContent = info.title;
    this.plaqueTagline.textContent = info.tagline;
    this.plaqueDesc.textContent = info.description;
    this.plaqueCredit.textContent = info.credit;

    this.dockEl.querySelectorAll<HTMLButtonElement>('.dock-btn[data-exhibit]').forEach((b) => {
      b.classList.toggle('active', b.dataset.exhibit === info.id);
    });
  }

  private drawSensorPiP(): void {
    const st = this.tracker.getState();
    const w = this.overlayCanvas.width;
    const h = this.overlayCanvas.height;
    this.overlayCtx.clearRect(0, 0, w, h);

    this.pipDot.classList.toggle('live', st.head.detected);
    this.pipStatus.textContent = st.statusText;

    this.gestureBadge.classList.remove('grab');
    if (!st.cameraActive) {
      this.gestureBadge.textContent = 'MOUSE PREVIEW';
    } else if (st.hand.mode === 'grab-rotate') {
      this.gestureBadge.textContent = '👌 GRAB SPIN';
      this.gestureBadge.classList.add('grab');
    } else if (st.hand.mode === 'two-hand-zoom') {
      this.gestureBadge.textContent = '👌👌 ZOOM';
      this.gestureBadge.classList.add('grab');
    } else if (st.hand.mode === 'swipe-next' || st.hand.mode === 'swipe-prev') {
      this.gestureBadge.textContent = '👋 SWIPE SWAP';
      this.gestureBadge.classList.add('grab');
    } else if (st.head.detected) {
      this.gestureBadge.textContent = `HEAD Z:${st.head.z.toFixed(2)}`;
    } else {
      this.gestureBadge.textContent = 'SEARCHING...';
    }

    if (st.facePreview) {
      const f = st.facePreview;
      this.overlayCtx.strokeStyle = '#38bdf8';
      this.overlayCtx.lineWidth = 2;
      this.overlayCtx.beginPath();
      this.overlayCtx.arc(f.x * w, f.y * h, 14, 0, Math.PI * 2);
      this.overlayCtx.stroke();

      this.overlayCtx.fillStyle = '#eab308';
      for (const eye of [f.leftEye, f.rightEye]) {
        this.overlayCtx.beginPath();
        this.overlayCtx.arc(eye.x * w, eye.y * h, 3.5, 0, Math.PI * 2);
        this.overlayCtx.fill();
      }
    }

    for (const hand of st.hand.rawMirroredHands) {
      this.overlayCtx.strokeStyle = hand.pinching ? '#facc15' : '#22c55e';
      this.overlayCtx.lineWidth = 2;
      for (const [a, b] of HAND_EDGES) {
        const pa = hand.landmarks[a];
        const pb = hand.landmarks[b];
        this.overlayCtx.beginPath();
        this.overlayCtx.moveTo(pa.x * w, pa.y * h);
        this.overlayCtx.lineTo(pb.x * w, pb.y * h);
        this.overlayCtx.stroke();
      }
    }
  }

  private loop = (nowMs: number): void => {
    requestAnimationFrame(this.loop);

    try {
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
      this.lastFrameMs = nowMs;

      const state = this.tracker.update(dt, nowMs);

      // Hands-free open-palm swipe left/right -> switch exhibit!
      if (state.hand.swipeDir !== 0) {
        this.cycleExhibit(state.hand.swipeDir, true);
      }

      // Pinch grab-rotate & two-hand zoom
      if (
        state.hand.rotYawDelta !== 0 ||
        state.hand.rotPitchDelta !== 0 ||
        state.hand.scaleDelta !== 0
      ) {
        this.museum.applyInteractiveDelta(
          state.hand.rotYawDelta,
          state.hand.rotPitchDelta,
          state.hand.scaleDelta
        );
      }

      this.museum.update(dt, state.head);
      this.drawSensorPiP();
    } catch (err) {
      console.error('HoloMuseum frame recovered:', err);
    }
  };
}

new HoloMuseumApp();
