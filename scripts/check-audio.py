"""
Analiza los WAV: detecta clics, cortes de bucle, silencios mal puestos,
verifica los fundamentales y mide la envolvente de los seis tonos vocales.
Uso: python3 scripts/check-audio.py

Hay dos clases de archivo:
  · de un tiro (tonos, palabras, guqin, cuerdas del qin): empiezan y acaban en cero;
  · en bucle (hold-N, pieza): no hace falta que acaben en cero, pero el salto
    al repetir tiene que ser del tamaño de un paso normal de la onda.
"""
import wave, struct, math, sys, os, glob

DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "audio")
LOOPING = {"pieza.wav", "hold-1.wav", "hold-2.wav", "hold-3.wav", "hold-4.wav", "hold-5.wav"}
EXPECTED = 67
LEVELS_HZ = {1: 110, 2: 131, 3: 165, 4: 196, 5: 220}
VOICE_CONTOURS = [(5, 5), (3, 5), (3, 3), (2, 1), (2, 3), (2, 2)]
problems = []


def read(path):
    w = wave.open(path)
    n = w.getnframes()
    raw = w.readframes(n)
    return [v / 32768.0 for v in struct.unpack("<%dh" % (len(raw) // 2), raw)], w.getframerate()


def estimate_pitch(samples, rate, at):
    """Estima el fundamental por autocorrelación en una ventana corta."""
    size = 4096
    start = round(at * rate)
    frame = samples[start:start + size]
    if len(frame) < size:
        return 0
    mean = sum(frame) / size
    frame = [sample - mean for sample in frame]
    lag = max(
        range(round(rate / 245), round(rate / 100) + 1),
        key=lambda delay: sum(
            frame[i] * frame[i + delay] for i in range(0, size - delay, 2)
        ),
    )
    return rate / lag


def expected_pitch(start, finish, at):
    u = at / 2.2
    smooth = u * u * (3 - 2 * u)
    return start * (finish / start) ** smooth


def rms(samples, rate, start, end):
    frame = samples[round(start * rate):round(end * rate)]
    return math.sqrt(sum(sample * sample for sample in frame) / len(frame)) if frame else 0


def analyse(name):
    x, rate = read(os.path.join(DIR, name))
    n = len(x)
    diffs = sorted(abs(x[i] - x[i - 1]) for i in range(1, n))
    p999 = diffs[int(len(diffs) * 0.999) - 1] if diffs else 0
    peak_jump = diffs[-1]
    peak = max(abs(v) for v in x)

    if name in LOOPING:
        # El empalme: última muestra -> primera. Tiene que parecer un paso más.
        seam = abs(x[0] - x[-1])
        if seam > max(p999 * 2.0, 0.02):
            problems.append(f"{name}: costura de bucle {seam:.3f} (paso normal {p999:.3f})")
    else:
        if abs(x[0]) > 1 / 32768:
            problems.append(f"{name}: primera muestra {x[0]:+.4f}, debería ser 0")
        if abs(x[-1]) > 1 / 32768:
            problems.append(f"{name}: última muestra {x[-1]:+.4f}, debería ser 0")

    # Clic: un salto mucho mayor que el paso habitual de esa misma onda.
    if p999 > 0 and peak_jump > p999 * 3.0 and peak_jump > 0.02:
        at = max(range(1, n), key=lambda i: abs(x[i] - x[i - 1]))
        problems.append(f"{name}: salto de {peak_jump:.3f} en t={at / rate:.2f}s (p99.9 {p999:.3f})")

    clipped = sum(1 for v in x if abs(v) > 0.999)
    if clipped:
        problems.append(f"{name}: {clipped} muestras al tope (recorte)")
    if peak < 0.05:
        problems.append(f"{name}: casi mudo (pico {peak:.3f})")
    if peak > 0.95:
        problems.append(f"{name}: demasiado alto (pico {peak:.3f})")

    mean = sum(x) / n
    if abs(mean) > 0.01:
        problems.append(f"{name}: componente continua {mean:+.4f}")

    return {"name": name, "dur": n / rate, "peak": peak}


files = sorted(os.path.basename(p) for p in glob.glob(os.path.join(DIR, "*.wav")))
if len(files) != EXPECTED:
    problems.append(f"hay {len(files)} WAV, se esperaban {EXPECTED}")

print(f"{len(files)} archivos\n")
print(f"{'archivo':16} {'dur':>6} {'pico':>6}  tipo")
for f in files:
    info = analyse(f)
    tag = "bucle" if f in LOOPING else "un tiro"
    print(f"{info['name']:16} {info['dur']:5.2f}s {info['peak']:6.2f}  {tag}")

envelopes = []
for number, (start_level, finish_level) in enumerate(VOICE_CONTOURS, 1):
    samples, rate = read(os.path.join(DIR, f"tone-{number}.wav"))
    duration = len(samples) / rate
    start_hz = LEVELS_HZ[start_level]
    finish_hz = LEVELS_HZ[finish_level]
    for at in (0.3, 1.1):
        measured = estimate_pitch(samples, rate, at)
        expected = expected_pitch(start_hz, finish_hz, at)
        if abs(measured - expected) > expected * 0.06:
            problems.append(
                f"tone-{number}.wav: fundamental {measured:.1f} Hz en {at:.1f}s, "
                f"se esperaban {expected:.1f} Hz"
            )

    attack_end = min(0.05, duration * 0.08)
    sustain = rms(samples, rate, 0.45, 0.50)
    release = min(0.85, duration * 0.38)
    release_mid = duration - release + release * 0.52
    attack_ratio = rms(samples, rate, 0, attack_end) / max(sustain, 1e-12)
    release_ratio = rms(samples, rate, release_mid, release_mid + 0.05) / max(sustain, 1e-12)
    tail_ratio = rms(samples, rate, duration - 0.15, duration - 0.10) / max(sustain, 1e-12)
    envelopes.append((attack_ratio, release_ratio, tail_ratio))
    if not 0.40 <= attack_ratio <= 0.80:
        problems.append(f"tone-{number}.wav: ataque/sustain {attack_ratio:.3f}, se esperaba 0.40–0.80")
    if not 0.03 <= release_ratio <= 0.20:
        problems.append(f"tone-{number}.wav: release/sustain {release_ratio:.3f}, se esperaba 0.03–0.20")
    if tail_ratio > 0.02:
        problems.append(f"tone-{number}.wav: cola/sustain {tail_ratio:.4f}, debería ser ≤0.02")

print()
if envelopes:
    print(
        "envolvente vocal: "
        f"ataque/sustain {min(v[0] for v in envelopes):.2f}–{max(v[0] for v in envelopes):.2f}, "
        f"release {min(v[1] for v in envelopes):.2f}–{max(v[1] for v in envelopes):.2f}, "
        f"cola {min(v[2] for v in envelopes):.4f}–{max(v[2] for v in envelopes):.4f}"
    )
if problems:
    print(f"{len(problems)} problemas:")
    for p in problems:
        print("  ✗", p)
    sys.exit(1)
print("sin clics, recortes ni cortes; pitch y envolvente de los seis tonos dentro del margen")
