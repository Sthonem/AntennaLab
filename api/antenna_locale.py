"""Turkish display text for the calculator API. Engine data stays language-independent."""

import re
from dataclasses import asdict
from typing import Annotated

from fastapi import Depends, Header

from engine import AntennaCalculator
from engine.base import Output


def display_language(accept_language: Annotated[str | None, Header()] = None) -> str:
    language, best_quality = "en", 0.0
    for choice in (accept_language or "").split(","):
        tag, *parameters = choice.strip().lower().split(";")
        primary_tag = tag.strip().split("-", 1)[0]
        if primary_tag not in {"tr", "en"}:
            continue
        quality = 1.0
        for parameter in parameters:
            key, _, value = parameter.strip().partition("=")
            if key.strip() == "q":
                try:
                    quality = float(value)
                except ValueError:
                    quality = 0.0
                break
        if best_quality < quality <= 1.0:
            language, best_quality = primary_tag, quality
    return language


DisplayLanguage = Annotated[str, Depends(display_language)]

_ANTENNAS_TR = {
    "wavelength": ("Dalga Boyu Hesaplayıcı", "Serbest uzayda dalga boyu λ ve λ/2 ile λ/4 değerleri."),
    "microstrip_patch": (
        "Mikroşerit Yama Anten",
        "Dikdörtgen yamanın başlangıç boyutları, içten besleme derinliği ve uyumlu hat genişliği.",
    ),
    "dipole": ("Yarım Dalga Dipol", "Yarım dalga dipolün toplam boyu ve kol uzunluğu."),
    "monopole": ("Çeyrek Dalga Monopol", "Toprak düzlemi üzerindeki çeyrek dalga monopolün uzunluğu."),
    "yagi_uda": ("Yagi-Uda Dizisi", "Yagi-Uda dizisi için tasarım kurallarına dayalı eleman boyları ve aralıkları."),
    "helical": ("Helisel Anten (Eksenel Mod)", "Eksenel modda helisin çapı, aralığı, boyu, kazancı ve hüzme genişliği."),
    "pyramidal_horn": ("Piramit Boynuz Anten", "Hedef kazanç için optimum kazançlı piramit boynuzun açıklığı ve uzunluğu."),
    "linear_array": (
        "Doğrusal Dizi",
        "Eşit genlikli veya Chebyshev ağırlıklı doğrusal dizide eleman aralığı, yönlülük, hüzme genişliği ve ızgara lobu kontrolü.",
    ),
}

_FIELD_LABELS_TR = {
    "frequency": "Frekans",
    "velocity_factor": "Hız faktörü",
    "material": "Alt tabaka malzemesi",
    "er": "Bağıl permitivite εr",
    "h": "Alt tabaka kalınlığı h",
    "target_impedance": "Hedef besleme empedansı",
    "k": "Kısaltma faktörü",
    "n_directors": "Yönlendirici sayısı",
    "reflector_spacing": "Yansıtıcı aralığı",
    "director_spacing": "Yönlendirici aralığı",
    "turns": "Sarım sayısı N",
    "pitch_angle": "Sarım açısı α",
    "circumference_ratio": "Çevre oranı C/λ",
    "target_gain": "Hedef kazanç",
    "n_elements": "Eleman sayısı",
    "spacing": "Eleman aralığı",
    "scan_angle": "Tarama açısı",
    "sidelobe_db": "Chebyshev yan lob seviyesi",
}

_FIELD_HELP_TR = {
    ("wavelength", "frequency"): "Çalışma frekansı",
    ("wavelength", "velocity_factor"): "Serbest uzayda 1,0, bir ortam veya kablo içinde 1'den küçük.",
    ("microstrip_patch", "material"): "Malzeme kitaplığından εr ve tanδ değerlerini alır.",
    ("microstrip_patch", "er"): "Malzemeye göre otomatik doldurulur. Gerekirse değiştirebilirsiniz.",
    ("microstrip_patch", "h"): "PCB veya alt tabaka kalınlığı",
    ("microstrip_patch", "target_impedance"): "İçten besleme için empedans uyum hedefi (genellikle 50 Ω)",
    ("dipole", "k"): "Uç etkisi katsayısı. İnce telli bir dipol yaklaşık 0,95 × λ/2 uzunlukta rezonansa girer.",
    ("monopole", "k"): "Uç etkisi katsayısı yaklaşık 0,95",
}

_OUTPUT_LABELS_TR = {
    "wavelength": "Dalga boyu λ",
    "width": "Yama genişliği W",
    "eps_eff": "Etkin bağıl permitivite εeff",
    "delta_L": "Uzunluk düzeltmesi ΔL",
    "edge_resistance": "Kenar direnci R_in(0)",
    "inset_depth": "İçten besleme derinliği y₀",
    "efficiency": "Işıma verimi",
    "ground_width": "Toprak düzlemi genişliği",
    "ground_length": "Toprak düzlemi uzunluğu",
    "total_length": "Toplam uzunluk",
    "arm_length": "Bir kolun uzunluğu",
    "ground_radius": "Asgari toprak düzlemi yarıçapı (≈ λ/4)",
    "reflector_len": "Yansıtıcı uzunluğu",
    "driven_len": "Beslenen eleman uzunluğu",
    "director_len": "Yönlendirici uzunluğu",
    "reflector_gap": "Yansıtıcı aralığı",
    "director_gap": "Yönlendirici aralığı",
    "boom_len": "Taşıyıcı çubuk uzunluğu",
    "n_elements": "Toplam eleman sayısı",
    "gain": "Tahmini kazanç",
    "circumference": "Çevre C",
    "diameter": "Çap D",
    "spacing": "Sarımlar arası mesafe S",
    "axial_length": "Eksenel uzunluk",
    "hpbw": "Yarı güç hüzme genişliği (HPBW)",
    "impedance": "Giriş empedansı",
    "aperture_width": "Açıklık genişliği a1",
    "aperture_height": "Açıklık yüksekliği b1",
    "horn_length": "Boynuzun eksenel uzunluğu",
    "flare_e": "E düzlemi açılım yarı açısı",
    "flare_h": "H düzlemi açılım yarı açısı",
    "element_spacing": "Eleman aralığı",
    "array_length": "Dizi uzunluğu",
    "directivity_uniform": "Yönlülük (eşit genlik)",
    "taper_efficiency": "Chebyshev ağırlıklandırma verimi",
    "directivity_cheby": "Yönlülük (Chebyshev)",
}

_CONTEXT_OUTPUT_LABELS_TR = {
    ("microstrip_patch", "length"): "Yama uzunluğu L",
    ("monopole", "length"): "Monopol uzunluğu",
    ("pyramidal_horn", "gain"): "Elde edilen kazanç",
}

_TEXT_TR = {
    "Field required.": "Bu alan zorunlu.",
    "Enter a number.": "Bir sayı girin.",
    "Enter a finite number.": "Sonlu bir sayı girin.",
    "Enter a number greater than 0 {unit}.": "0 {unit} değerinden büyük bir sayı girin.",
    "Enter a number greater than or equal to {limit:g}.": "{limit:g} veya daha büyük bir sayı girin.",
    "Enter a number less than or equal to {limit:g}.": "{limit:g} veya daha küçük bir sayı girin.",
    "Enter a whole number.": "Bir tam sayı girin.",
    "The values are outside this model's numerical range.": "Girilen değerler bu modelin sayısal aralığı dışında.",
    "Unknown antenna type: {name}": "Bilinmeyen anten türü: {name}",
    "No radiation pattern for this antenna": "Bu anten için ışıma deseni yok.",
    "No frequency response for this antenna": "Bu anten için frekans yanıtı yok.",
    "No sensitivity model for this antenna": "Bu anten için duyarlılık modeli yok.",
    "No 2D geometry to export for this antenna": "Bu anten için dışa aktarılabilir 2B geometri yok.",
    "openEMS export currently supports the patch": "openEMS dışa aktarımı şu anda mikroşerit yama anteni destekliyor.",
    "Initial theoretical dimensions. Verify final performance with EM simulation or measurement.": (
        "Bunlar teorik başlangıç boyutlarıdır. Nihai performansı elektromanyetik simülasyonla veya ölçümle doğrulayın."
    ),
    "Spacing ≥ 1λ: grating lobes appear even at broadside.": (
        "Aralık ≥ 1λ olduğunda diziye dik yönde bile ızgara lobları oluşur."
    ),
    "Below ~10 dBi the aperture is < λ; the optimum-horn approximation is weak.": (
        "Yaklaşık 10 dBi'nin altında açıklık λ'dan küçüktür ve optimum boynuz yaklaşımının doğruluğu azalır."
    ),
    "Yagi-Uda is empirical: these are design-rule starting values. Refine with NBS TN 688 tables or a MoM solver (e.g. 4nec2).": (
        "Yagi-Uda hesabı ampirik tasarım kurallarına dayalı başlangıç değerleri verir. "
        "NBS TN 688 tablolarıyla veya 4nec2 gibi bir momentler yöntemi çözücüsüyle iyileştirin."
    ),
    "Axial mode is best with a pitch angle of 12-14 deg.": "Eksenel mod için en uygun sarım açısı 12–14° arasındadır.",
    "The Kraus gain formula tends to over-estimate; verify with simulation or measurement.": (
        "Kraus kazanç formülü genellikle yüksek tahmin verir. Sonucu simülasyonla veya ölçümle doğrulayın."
    ),
}

# Engine notes currently have no stable IDs. Match the message templates and preserve
# their calculated values without repeating the engineering checks in the API.
_DYNAMIC_WARNINGS_TR = (
    (
        r"Above the TE1 surface-wave cutoff \((\S+) GHz\): power leaks into surface waves and efficiency drops sharply\.",
        "TE1 yüzey dalgası kesim frekansı ({0} GHz) aşıldı. Güç yüzey dalgalarına sızar ve verim hızla düşer.",
    ),
    (
        r"Substrate is thick \(h = (\S+) mm > recommended (\S+) mm\): surface-wave loss / lower efficiency\.",
        "Alt tabaka kalınlığı h = {0} mm, önerilen {1} mm değerini aşıyor. Yüzey dalgası kaybı artabilir ve verim düşebilir.",
    ),
    (
        r"Frequency \((\S+) GHz\) exceeds this substrate's recommended max \(~(\S+) GHz\): higher dielectric loss / dispersion\.",
        "Frekans ({0} GHz), alt tabaka için önerilen üst sınırı (yaklaşık {1} GHz) aşıyor. Dielektrik kayıp ve dispersiyon artabilir.",
    ),
    (
        r"High εr \((\S+)\): narrow impedance bandwidth expected\.",
        "Yüksek εr ({0}) nedeniyle dar bir empedans bant genişliği beklenir.",
    ),
    (
        r"Electrically small \(ka = (\S+) < 0\.5\): high radiation Q, so the impedance bandwidth may be very narrow \(Chu–McLean limit\)\.",
        "Anten elektriksel olarak küçük (ka = {0} < 0,5). Işıma Q değeri yüksek olduğundan empedans bant genişliği çok dar olabilir (Chu–McLean sınırı).",
    ),
    (
        r"Spacing (\S+)λ risks grating lobes at (\S+)° scan \(keep < (\S+)λ\)\.",
        "{1}° tarama açısında {0}λ eleman aralığı ızgara loblarına yol açabilir. Aralığı {2}λ altında tutun.",
    ),
    (
        r"Axial mode needs 0\.75 <= C/λ <= 1\.33 \(got (\S+)\)\.",
        "Eksenel mod için C/λ oranı 0,75 ile 1,33 arasında olmalı. Girilen değer {0}.",
    ),
)

_PLANES_TR = {
    "dipole": "E düzlemi (dipol ekseni dikey)",
    "monopole": "Yükseliş kesiti (toprak düzlemi üzerinde)",
}


def display_text(message: str, language: str, **values) -> str:
    template = _TEXT_TR.get(message, message) if language == "tr" else message
    return template.format(**values) if values else template


def calculator_metadata(calc: AntennaCalculator, language: str) -> dict:
    label, description = calc.label, calc.description
    fields = [asdict(field) for field in calc.input_schema()]
    if language == "tr":
        label, description = _ANTENNAS_TR.get(calc.name, (label, description))
        for field in fields:
            key = field["key"]
            field["label"] = _FIELD_LABELS_TR.get(key, field["label"])
            field["help"] = _FIELD_HELP_TR.get((calc.name, key), field["help"])
    return {"name": calc.name, "label": label, "description": description, "schema": fields}


def output_label(name: str, output: Output, language: str) -> str:
    if language != "tr":
        return output.label
    if output.key == "feed_line_width":
        impedance = output.label.removesuffix(" feed-line width")
        return f"{impedance} besleme hattı genişliği"
    return _CONTEXT_OUTPUT_LABELS_TR.get(
        (name, output.key), _OUTPUT_LABELS_TR.get(output.key, output.label),
    )


def warning_text(message: str, language: str) -> str:
    if language == "tr":
        for pattern, template in _DYNAMIC_WARNINGS_TR:
            match = re.fullmatch(pattern, message)
            if match:
                return template.format(*match.groups())
    return display_text(message, language)


def pattern_labels(name: str, pattern: dict, language: str) -> dict:
    if language != "tr":
        return pattern
    plane_label = _PLANES_TR.get(name)
    if name == "linear_array":
        match = re.fullmatch(r"Array factor \((\d+) elements, (\S+) dB Chebyshev\)", pattern["plane"])
        if match:
            count, side_lobe = match.groups()
            plane_label = f"Dizi faktörü ({count} eleman, Chebyshev yan lob seviyesi {side_lobe} dB)"
    return {**pattern, "plane_label": plane_label} if plane_label else pattern
