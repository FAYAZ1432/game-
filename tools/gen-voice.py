# Renders Professor Youssef's lines to natural Arabic speech, offline, with the open Piper voice
# ar_JO-kareem-medium (https://huggingface.co/rhasspy/piper-voices, auto-diacritised by Piper's tashkeel).
# Input: tools/voice-lines.json (node tools/voice-lines.mjs). Output: audio/voice/<key>.mp3 + manifest.json
# with each clip's duration and a 25 Hz mouth envelope for lip sync. Clips already rendered are kept.
#   python -m venv .venv && .venv/bin/pip install piper-tts lameenc numpy
#   (download ar_JO-kareem-medium.onnx + .onnx.json from the link above)
#   .venv/bin/python tools/gen-voice.py /path/to/ar_JO-kareem-medium.onnx
import json, os, sys, io, wave
import numpy as np, lameenc
from piper import PiperVoice, SynthesisConfig

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'audio', 'voice')
os.makedirs(OUT, exist_ok=True)
voice = PiperVoice.load(sys.argv[1] if len(sys.argv) > 1 else 'ar_JO-kareem-medium.onnx')
cfg = SynthesisConfig(length_scale=1.1, noise_scale=0.55, noise_w_scale=0.7)   # calm, slightly slow professor
import re
# Pausal form (الوقف): no case ending before a pause or at the end of a sentence. A sukun on the last letter
# makes Piper drop the vowel its automatic diacritisation would add ("في الأحواضِ" -> "في الأحواضْ"),
# and a final tanween alif is read as a long a ("جيداً" -> "جيدا").
SUK = 'بتثجحخدذرزسشصضطظعغفقكلمنهة'
def pausal(t):
    t = re.sub(r'اً(?=\s*([.،؟!:؛,]|$))', 'ا', t)
    return re.sub(r'([' + SUK + r'])(?=\s*([.،؟!:؛,]|$))', lambda m: m.group(1) + '\u0652', t)
lines = json.load(open(os.path.join(ROOT, 'tools', 'voice-lines.json'), encoding='utf-8'))
man_path = os.path.join(OUT, 'manifest.json')
old = json.load(open(man_path, encoding='utf-8')).get('clips', {}) if os.path.exists(man_path) else {}
clips = {}
for n, item in enumerate(lines):
    key, text = item['key'], item['text']
    f = key + '.mp3'
    if key in old and os.path.exists(os.path.join(OUT, f)):
        clips[key] = old[key]; continue
    buf = io.BytesIO()
    with wave.open(buf, 'wb') as w:
        voice.synthesize_wav(pausal(text), w, syn_config=cfg)
    buf.seek(0)
    with wave.open(buf, 'rb') as w:
        sr = w.getframerate(); pcm = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32)
    # trim silence, 60 ms fades, gentle warmth (low shelf) and level to -16 dBFS-ish peak headroom
    nz = np.where(np.abs(pcm) > 300)[0]
    if len(nz): pcm = pcm[max(0, nz[0] - int(sr * 0.05)): nz[-1] + int(sr * 0.12)]
    fl = int(sr * 0.06); ramp = np.linspace(0, 1, fl)
    pcm[:fl] *= ramp; pcm[-fl:] *= ramp[::-1]
    pcm = pcm / max(1.0, np.max(np.abs(pcm))) * 26000
    hop = sr // 25
    env = [float(np.sqrt(np.mean(pcm[i:i + hop] ** 2))) for i in range(0, len(pcm), hop)]
    top = max(env) or 1.0
    e = ''.join(chr(48 + int(min(9, round(v / top * 9 * 1.15)))) for v in env)
    enc = lameenc.Encoder(); enc.set_bit_rate(48); enc.set_in_sample_rate(sr); enc.set_channels(1); enc.set_quality(2)
    data = enc.encode(pcm.astype(np.int16).tobytes()) + enc.flush()
    open(os.path.join(OUT, f), 'wb').write(data)
    clips[key] = {'f': f, 'd': round(len(pcm) / sr, 2), 'e': e}
    if n % 25 == 0: print(n, '/', len(lines), text[:40], flush=True)
json.dump({'voice': 'الأستاذ يوسف (Piper · ar_JO-kareem)', 'clips': clips}, open(man_path, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print('clips', len(clips), 'MB', round(sum(os.path.getsize(os.path.join(OUT, c['f'])) for c in clips.values()) / 1e6, 2))
