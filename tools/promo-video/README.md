# ALNAV DMS — 60-second promo video (how it was made)

Production record and source scripts for the ALNAV DMS promo, made 26–27 Nov 2026 in a Claude Code cloud session.
The **final cut is v4**: `ALNAV-DMS-promo-v4.mp4`, delivered in chat on 27 Nov 2026, plus `vo/ALNAV-DMS-promo.srt`.
The video files, card screenshots and frames are **not in git** because of their size. They were in the session
scratchpad and can be regenerated with the scripts below. Folder layout mirrors the original working folders, so the
relative paths in the scripts still work (`promo/`, `promo2/`, `vo/`).

## Final specification (v4)
- 60 s, 1920×1080, 30 fps, H.264 (CRF 21) + AAC 192 kb/s 48 kHz, loudness −14 LUFS (true peak −1.5 dB).
- English voice-over and English on-screen text (owner decision). Separate English SRT subtitles.
- Voice: Gemini TTS, voice **Algenib** (model `gemini-3.8-flash-tts`), chosen by the owner from samples Charon / Orus / Algenib.
- Sound bed: generated locally in `vo/mix.py`, not a music track. It has a dark ambient pad for the problem part and
  a brighter pad after the reveal, soft whooshes on every transition, low hits on the logo and end card, and ducking
  under the voice. A full music track was never added; see Open items.
- All app visuals are the **real app with fictional DEMO data**, with a small "Simulated data" label. They contain no
  real personnel or operational data, no flags, insignia, hull numbers or faces, and nothing about Admin.

## Story and timeline (v4, `promo2/scene2.html`)
| Time (s) | Scene | On-screen text |
|---|---|---|
| 0–14 | Problem: grainy navy gradient, kinetic words, then separate abstract panels scattered | Every watch. Every check. **By hand.** → Separate screens. Separate **systems.** → Nothing in one place. |
| 14–19.5 | Panels are pulled into the rotating 3D ALNAV mark ("INITIALIZING"), the name **ALNAV DMS** is revealed, and the camera passes through the mark | Until now. Meet ALNAV DMS. |
| 19.5–24 | Telemetry, tank and stock cards floating in 3D (heading value shown) | One ship. One app. Real time. |
| 24–30 | 3D ship model, cursor to "Main engine 2" | Every system, in real time. |
| 30–35 | Moving 3D ship from the app's DEMO navigation simulation (heading labelled "DEMO gyro"), compass, SOG/COG | Position & track, live. |
| 35–40 | Phone: fault form → list after "Report" + notification "Commander notified" | Report it. Everyone sees it. |
| 40–44 | Fuel / fresh-water tanks | Fuel & water, always current. |
| 44–50 | PHST daily order + Section C checklist ("Terlaksana") | The logbook, digital. |
| 50–55 | Roles (Commander, Officer, Operator, Viewer) and stock classes | Anytime. Anywhere. Secure. |
| 55–60 | End card: 3D mark on red, large white **ALNAV DMS**, "ALAMANG NAVAL DATA MANAGEMENT SYSTEM" | The whole ship, on one screen. |

The full narration (≈140 words) is in `vo/full.txt`. Segment placement and subtitles are in `SEG` in `vo/mix.py`.

## Owner directions that shaped it (keep for future edits)
1. The 90 s cinematic brief (`promo/PROMPT-HEYGEN-ALNAV-DMS.md`) was cut to **60 s**.
2. **No AI ship footage.** A Kie.ai MAGI-2 test shot added a red flag on the mast, and the owner said to focus only
   on the ALNAV DMS app and its features.
3. **v1 rejected ("jelek").** It was flat full-screen desktop recordings with small text. The owner then sent style
   references: "Mobile Apps Motion Graphics Ad" (Nikhil Mahesan) and a SaaS-explainer example. Both use a grainy
   gradient, big kinetic text and smooth overlapped transitions.
4. **Story:** sailors still record everything by hand, every piece of bridge equipment has its own separate display,
   and nothing can be monitored anytime, anywhere in real time. ALNAV DMS puts it all in one app.
5. **All VO and on-screen text in English.**
6. **"Real time" is allowed in the promo only**, by explicit owner request. The app itself still labels only GPS
   position as live.
7. **Remove everything about Admin** from the video: the Admin role, the Admin-device Master GPS row, the Class V
   Admin note, and the dashboard frames that show the Administration menu. The DEMO greeting is "Good morning, Officer".
8. **Show the ALNAV name and logo at the end**, but not as a raw white box pasted on. Make the intro and every
   transition smooth.
   - The official logo JPG has a white background, so it is unreadable on dark or red backgrounds.
   - The end card therefore uses the app's 3D mark plus the typed name. The official logo file was never altered.
9. **v4 fixes:** the 3D ship must move with a changing heading, which comes from the DEMO simulation and is never
   derived from COG. The phone screen must not be cropped.

## Pipeline
**v1 (rough cut, superseded): direct app captures + lower-thirds**
- `promo/demo.js` mocks Supabase in Playwright with a fictional DEMO dataset.
- `promo/scenes.js` holds navigation helpers; `promo/capture.js` does frame-accurate captures with a Playwright fake
  clock (24/12 fps).
- `promo/render_mg.js` + `promo/mg/mg.html` render the motion-graphics lower-thirds.
- `promo/assemble.py` builds the cut with ffmpeg.

**v2–v4 (final concept): one deterministic HTML scene**
- `promo/cards.js` takes sharp element screenshots (DSF 2) of app cards and writes them to `promo/cards/*.png`.
- `promo/navcap.js` records the moving 3D ship during the DEMO nav simulation (`promo/frames/navsim/`) and the two
  phone fault screens.
- `promo/intro-rt.js` and `promo/intro.js` record the app's loading intro. It was used in v2 and dropped in v3
  because the transition could not be made smooth.
- `promo2/scene2.html` is the whole video as one page with `window.__draw(ms)`: grainy gradient navy → red → light →
  red, centred kinetic headlines that rise, UI rising from below, and every change overlapped with blur (no hard cuts).
- `promo2/render.js` steps the page frame by frame with Playwright, then encodes with ffmpeg.

**Audio**
- `vo/tts.py` calls Gemini TTS and writes a WAV.
- The API key is never in code or chat. It is stored as an environment **network secret** (host
  `generativelanguage.googleapis.com`, header `x-goog-api-key`, no prefix) and injected by the proxy. A key that was
  once pasted into chat was refused and had to be revoked.
- The free tier allows about 3 requests per minute, and Lyria music is not available on the free tier
  (`vo/music.py` is kept for when it is).

## Re-render (from repo root; needs Node + Playwright Chromium + ffmpeg + Python 3 with numpy)
```bash
# 1. Run the app locally with mock env (the capture scripts open http://localhost:3100/)
cd src && NEXT_PUBLIC_SUPABASE_URL=https://mock.supabase.co NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=mock npx next dev -p 3100 &
# 2. Capture the app assets
cd tools/promo-video/promo && node cards.js && node navcap.js
# 3. Check stills, then render the 60 s picture
cd ../promo2 && SCENE=scene2.html node render.js stills 2,16,30,52
FPS=30 SCENE=scene2.html node render.js video 0 60 v4-raw.mp4
# 4. Voice-over (needs the Gemini network secret) and mix (+ SRT)
cd ../vo && python3 tts.py gemini-3.8-flash-tts Algenib full.txt full-Algenib.wav && python3 mix.py
#    If the VO is regenerated, re-measure the sentence start/end times in SEG (mix.py) before mixing.
# 5. Mux and normalise loudness
cd ../promo2 && ffmpeg -y -i v4-raw.mp4 -i ../vo/mix.wav -map 0:v -map 1:a -c:v libx264 -preset slow -crf 21 \
  -pix_fmt yuv420p -af loudnorm=I=-14:TP=-1.5:LRA=7 -c:a aac -b:a 192k -ar 48000 -movflags +faststart ALNAV-DMS-promo-v4.mp4
```

## Caveats for a new version
- The app UI has changed since November 2026. It now has an Indonesian UI, Kondisi Teknis, stock groups and the
  2.1.x modules.
  - The selectors in `scenes.js`, `cards.js` and `navcap.js` must be updated.
  - New card screenshots will show the current labels.
  - The web demo (KABUZEN, `?demo=local` offline engine) can replace the `demo.js` mocks.
- Still check every frame for the rules above: DEMO data only, no Admin, no flags or insignia, official logo untouched.

## Open items (not done)
- A full music track was never added. Options: Suno via Kie.ai once credits are topped up, or a licensed file
  supplied by the owner.
- A 9:16 (phone) version of the final concept was not made. Only v1 produced vertical lower-thirds.
