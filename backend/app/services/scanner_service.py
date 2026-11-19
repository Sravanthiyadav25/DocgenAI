import re
import unicodedata
from difflib import SequenceMatcher

from app.services.text_extraction import ExtractedText


_STOPWORDS = {
    "a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "in",
    "into", "is", "it", "of", "on", "or", "that", "the", "this", "to", "with",
}


def _normalized(value: str) -> str:
    value = unicodedata.normalize("NFKC", value or "").lower()
    return re.sub(r"[^a-z0-9]+", " ", value).strip()


def _tokens(value: str) -> set[str]:
    return {
        token
        for token in _normalized(value).split()
        if len(token) > 2 and token not in _STOPWORDS
    }


def _similarity(left: str, right: str) -> float:
    a, b = _normalized(left), _normalized(right)
    if not a or not b:
        return 0.0
    sequence = SequenceMatcher(None, a, b).ratio()
    ta, tb = _tokens(a), _tokens(b)
    overlap = len(ta & tb) / len(ta | tb) if ta | tb else 0.0
    return max(sequence, 0.6 * sequence + 0.4 * overlap)


def _body_usable(value: str) -> bool:
    return len(value.strip()) >= 40 and len(re.findall(r"[A-Za-z0-9]{2,}", value)) >= 8


def score_structure(extracted: ExtractedText, sections: list[dict]) -> dict:
    lines = [line.strip() for line in extracted.text.splitlines() if line.strip()]
    normalized_lines = [_normalized(line) for line in lines]

    heading_indices: set[int] = set()
    for section in sections:
        title = str(section.get("title") or section.get("key") or "")
        key_label = str(section.get("key") or "").replace("_", " ")
        for index, line in enumerate(lines):
            if len(line) > 160:
                continue
            score = max(
                _similarity(line, title),
                _similarity(line, key_label) * 0.95 if key_label else 0.0,
            )
            if score >= 0.62:
                heading_indices.add(index)

    ordered_headings = sorted(heading_indices)
    used_headings: set[int] = set()
    found: list[dict] = []
    missing: list[dict] = []
    earned = 0.0
    total = 0.0

    for section in sections:
        key = str(section.get("key") or "")
        title = str(section.get("title") or key)
        required = bool(section.get("required", True))
        weight = 2.0 if required else 1.0
        total += weight

        item = {"key": key, "title": title, "required": required}
        title_score = 0.0
        body = ""
        matched_index: int | None = None
        key_label = key.replace("_", " ")

        for index in ordered_headings:
            if index in used_headings:
                continue
            score = max(
                _similarity(lines[index], title),
                _similarity(lines[index], key_label) * 0.95 if key_label else 0.0,
            )
            if score > title_score:
                title_score = score
                matched_index = index

        if matched_index is not None and title_score >= 0.62:
            used_headings.add(matched_index)
            following = [i for i in ordered_headings if i > matched_index]
            end = following[0] if following else len(lines)
            body = " ".join(lines[matched_index + 1 : end])

        if _body_usable(body):
            present = True
        else:
            evidence = _tokens(title) | _tokens(section.get("description_for_ai", ""))
            haystack = _tokens(extracted.text)
            overlap = len(evidence & haystack)
            present = len(evidence) >= 3 and overlap >= max(3, len(evidence) // 2)

        if present:
            found.append(item)
            earned += weight
        else:
            missing.append(item)

    score = round((earned / total) * 100, 1) if total else 0.0
    return {
        "structure_score": score,
        "sections_found": found,
        "sections_missing": missing,
    }


def build_scan_result(
    structure: dict, quality: dict, extracted: ExtractedText
) -> tuple[float, dict, dict]:
    dimensions = quality["dimensions"]
    quality_score = round(
        sum(item["score"] for item in dimensions.values()) / len(dimensions), 1
    )
    final_score = round(
        0.4 * structure["structure_score"] + 0.6 * quality_score, 1
    )

    if extracted.ocr_used:
        if extracted.ocr_confidence is not None:
            ocr_note = f"OCR was used; estimated scan confidence {extracted.ocr_confidence}%."
        else:
            ocr_note = "OCR was used; scan confidence could not be estimated."
    else:
        ocr_note = None

    breakdown = {
        **structure,
        "quality_score": quality_score,
        "quality_dimensions": dimensions,
        "ocr_confidence": extracted.ocr_confidence,
        "ocr_note": ocr_note,
    }
    feedback = {
        "issues": quality["issues"],
        "suggestions": quality["suggestions"],
    }
    return final_score, breakdown, feedback
