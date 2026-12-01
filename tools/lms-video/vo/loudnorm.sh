#!/usr/bin/env bash
# Two-pass EBU R128 normalisation of mix-raw.wav (mono) -> mix.wav (stereo, -16 LUFS, true peak -1.5 dB).
# Usage: loudnorm.sh DIR   (DIR holds mix-raw.wav; writes DIR/ln.json and DIR/mix.wav)
set -euo pipefail
D="$1"
ffmpeg -hide_banner -nostats -i "$D/mix-raw.wav" -af loudnorm=I=-16:TP=-1.5:LRA=7:print_format=json -f null - 2>&1 | sed -n '/{/,/}/p' > "$D/ln.json"
AF=$(python3 - "$D/ln.json" <<'PY'
import json, sys
m = json.load(open(sys.argv[1]))
print(f"loudnorm=I=-16:TP=-1.5:LRA=7:measured_I={m['input_i']}:measured_TP={m['input_tp']}:measured_LRA={m['input_lra']}:measured_thresh={m['input_thresh']}:offset={m['target_offset']}:linear=true:print_format=summary")
PY
)
ffmpeg -y -hide_banner -nostats -i "$D/mix-raw.wav" -af "$AF" -ar 48000 -ac 2 "$D/mix.wav" 2>&1 | grep -E "Output Integrated|Output True Peak|Output LRA" || true
