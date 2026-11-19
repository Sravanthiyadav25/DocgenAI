import io
import re
import zipfile
from dataclasses import dataclass
from pathlib import Path

import pymupdf
import pytesseract
from docx import Document as DocxDocument
from PIL import Image
from pypdf import PdfReader


class TextExtractionError(ValueError):
    pass


@dataclass
class ExtractedText:
    text: str
    ocr_used: bool = False
    ocr_confidence: float | None = None


_WORD_RE = re.compile(r"[A-Za-z0-9]{2,}")


def _clean_text(value: str) -> str:
    return re.sub(r"[ \t]+", " ", value.replace("\r\n", "\n")).strip()


def _word_count(value: str) -> int:
    return len(_WORD_RE.findall(value))


def _kind(data: bytes, filename: str) -> str:
    if data.startswith(b"%PDF-"):
        return "pdf"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if data[:3] == b"\xff\xd8\xff":
        return "jpg"
    if zipfile.is_zipfile(io.BytesIO(data)):
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            if "word/document.xml" in set(archive.namelist()):
                return "docx"
    suffix = Path(filename or "").suffix.lower().lstrip(".")
    label = suffix or "unknown"
    raise TextExtractionError(
        f"Unsupported file type: {label}. Use a PDF, DOCX, PNG or JPG file."
    )


def _ocr(image: Image.Image) -> tuple[str, float | None]:
    try:
        text = pytesseract.image_to_string(image)
        data = pytesseract.image_to_data(
            image, output_type=pytesseract.Output.DICT
        )
    except pytesseract.TesseractError as exc:
        raise TextExtractionError("OCR failed. Please try a clearer image.") from exc

    confidences: list[float] = []
    for value in data.get("conf", []):
        try:
            number = float(value)
        except (TypeError, ValueError):
            continue
        if number > 0:
            confidences.append(number)
    confidence = round(sum(confidences) / len(confidences), 1) if confidences else None
    return text, confidence


def _extract_docx(data: bytes) -> str:
    document = DocxDocument(io.BytesIO(data))
    parts: list[str] = []
    for paragraph in document.paragraphs:
        value = paragraph.text.strip()
        if value:
            parts.append(value)
    for table in document.tables:
        for row in table.rows:
            cells = [cell.text.strip() for cell in row.cells]
            if any(cells):
                parts.append(" | ".join(cells))
    return _clean_text("\n".join(parts))


def _extract_pdf(data: bytes) -> ExtractedText:
    reader = PdfReader(io.BytesIO(data))
    native_pages = [(page.extract_text() or "") for page in reader.pages]
    native = _clean_text("\n".join(native_pages))
    if len(native) >= 80 and _word_count(native) >= 10:
        return ExtractedText(native)

    parts: list[str] = []
    confidences: list[float] = []
    with pymupdf.open(stream=data, filetype="pdf") as pdf:
        for page in pdf:
            pixmap = page.get_pixmap(matrix=pymupdf.Matrix(2, 2), alpha=False)
            image = Image.open(io.BytesIO(pixmap.tobytes("png"))).convert("RGB")
            text, confidence = _ocr(image)
            if text.strip():
                parts.append(text)
            if confidence is not None:
                confidences.append(confidence)

    text = _clean_text("\n".join(parts))
    if len(text) < 20 or _word_count(text) < 5:
        raise TextExtractionError("Could not read text from this file.")
    confidence = round(sum(confidences) / len(confidences), 1) if confidences else None
    return ExtractedText(text, ocr_used=True, ocr_confidence=confidence)


def _extract_image(data: bytes) -> ExtractedText:
    try:
        image = Image.open(io.BytesIO(data))
        image.load()
    except Exception as exc:
        raise TextExtractionError("Could not read this image.") from exc

    text, confidence = _ocr(image.convert("RGB"))
    cleaned = _clean_text(text)
    if len(cleaned) < 20 or _word_count(cleaned) < 5:
        raise TextExtractionError("Could not read text from this file.")
    return ExtractedText(cleaned, ocr_used=True, ocr_confidence=confidence)


def extract_text(data: bytes, filename: str, media_type: str) -> ExtractedText:
    kind = _kind(data, filename)
    if kind == "docx":
        text = _extract_docx(data)
        if len(text) < 20 or _word_count(text) < 5:
            raise TextExtractionError("Could not read text from this file.")
        return ExtractedText(text)
    if kind == "pdf":
        return _extract_pdf(data)
    return _extract_image(data)
