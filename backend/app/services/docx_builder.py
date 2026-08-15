"""Category-aware .docx rendering for generated documents."""

from datetime import date
from pathlib import Path

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor

from app.core.config import settings
from app.models.document import Document as DocumentModel
from app.models.document_type import DocumentCategory, DocumentType
from app.models.user import User

BLACK = RGBColor(0x1F, 0x29, 0x37)
ACCENT = RGBColor(0x1F, 0x4E, 0x79)

_REFERENCES_KEYS = {"references", "bibliography"}


def _base_font(doc: Document) -> None:
    normal = doc.styles["Normal"]
    normal.font.name = "Calibri"
    normal.font.size = Pt(11)
    rpr = normal.element.get_or_add_rPr()
    rfonts = rpr.find(qn("w:rFonts"))
    if rfonts is not None:
        rfonts.set(qn("w:eastAsia"), "Calibri")


def _add_heading(doc: Document, text: str, level: int = 1, size: int = 14) -> None:
    heading = doc.add_heading(text, level=level)
    for run in heading.runs:
        run.font.color.rgb = ACCENT
        run.font.size = Pt(size)
    return heading


def _add_body_text(doc: Document, text: str) -> None:
    for line in (text or "").splitlines():
        line = line.strip()
        if line:
            doc.add_paragraph(line)


def _add_list(doc: Document, text: str, bullet: bool = True) -> None:
    style = "List Bullet" if bullet else "List Number"
    for line in (text or "").splitlines():
        line = line.lstrip("-*• \t").strip()
        if line:
            doc.add_paragraph(line, style=style)


def _content_of(document: DocumentModel) -> dict:
    if not document.content_json:
        return {}
    payload = document.content_json
    if isinstance(payload, dict) and "content" in payload:
        payload = payload["content"]
    return payload if isinstance(payload, dict) else {}


def _render_academic(
    doc: Document, document: DocumentModel, document_type: DocumentType, owner: User
) -> None:
    content = _content_of(document)

    title = doc.add_paragraph()
    title.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = title.add_run(document.title)
    run.bold = True
    run.font.size = Pt(28)
    run.font.color.rgb = BLACK

    subtitle = doc.add_paragraph()
    subtitle.alignment = WD_ALIGN_PARAGRAPH.CENTER
    sub_run = subtitle.add_run(document_type.name)
    sub_run.font.size = Pt(14)
    sub_run.font.color.rgb = ACCENT

    generated = doc.add_paragraph()
    generated.alignment = WD_ALIGN_PARAGRAPH.CENTER
    generated.add_run(f"Generated on {date.today().isoformat()}")

    page_break = doc.add_paragraph()
    page_break.add_run().add_break(WD_BREAK.PAGE)

    number = 0
    for section in document_type.section_schema:
        key = section["key"]
        text = content.get(key, "")
        if not text.strip():
            continue
        if key in _REFERENCES_KEYS:
            _add_heading(doc, section["title"], level=1)
            _add_list(doc, text)
            continue
        number += 1
        _add_heading(doc, f"{number}. {section['title']}", level=1)
        _add_body_text(doc, text)


def _render_institutional(
    doc: Document, document: DocumentModel, document_type: DocumentType, owner: User
) -> None:
    content = _content_of(document)

    header = doc.sections[0].header
    header.is_linked_to_previous = False
    header_para = header.paragraphs[0]
    header_para.alignment = WD_ALIGN_PARAGRAPH.CENTER

    logo_path = None
    if owner.letterhead_logo_url:
        candidate = Path(owner.letterhead_logo_url)
        if candidate.is_file():
            logo_path = candidate

    if logo_path is not None:
        header_para.add_run().add_picture(str(logo_path), width=Inches(1.6))
        header_para.add_run().add_break()
    if owner.org_name:
        name_run = header_para.add_run(owner.org_name)
        name_run.bold = True
        name_run.font.size = Pt(12)
        name_run.font.color.rgb = ACCENT

    title = doc.add_paragraph()
    title_run = title.add_run(document.title)
    title_run.bold = True
    title_run.font.size = Pt(20)
    title_run.font.color.rgb = BLACK

    for section in document_type.section_schema:
        key = section["key"]
        text = content.get(key, "")
        if not text.strip():
            continue
        _add_heading(doc, section["title"], level=1)
        _add_body_text(doc, text)


def _render_professional(
    doc: Document, document: DocumentModel, document_type: DocumentType, owner: User
) -> None:
    content = _content_of(document)

    title = doc.add_paragraph()
    title.alignment = WD_ALIGN_PARAGRAPH.CENTER
    title_run = title.add_run(document.title)
    title_run.bold = True
    title_run.font.size = Pt(22)
    title_run.font.color.rgb = BLACK

    for section in document_type.section_schema:
        key = section["key"]
        text = content.get(key, "")
        if not text.strip():
            continue
        _add_heading(doc, section["title"], level=1)
        _add_body_text(doc, text)


def _set_page_border(section) -> None:
    sect_pr = section._sectPr
    pg_borders = sect_pr.find(qn("w:pgBorders"))
    if pg_borders is None:
        pg_borders = sect_pr.makeelement(qn("w:pgBorders"), {})
        sect_pr.append(pg_borders)
    for side in ("top", "left", "bottom", "right"):
        edge = pg_borders.find(qn(f"w:{side}"))
        if edge is None:
            edge = pg_borders.makeelement(qn(f"w:{side}"), {})
            pg_borders.append(edge)
        edge.set(qn("w:val"), "single")
        edge.set(qn("w:sz"), "18")
        edge.set(qn("w:space"), "24")
        edge.set(qn("w:color"), "1F4E79")


def _render_certificate(
    doc: Document, document: DocumentModel, document_type: DocumentType, owner: User
) -> None:
    content = _content_of(document)
    _set_page_border(doc.sections[0])

    def centered(text: str, size: int, bold: bool = False, color: RGBColor = BLACK) -> None:
        para = doc.add_paragraph()
        para.alignment = WD_ALIGN_PARAGRAPH.CENTER
        run = para.add_run(text)
        run.font.size = Pt(size)
        run.bold = bold
        run.font.color.rgb = color
        return para

    doc.add_paragraph()
    title = content.get("certificate_title") or document.title
    centered(title, 36, bold=True, color=ACCENT)
    centered("Certificate of Participation" if not title else "", 16)

    doc.add_paragraph()
    centered("This is to certify that", 12)
    recipient = content.get("recipient_name", "")
    if recipient:
        centered(recipient, 28, bold=True)
    event_desc = content.get("event_description", "")
    if event_desc:
        centered(event_desc, 14)
    event_dates = content.get("event_dates", "")
    if event_dates:
        centered(event_dates, 12)

    doc.add_paragraph()
    doc.add_paragraph()
    signatures = content.get("signatures", "")
    if signatures:
        for line in signatures.splitlines():
            line = line.strip()
            if not line:
                continue
            para = centered("__________________________", 12)
            para.add_run(f"\n{line}")
    else:
        centered("__________________________", 12)

    core = doc.core_properties
    core.title = document.title


_RENDERERS = {
    DocumentCategory.academic: _render_academic,
    DocumentCategory.institutional: _render_institutional,
    DocumentCategory.professional: _render_professional,
    DocumentCategory.certificate: _render_certificate,
}


def build_document_docx(document: DocumentModel, document_type: DocumentType, owner: User) -> Path:
    """Render a document to .docx and return the path it was saved to."""
    target_dir = (
        Path(settings.STORAGE_PATH) / str(owner.id) / str(document.id)
    )
    target_dir.mkdir(parents=True, exist_ok=True)
    target = target_dir / "document.docx"

    doc = Document()
    _base_font(doc)
    doc.core_properties.title = document.title
    doc.core_properties.subject = document_type.name

    renderer = _RENDERERS.get(document_type.category, _render_professional)
    renderer(doc, document, document_type, owner)

    doc.save(str(target))
    return target
