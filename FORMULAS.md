# 📐 AntennaLab — Engineering & Formula Reference

This is the **single source of truth** for every formula, constant and limit
equation used by the engine. It is meant to be *audited against the code*: each
entry shows the math, the **exact Python expression**, the file it lives in, and
the literature source. When you change a formula, change it in **three** places
and keep them in sync: the code, its test, and this document.

> All maths render on GitHub. Internal links jump between the table of contents,
> the formula entries, the code files and the [references](#12-references).

---

## Code map (doc ↔ source)

| Topic | Source file | Function |
| --- | --- | --- |
| Constants, types | [engine/base.py](engine/base.py) | `C`, `Field`, `Output`, `Note`, `CalcResult` |
| Unit conversion | [engine/units.py](engine/units.py) | `to_hz`, `parse_frequency` |
| Wavelength | [engine/calculators/wavelength.py](engine/calculators/wavelength.py) | `Wavelength.calculate` |
| Dipole | [engine/calculators/dipole.py](engine/calculators/dipole.py) | `Dipole.calculate` |
| Monopole | [engine/calculators/monopole.py](engine/calculators/monopole.py) | `Monopole.calculate` |
| Patch geometry + feed | [engine/calculators/microstrip_patch.py](engine/calculators/microstrip_patch.py) | `MicrostripPatch.calculate`, `microstrip_width_over_height` |
| Yagi-Uda | [engine/calculators/yagi.py](engine/calculators/yagi.py) | `YagiUda.calculate` |
| Helical | [engine/calculators/helical.py](engine/calculators/helical.py) | `Helical.calculate` |
| Pyramidal horn | [engine/calculators/horn.py](engine/calculators/horn.py) | `PyramidalHorn.calculate` |
| Linear array | [engine/calculators/array.py](engine/calculators/array.py) | `LinearArray.calculate` |
| Warning engine | [engine/warnings.py](engine/warnings.py) | `patch_warnings` |
| Substrate data | [engine/materials.json](engine/materials.json) | — |
| Band presets | [engine/bands.json](engine/bands.json) | — |
| Validation | [tests/test_calculators.py](tests/test_calculators.py) | — |

## Table of contents

1. [Conventions and constants](#1-conventions-and-constants)
2. [Wavelength calculator](#2-wavelength-calculator)
3. [Half-wave dipole](#3-half-wave-dipole)
4. [Quarter-wave monopole](#4-quarter-wave-monopole)
5. [Microstrip patch: geometry](#5-microstrip-patch-geometry)
6. [Microstrip patch: feed and impedance](#6-microstrip-patch-feed-and-impedance)
7. [Warning engine: boundary equations](#7-warning-engine-boundary-equations)
8. [Substrate library](#8-substrate-library)
9. [Frequency band presets](#9-frequency-band-presets)
10. [Validation](#10-validation)
11. [Adding or updating a formula](#11-adding-or-updating-a-formula)
12. [Yagi-Uda array](#12-yagi-uda-array)
13. [Helical antenna (axial mode)](#13-helical-antenna-axial-mode)
14. [Pyramidal horn](#14-pyramidal-horn)
15. [Linear array](#15-linear-array)
16. [Radiation patterns and return loss](#16-radiation-patterns-and-return-loss)
17. [References](#17-references)

---

## 1. Conventions and constants

| Symbol | Meaning | Value / unit |
| --- | --- | --- |
| `c` (`C` in code) | speed of light, **exact** | `299 792 458` m/s |
| `f` | frequency | Hz (internal) |
| `λ₀` | free-space wavelength | m (internal), mm (output) |
| `εr` | substrate relative permittivity | unitless |
| `h` | substrate height | mm (input) → m (internal) |
| `Z₀` | target characteristic impedance | Ω |

**Unit contract** — `calculate(inputs)` receives `frequency` in **Hz** (the UI
converts GHz/MHz), `h` in **mm**, impedance in **Ω**. The engine works in **SI
(metre)** internally and returns display units (**mm**, **Ω**). Using the exact
`c` (not `3e8`) is what makes results match online calculators. → [engine/base.py](engine/base.py)

---

## 2. Wavelength calculator

**Free-space wavelength and fractions.** Inputs: `frequency`, `velocity_factor`
(default `1.0`; `<1` inside a medium/cable).

$$\lambda = v_f\,\frac{c}{f}, \qquad \frac{\lambda}{2}, \qquad \frac{\lambda}{4}$$

```python
lam = vf * C / f          # metre
# outputs (mm): lam*1000 (λ),  lam*500 (λ/2),  lam*250 (λ/4)
```

→ [wavelength.py](engine/calculators/wavelength.py) · Source: [Kraus](#ref-kraus), [Balanis](#ref-balanis)

---

## 3. Half-wave dipole

Resonant half-wave dipole. Inputs: `frequency`, `k` (end-effect shortening
factor, default `0.95`, range `0.80–1.0`). A real thin-wire dipole resonates at
≈ `0.95 · λ/2`.

$$L_{\text{total}} = k\,\frac{\lambda}{2}, \qquad L_{\text{arm}} = \frac{L_{\text{total}}}{2}$$

```python
lam   = C / f
total = k * lam / 2
# arm = total / 2
```

→ [dipole.py](engine/calculators/dipole.py) · Source: [Kraus](#ref-kraus), [Balanis](#ref-balanis)

---

## 4. Quarter-wave monopole

Quarter-wave monopole over a ground plane. Inputs: `frequency`, `k` (default
`0.95`).

$$L = k\,\frac{\lambda}{4}, \qquad r_{\text{gnd,min}} \approx \frac{\lambda}{4}$$

```python
lam    = C / f
length = k * lam / 4
# ground_radius = lam*250 mm  (≈ λ/4)
```

→ [monopole.py](engine/calculators/monopole.py) · Source: [Kraus](#ref-kraus), [Balanis](#ref-balanis)

---

## 5. Microstrip patch: geometry

Rectangular patch, **transmission-line model**. Inputs: `frequency`, `er`, `h`.
All four equations below are the industry-standard Hammerstad/Balanis set.

**5.1 Patch width** (efficient-radiator condition)

$$W = \frac{c}{2f}\sqrt{\frac{2}{\epsilon_r+1}}$$

```python
W = (C / (2 * f)) * math.sqrt(2 / (er + 1))
```

**5.2 Effective permittivity** — *valid for `W/h ≥ 1`*, which always holds for a
patch. The `W/h < 1` correction term `+0.04(1−W/h)²` is **omitted** (never reached).

$$\epsilon_{\text{eff}} = \frac{\epsilon_r+1}{2} + \frac{\epsilon_r-1}{2}\left(1+\frac{12h}{W}\right)^{-1/2}$$

```python
eps_eff = (er + 1) / 2 + (er - 1) / 2 * (1 + 12 * h / W) ** -0.5
```

**5.3 Fringing length extension ΔL**

$$\Delta L = 0.412\,h\,\frac{(\epsilon_{\text{eff}}+0.3)\left(\frac{W}{h}+0.264\right)}{(\epsilon_{\text{eff}}-0.258)\left(\frac{W}{h}+0.8\right)}$$

```python
dL = 0.412 * h * ((eps_eff + 0.3) * (W / h + 0.264)) \
               / ((eps_eff - 0.258) * (W / h + 0.8))
```

**5.4 Physical length** — fringing makes the patch look electrically longer, so
subtract `2·ΔL`.

$$L = \frac{c}{2f\sqrt{\epsilon_{\text{eff}}}} - 2\,\Delta L$$

```python
L = C / (2 * f * math.sqrt(eps_eff)) - 2 * dL
```

**5.5 Recommended ground plane** — patch + `6h` margin per side.

$$W_g = W + 6h, \qquad L_g = L + 6h$$

```python
gw, gl = W + 6 * h, L + 6 * h
```

→ [microstrip_patch.py](engine/calculators/microstrip_patch.py) · Source: [Balanis §14](#ref-balanis), [Hammerstad](#ref-hammerstad)

---

## 6. Microstrip patch: feed and impedance

First-order feed design. Input: `target_impedance` `Z₀` (default `50` Ω).

**6.1 Slot conductance and edge resistance** — single-slot model, **mutual
conductance `G₁₂` neglected** (overestimates `R_in` by ~10–30 %; a first
estimate only).

$$G_1 = \begin{cases}\frac{1}{90}\left(\frac{W}{\lambda_0}\right)^2 & W/\lambda_0 < 1\\[4pt]\frac{1}{120}\left(\frac{W}{\lambda_0}\right) & W/\lambda_0 \ge 1\end{cases} \qquad R_{\text{in}}(0) = \frac{1}{2G_1}$$

```python
w_lam  = W / lam0
G1     = (1 / 90) * w_lam ** 2 if w_lam < 1 else (1 / 120) * w_lam
r_edge = 1 / (2 * G1)
```

**6.2 Inset-feed depth** — solve `R_in(y₀) = R_in(0)·cos²(πy₀/L)` for `y₀`. If
`Z₀ ≥ R_in(0)`, no inset is possible → feed at the edge (`y₀ = 0`).

$$y_0 = \frac{L}{\pi}\,\arccos\!\sqrt{\frac{Z_0}{R_{\text{in}}(0)}}$$

```python
if z0 < r_edge:
    y0 = (L / math.pi) * math.acos(math.sqrt(z0 / r_edge))
else:
    y0 = 0.0
```

**6.3 Feed-line width** — microstrip `W/h` synthesis for `Z₀` (Wheeler/Hammerstad).
The branch is chosen by the **resulting** strip `W/h`, not by any patch
dimension. `feed_width = (W/h)·h`.

$$B = \frac{377\pi}{2 Z_0\sqrt{\epsilon_r}}$$

$$\frac{W}{h}\bigg|_{\text{wide}} = \frac{2}{\pi}\left[B-1-\ln(2B-1)+\frac{\epsilon_r-1}{2\epsilon_r}\left(\ln(B-1)+0.39-\frac{0.61}{\epsilon_r}\right)\right] \quad(\text{use if} \ge 2)$$

$$A = \frac{Z_0}{60}\sqrt{\frac{\epsilon_r+1}{2}}+\frac{\epsilon_r-1}{\epsilon_r+1}\left(0.23+\frac{0.11}{\epsilon_r}\right), \qquad \frac{W}{h}\bigg|_{\text{narrow}} = \frac{8e^A}{e^{2A}-2}$$

```python
B = 377 * math.pi / (2 * z0 * math.sqrt(er))
wh = (2 / math.pi) * (B - 1 - math.log(2 * B - 1)
      + (er - 1) / (2 * er) * (math.log(B - 1) + 0.39 - 0.61 / er))
if wh >= 2:
    return wh
A = (z0 / 60) * math.sqrt((er + 1) / 2) + (er - 1) / (er + 1) * (0.23 + 0.11 / er)
return 8 * math.exp(A) / (math.exp(2 * A) - 2)
```

> ⚠️ **Audit note:** the `(εr-1)/(εr+1)` grouping in `A` is parenthesised on
> purpose — `(er-1)/er + 1` (a common bug) gives a wrong line width.

**6.4 Radiation efficiency** — radiation / conductor / dielectric Q split (copper σ = 5.8e7 S/m):

$$Q_c = h\sqrt{\pi f \mu_0 \sigma}, \quad \frac{1}{Q_d}=\tan\delta, \quad Q_{rad}=\frac{c\sqrt{\epsilon_{eff}}}{4fh}, \quad e=\frac{Q_{loss}}{Q_{loss}+Q_{rad}}$$

FR-4 ≈ 55 %, low-loss PTFE ≈ 99 %. → `_patch_efficiency` in [microstrip_patch.py](engine/calculators/microstrip_patch.py).

**6.5 Tolerance sweep** — fix the design at f₀ (constant W, L), perturb εr and h, recompute
`f_res = c / (2√εeff·(L+2ΔL))`. Reported as MHz shift per +0.1 εr and per +0.1 mm h
(`MicrostripPatch.sensitivity`, API `/sensitivity/{name}`).

**Exports** — `/export/{name}/dxf` (KiCad/CAD via ezdxf) and `/export/{name}/openems`
(a runnable FDTD script). See [export.py](export.py).

→ [microstrip_patch.py](engine/calculators/microstrip_patch.py) · Source: [Balanis §14](#ref-balanis) (6.1–6.2), [Pozar-ME](#ref-pozar-me) (6.3)

---

## 7. Warning engine: boundary equations

`patch_warnings(f, er, h, W, L, tan_d, max_freq_ghz)` returns a list of
severity-tagged `Note`s. `f` in Hz; `h, W, L` in metre.
→ [warnings.py](engine/warnings.py)

| # | Severity | Trigger | Equation |
| --- | --- | --- | --- |
| 1 | 🛑 CRITICAL | `f > fc(TE1)` (only if `εr>1`) | `fc = c/(4h√(εr−1))` |
| 2 | ⚠️ WARNING | `h > h_max` | `h_max = 0.06·λ₀/√εr` |
| 3 | ⚠️ WARNING | `f > max_freq_ghz·1e9` | datasheet limit (per substrate) |
| 4 | ℹ️ INFO | `εr > 9` | narrow bandwidth |
| 5 | ℹ️ INFO | `ka < 0.5` | `a = ½√(W²+L²)`, `k = 2π/λ₀` |

**7.1 TE1 surface-wave cutoff** — above it, power leaks into the first
higher-order surface-wave mode (the `TM₀` mode has no cutoff and is always present).

$$f_{c}(\mathrm{TE_1}) = \frac{c}{4h\sqrt{\epsilon_r-1}}$$

**7.2 Substrate thickness rule** — εr-aware design guideline.

$$h \le \frac{0.06\,\lambda_0}{\sqrt{\epsilon_r}}$$

**7.3 Substrate frequency limit** — data-driven from each material's
`recommended_max_freq_ghz` ([§8](#8-substrate-library)).

**7.4 High permittivity** — narrow impedance bandwidth when `εr > 9`.

**7.5 Chu–McLean electrically-small check** — `a` = radius of the smallest
sphere enclosing the patch, from its **in-plane** dimensions `W, L` (not `h`).
The minimum radiation Q the warning alludes to:

$$a = \tfrac{1}{2}\sqrt{W^2+L^2}, \quad ka = \frac{2\pi}{\lambda_0}a, \qquad Q_{\min} = \frac{1}{(ka)^3} + \frac{1}{ka}$$

```python
a  = 0.5 * math.sqrt(W ** 2 + L ** 2)
ka = (2 * math.pi / lam0) * a          # INFO if ka < 0.5
```

Source: [Pozar-ME](#ref-pozar-me) (7.1), [Pozar-92](#ref-pozar-92) (7.2), [McLean](#ref-mclean) (7.5), [Balanis](#ref-balanis) (7.4)

---

## 8. Substrate library

Schema per entry in [engine/materials.json](engine/materials.json):
`dielectric_constant` (εr), `loss_tangent` (tanδ), `recommended_max_freq_ghz`,
`standard_thicknesses_mm`. Loaded as `Substrate` dataclasses.
→ [engine/materials.py](engine/materials.py)

| Substrate | εr | tanδ | ≤ f (GHz) | Standard h (mm) |
| --- | --- | --- | --- | --- |
| FR-4 (Standard) | 4.4 | 0.0200 | 3 | 0.51, 0.8, 1.6 |
| Rogers RT/duroid 5880 | 2.2 | 0.0009 | 40 | 0.254, 0.508, 0.787 |
| Rogers RO4350B | 3.48 | 0.0037 | 20 | 0.168, 0.254, 0.508, 0.762, 1.524 |
| Rogers RO3003 | 3.0 | 0.0010 | 30 | 0.254, 0.508, 0.762, 1.524 |
| Taconic RF-35 | 3.5 | 0.0019 | 20 | 0.254, 0.508, 0.762, 1.524 |
| Taconic TLY-5 | 2.2 | 0.0009 | 30 | 0.127, 0.254, 0.508, 0.787 |
| Arlon IsoClad 917 | 2.33 | 0.0013 | 20 | 0.254, 0.508, 0.762, 1.524 |
| Alumina (Al₂O₃) | 9.8 | 0.0001 | 30 | 0.254, 0.635, 1.0 |
| Air | 1.0006 | 0.0 | 100 | — |

> Values are typical datasheet figures (Rogers / Taconic / Arlon). For
> production, verify against the exact laminate datasheet.

---

## 9. Frequency band presets

Schema per entry in [engine/bands.json](engine/bands.json): `frequency_mhz`
(converted to Hz on load). Presets only fill the frequency field; manual entry
stays available. → [engine/bands.py](engine/bands.py)

| Preset | Frequency | Preset | Frequency |
| --- | --- | --- | --- |
| NFC / RFID HF | 13.56 MHz | Wi-Fi 2.4 GHz | 2450 MHz |
| LoRa 433 (Asia) | 433 MHz | Bluetooth / BLE | 2450 MHz |
| LoRa 868 (EU) | 868 MHz | 5G n78 | 3500 MHz |
| LoRa / ISM 915 (US) | 915 MHz | Wi-Fi 5 GHz | 5500 MHz |
| GSM 900 | 900 MHz | Wi-Fi / ISM 5.8 GHz | 5800 MHz |
| GPS L1 | 1575.42 MHz | Wi-Fi 6E (6 GHz) | 6500 MHz |

---

## 10. Validation

The patch implementation reproduces the **Balanis** worked example
(RT/duroid 5880, `f = 10 GHz`, `εr = 2.2`, `h = 1.588 mm`), asserted in
[tests/test_calculators.py](tests/test_calculators.py):

| Quantity | Balanis | AntennaLab |
| --- | --- | --- |
| W | 11.86 mm | 11.85 mm |
| εeff | 1.972 | 1.972 |
| ΔL | 0.81 mm | 0.81 mm |
| L | 9.06 mm | 9.05 mm |

Run all checks: `pytest -q` (currently **19/19**).

---

## 11. Adding or updating a formula

Keep code, test and this doc in lock-step:

1. **Code** — edit the relevant file in [engine/](engine/). New antenna? Add a
   module in `engine/calculators/` with `@register` and import it in that
   package's `__init__.py`. New warning? Append a `Note` in
   [warnings.py](engine/warnings.py).
2. **Test** — add/adjust an assertion in
   [tests/test_calculators.py](tests/test_calculators.py); validate against a
   textbook value or a trusted online calculator where possible.
3. **Doc** — add the entry here: math + exact Python line + units + validity +
   a [reference](#17-references). Update the [code map](#code-map-doc--source)
   and [table of contents](#table-of-contents).

Checklist for any formula entry: ✅ symbols defined · ✅ units stated · ✅
validity range / assumptions · ✅ code snippet matches source · ✅ reference cited.

---

## 12. Yagi-Uda array

Design-rule starting dimensions — Yagi-Uda is **empirical** (no exact closed
form). Inputs: `frequency`, `n_directors`, `reflector_spacing` (λ),
`director_spacing` (λ). → [yagi.py](engine/calculators/yagi.py)

$$\text{reflector} \approx 0.495\lambda, \quad \text{driven} \approx 0.473\lambda, \quad \text{director} \approx 0.44\lambda$$

$$\text{boom}_\lambda = s_{\text{refl}} + n_{\text{dir}}\,s_{\text{dir}}, \qquad N_{\text{el}} = 2 + n_{\text{dir}}, \qquad G_{\text{dBi}} \approx 10\log_{10}(8\,\text{boom}_\lambda)$$

```python
boom_lam = rs + nd * ds
gain = 10 * math.log10(8 * boom_lam)
```

> ⚠️ The gain is a rough estimate; refine element lengths with the NBS TN 688
> tables or a MoM solver (4nec2). Source: [Viezbicke](#ref-viezbicke), [Balanis](#ref-balanis) Ch. 10.

---

## 13. Helical antenna (axial mode)

Axial (end-fire) mode helix (Kraus). Inputs: `frequency`, `turns` N,
`pitch_angle` α, `circumference_ratio` C/λ. → [helical.py](engine/calculators/helical.py)

$$C = \tfrac{C}{\lambda}\,\lambda, \quad D = \frac{C}{\pi}, \quad S = C\tan\alpha, \quad A = N S$$

$$G_{\text{dBi}} \approx 10\log_{10}\!\Big(6.2\left(\tfrac{C}{\lambda}\right)^2 N \tfrac{S}{\lambda}\Big), \quad \text{HPBW} \approx \frac{52}{\frac{C}{\lambda}\sqrt{N S/\lambda}}\,[\text{deg}], \quad R_{\text{in}} \approx 140\tfrac{C}{\lambda}\,[\Omega]$$

```python
gain = 10 * math.log10(6.2 * c_lam ** 2 * n * s_lam)
hpbw = 52 / (c_lam * math.sqrt(n * s_lam))
r_in = 140 * c_lam
```

> Valid for axial mode: `0.75 ≤ C/λ ≤ 1.33`, pitch `12–14°` (warned otherwise).
> The Kraus gain over-estimates by ~1 dB. Source: [Kraus](#ref-kraus).

---

## 14. Pyramidal horn

Optimum-gain quick design from a target gain (aperture efficiency ε_ap ≈ 0.51,
long-horn approximation L_E ≈ L_H ≈ L). Inputs: `frequency`, `target_gain` (dBi).
→ [horn.py](engine/calculators/horn.py)

$$g = 10^{G_0/10}, \quad L = \frac{g\,\lambda}{0.51\cdot 4\pi\sqrt{6}}, \quad a_1=\sqrt{3\lambda L}, \quad b_1=\sqrt{2\lambda L}$$

$$G = \epsilon_{ap}\,\frac{4\pi}{\lambda^2}\,a_1 b_1 \qquad (\epsilon_{ap}=0.51)$$

```python
L  = g * lam / (0.51 * 4 * math.pi * math.sqrt(6))
a1 = math.sqrt(3 * lam * L);  b1 = math.sqrt(2 * lam * L)
```

> A full pyramidal design balances L_E = L_H via the feed-waveguide match
> (iterative); this is a first-cut optimum-gain estimate. Source: [Balanis](#ref-balanis) Ch. 13.

---

## 15. Linear array

Uniform analysis + Dolph-Chebyshev synthesis. Inputs: `frequency`, `n_elements`,
`spacing` (λ), `scan_angle`, `sidelobe_db`. → [array.py](engine/calculators/array.py)

$$d = s\lambda, \quad D_{\text{unif}} \approx 2N\frac{d}{\lambda}, \quad \text{HPBW} \approx \frac{0.886\,\lambda}{Nd}, \quad d < \frac{\lambda}{1+|\sin\theta_0|}\ (\text{no grating lobes})$$

Dolph-Chebyshev weights via `scipy.signal.windows.chebwin(N, SLL)`; taper
efficiency `η = (Σwᵢ)² / (N·Σwᵢ²)`, so `D_cheby = η · D_unif`.

```python
w = chebwin(n, at=sll)
taper_eff = (w.sum() ** 2) / (n * (w ** 2).sum())
```

> Side-lobe reduction trades directivity (η < 1). Source: [Balanis](#ref-balanis) Ch. 6, [Dolph](#ref-dolph).

---

## 16. Radiation patterns and return loss

Cross-cutting analysis exposed by the API as `/pattern/{name}` and
`/response/{name}`, plotted in both frontends. The engine returns data; the
frontends draw. → [calculators/](engine/calculators/)

**Radiation patterns** (normalized, dB; `pattern()` on dipole / monopole / array):

$$F_{\text{dipole}}(\theta)=\frac{\cos\!\left(\frac{\pi}{2}\cos\theta\right)}{\sin\theta}, \qquad AF(\phi)=\left|\sum_{i=0}^{N-1} w_i\,e^{\,j\,2\pi (d/\lambda)\,i\,(\sin\phi-\sin\phi_0)}\right|$$

where $w_i$ are the Dolph-Chebyshev weights (§15) — the array factor shows the
equal-level side lobes at the design SLL.

**Return loss** (`response()` on the patch): a resonant RLC near $f_0$ with the
inset depth optimised by `scipy.optimize.minimize_scalar` for a 50 Ω match:

$$\text{fbw}\approx 3.77\,\frac{\epsilon_r-1}{\epsilon_r^2}\frac{W}{L}\frac{h}{\lambda_0}, \quad Q=\frac{1}{\text{fbw}}, \quad Z_{in}(f)=\frac{R_0}{1+jQ\!\left(\frac{f}{f_0}-\frac{f_0}{f}\right)}, \quad S_{11}=\frac{Z_{in}-Z_0}{Z_{in}+Z_0}$$

```python
y0 = minimize_scalar(lambda y: abs((R(y)-z0)/(R(y)+z0)),
                     bounds=(0, L/2), method="bounded").x
```

> The RLC bandwidth model is a first estimate — verify with EM simulation.
> Source: [Balanis](#ref-balanis) (patterns, bandwidth), [Dolph](#ref-dolph).

---

## 17. References

- <a id="ref-balanis"></a>**[Balanis] / [Balanis §14]** — C. A. Balanis,
  *Antenna Theory: Analysis and Design*, Wiley. Ch. 14 (microstrip patch:
  geometry, ΔL, edge resistance, inset feed), Ch. 6 (arrays), Ch. 10 (Yagi),
  Ch. 13 (horn). Primary ground truth.
- <a id="ref-hammerstad"></a>**[Hammerstad]** — E. Hammerstad, "Equations for
  Microstrip Circuit Design," *5th European Microwave Conf.*, 1975. (εeff, ΔL, Z₀)
- <a id="ref-pozar-me"></a>**[Pozar-ME]** — D. M. Pozar, *Microwave
  Engineering*, Wiley. Microstrip `W/h ↔ Z₀` synthesis; surface-wave cutoff.
- <a id="ref-pozar-92"></a>**[Pozar-92]** — D. M. Pozar, "Microstrip Antennas,"
  *Proc. IEEE*, 80(1), 1992. Surface-wave efficiency, thickness limits.
- <a id="ref-mclean"></a>**[McLean]** — J. S. McLean, "A re-examination of the
  fundamental limits on the radiation Q of electrically small antennas,"
  *IEEE Trans. Antennas Propag.*, 44(5), 1996. (Chu–McLean limit)
- <a id="ref-garg"></a>**[Garg]** — R. Garg, P. Bhartia et al., *Microstrip
  Antenna Design Handbook*. Additional geometries / arrays (future modules).
- <a id="ref-kraus"></a>**[Kraus]** — J. D. Kraus, *Antennas*. Dipole/monopole
  fundamentals and axial-mode helix design.
- <a id="ref-viezbicke"></a>**[Viezbicke]** — P. P. Viezbicke, "Yagi Antenna
  Design," NBS Technical Note 688, National Bureau of Standards, 1976 (public domain).
- <a id="ref-dolph"></a>**[Dolph]** — C. L. Dolph, "A current distribution for
  broadside arrays which optimizes the relationship between beam width and
  side-lobe level," Proc. IRE, 1946.

*Get DOIs from the Google Scholar "Cite" entry. Most equations above are in the
textbooks (Balanis / Pozar / Kraus) — no paper hunt needed.*
