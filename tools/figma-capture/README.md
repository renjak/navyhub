# figma-capture — ALNAV DMS screens into Figma as editable layers

Captures the web-demo dashboard (`?demo=local`, fictional demo data, offline engine) at four viewports and freezes
each render into one self-contained HTML document for the Figma MCP tool `html_to_figma`:

| Frame | Viewport |
|---|---|
| Dasbor — Desktop 1440 | 1440 × 900 |
| Dasbor — iPad mendatar 1180 | 1180 × 820 |
| Dasbor — iPad tegak 820 | 820 × 1180 |
| Dasbor — HP 390 | 390 × 844 |

How it works: every rendered element's computed style is inlined (only values that differ from the parent / the
browser default), `::before/::after` become spans, the logo and the WebGL 3D model become data-URI images, the app
fonts (Inter, Saira, DM Sans, Manrope) are embedded from `@fontsource` packages, text that renders on one line gets
`white-space:nowrap` (Figma's text metrics differ by a pixel or two), and each screen is one `.alnav-figma-screen`
element, which `html_to_figma` turns into one frame each. No scripts, no app code, no keys go into the HTML.

## Steps
1. Fonts (once): `mkdir -p fonts && cd fonts && npm init -y && npm i @fontsource/dm-sans@5 @fontsource/manrope@5 @fontsource/inter@5 @fontsource-variable/saira@5`
   (Google Fonts is blocked in the cloud container, so the app would otherwise render with fallback fonts.)
2. Optional real weather: save the current production `GET /api/weather` JSON (real BMKG data) as `weather.json`
   (or set `WEATHER_JSON`). Without it the Cuaca card shows "Data BMKG tidak dapat dimuat" (the container cannot reach BMKG).
3. Build and start the app (from `src/`): `NEXT_PUBLIC_SUPABASE_URL=https://mock.supabase.co NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=mock-key npm run build`
   then `npx next start -p 3730 -H 127.0.0.1` (mock values only; the demo uses the offline engine).
4. `node capture.cjs out` → `out/alnav-dasbor.html` (~3 MB) plus `out/live-*.png`.
5. Check fidelity offline: `node verify.cjs out && python3 diff.py out/` — on 30 Nov 2026 all four screens had identical
   sizes and ≤ 0.22 % differing pixels (the rest is the moving simulation values).
6. Figma: `html_to_figma` (fileKey, `cssSelector: ".alnav-figma-screen"`) returns a single-use `submitUrl` on
   `mcp.figma.com` (host must be allowed in the cloud environment's network settings);
   `curl -f -X POST "<submitUrl>" -H "Content-Type: text/html" --data-binary @out/alnav-dasbor.html`.
   Each call creates a new page in the file.

Limits seen: the Figma MCP server has a per-plan tool-call limit; on the Starter plan it was reached after ~10 calls
(30 Nov 2026). Plan the calls (create file, session, html_to_figma, one use_figma for naming/inventory) accordingly.
