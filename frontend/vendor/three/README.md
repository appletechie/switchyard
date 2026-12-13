# Vendored Three.js (`three@0.179.1` / r179)

Local, 100% offline ES-module vendor bundle of Three.js for Switchyard's Real-Time 3D renderer.

## Why vendored?
Switchyard ships as a Tauri desktop app under strict CSP (`script-src 'self' http://127.0.0.1:*`).
All files in this directory use local relative `./` ES module imports with zero external CDN requests and zero bare `'three'` import specifiers (so no import map or bundler is required).

## Source & Version
- Package: `three@0.179.1` (MIT License — see `LICENSE`)
- Fetched from official npm release tarball: `https://registry.npmjs.org/three/-/three-0.179.1.tgz`

## Contents
- `three.module.min.js` + `three.core.min.js` — official minified ES module build
- `OrbitControls.js` — patched to import from `./three.module.min.js`
- `RoomEnvironment.js` — lightweight studio/IBL scene for `PMREMGenerator`, patched to `./three.module.min.js`
- `postprocessing.js` — barrel re-export for:
  - `EffectComposer.js`, `RenderPass.js`, `UnrealBloomPass.js`, `OutputPass.js`, `ShaderPass.js`
  - `MaskPass.js` (`MaskPass`, `ClearMaskPass`), `Pass.js` (`Pass`, `FullScreenQuad`)
  - `CopyShader.js`, `LuminosityHighPassShader.js`, `OutputShader.js`

## Usage
```js
import * as THREE from '../vendor/three/three.module.min.js';
import { OrbitControls } from '../vendor/three/OrbitControls.js';
import { RoomEnvironment } from '../vendor/three/RoomEnvironment.js';
import {
  EffectComposer,
  RenderPass,
  UnrealBloomPass,
  OutputPass,
  ShaderPass,
} from '../vendor/three/postprocessing.js';
```
