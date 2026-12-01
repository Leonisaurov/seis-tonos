"""
Analiza los WAV y detecta clics, cortes de bucle y silencios mal puestos.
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
problems = []


def read(path):
    w = wave.open(path)
    n = w.getnframes()
    raw = w.readframes(n)
    return [v / 32768.0 for v in struct.unpack("<%dh" % (len(raw) // 2), raw)], w.getframerate()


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

print()
if problems:
    print(f"{len(problems)} problemas:")
    for p in problems:
        print("  ✗", p)
    sys.exit(1)
print("sin clics, sin recortes, sin cortes")
