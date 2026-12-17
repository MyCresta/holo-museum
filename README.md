# HOLO-MUSEUM 3D

A head-tracked 3D holographic museum showcase set in a soaring cathedral gallery hall, powered by **Three.js**, **Johnny Lee Off-Axis Perspective Projection**, real high-res **CDN-streamed PBR `.glb` models** (zero self-hosting!), and local **MediaPipe Face & Hand Tracking**.

**Play Live:** https://mycresta.github.io/holo-museum/

## Features
- **True Off-Axis Hologram Window:** Tracks your head `(X, Y, Z)` via MediaPipe `FaceLandmarker` so leaning left, right, up, down, or closer lets you look around exhibits inside a vast open gallery hall.
- **6 High-Res CDN-Streamed 3D Exhibits (Zero Model Self-Hosting):**
  1. **🏮 Littlest Tokyo** — Draco-compressed animated Japanese street diorama with moving tram & spinning windmill
  2. **🐉 Crystal Jade Dragon** — KhronosGroup PBR volumetric refractive glass sculpture
  3. **👑 Queen Nefertiti** — High-resolution museum sculpture scan
  4. **🪖 Battle-Scarred Sci-Fi Helmet** — Photorealistic PBR metallic/emissive helmet
  5. **🦟 Mosquito in Amber** — Prehistoric insect suspended in translucent golden resin
  6. **🤖 Expressive Automaton** — Skeletal-animated interactive mech
- **Hands-Free Hand Gestures (`HandLandmarker`):**
  - **👋 Swipe Open Palm Left / Right:** Swap to previous / next exhibit
  - **👌 Single-Hand Pinch + Drag:** Grab & spin the exhibit in 3D
  - **👌👌 Two-Hand Pinch:** Pull apart / squeeze to zoom

## Local Development
```bash
npm install
npm run dev
```
