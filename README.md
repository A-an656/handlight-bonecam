# Handlight, Bonecam and Mindcam

Three webcam toys that run in the browser. No build step, no server code, and the video never leaves your device.

| Handlight | Bonecam | Mindcam |
| --- | --- | --- |
| ![Glowing 3D shapes above a hand](assets/handlight.gif) | ![X-ray windows showing a skull and hand bones](assets/bonecam.gif) | ![A skull, brain and blood vessels over a face](assets/mindcam.gif) |

The clips show the built-in demo figure. Turn on your camera to use your own hands.

**Live:** https://a-an656.github.io/handlight-bonecam/

## Run it

The camera only works on `https` or `localhost`, so opening the file directly will not work.

```
python3 -m http.server 8000
```

Then open http://localhost:8000. You need an internet connection, because the tracking models are downloaded from Google and jsDelivr.

To put it online, open the repo's **Settings → Pages**, choose **Deploy from a branch**, then `main` and `/ (root)`. On GitHub's free plan the repo has to be public for that.

## Handlight

| Do this | Get this |
| --- | --- |
| Hold up 0 to 5 fingers | Orb, pyramid, diamond, cube, crystal, tesseract |
| Tilt or roll that hand | The shape turns with it |
| Open or close thumb and index on the other hand | The shape grows or shrinks |
| Make a fist with the other hand | A copy stays floating in the air |
| `C` | Change colours |

Knot, helix and Saturn are in the bar at the bottom.

## Bonecam

| Do this | Get this |
| --- | --- |
| Pinch, drag, let go | A new X-ray window (mouse and touch work too) |
| Pinch inside a window and drag | Move it. Let go while moving fast to throw it away |
| Pinch a corner | Resize it |
| Hold two fists, or press `S` | X-ray the whole picture |
| `C` | Clear all windows |

The skull and bones are 3D models posed to match your face and hands. It is a visual effect, not a medical tool.

## Mindcam

| Do this | Get this |
| --- | --- |
| Everything, Skull, Brain, Vessels (`1` to `4`) | Choose what you see. **Layers** lets you mix your own |
| Magnifier (`L`) | Whole head, a lens that follows your fingertip, or half and half |
| Talk or open your mouth | The brain lights up and the jaw moves |
| Look around | The eyes turn with yours |
| Size and Height in **Layers** | Line the skull up with your face |

This one is a visual effect too, not a medical tool.

All apps: `R` records a video, `P` takes a photo, `F` goes full screen.

## How it is made

- `shared/tracker.js`: MediaPipe hand and face tracking, smoothing, gesture reading
- `shared/skeleton.js`, `shared/mesh.js`: posing and loading the 3D bones
- `shared/gl.js`: a small WebGL 2 toolkit with bloom
- `shared/files.js`: downloads the tracking files with progress and keeps them on the device
- `shared/stage.js`: camera, demo mode, recording, controls
- `neon/shapes.js`: every shape is 256 line segments in 4D, so any shape can melt into any other
- `tools/build_bones.py`: sculpts the skeleton from maths into `assets/bones.bin`
- `tools/build_anatomy.py`: grows the brain folds and blood vessels into `assets/anatomy.bin`

## Third-party files

[MediaPipe Tasks Vision](https://www.npmjs.com/package/@mediapipe/tasks-vision) (Apache 2.0), Instrument Sans and Martian Mono (SIL Open Font License). Their licences are in `vendor/`.
