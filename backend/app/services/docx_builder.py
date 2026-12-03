"""Category-aware .docx rendering for generated documents."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import TYPE_CHECKING

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK, WD_COLOR_INDEX
from docx.image.image import Image as DocxImage
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor

from app.core.config import settings
from app.models.document import Document as DocumentModel
from app.models.document_type import DocumentCategory, DocumentType
from app.models.user import User
from app.services.branding import parse_hex_color, resolve_logo_path
from app.services.markdown_blocks import (
    BULLET,
    IMAGE,
    NUMBER,
    PARAGRAPH,
    SUBHEADING,
    TABLE,
    ImageBlock,
    TableBlock,
    parse_section,
    plain_text,
    strip_image_markers,
)

if TYPE_CHECKING:
    from app.models.document_images import DocumentImage

BLACK = RGBColor(0x1F, 0x29, 0x37)
ACCENT = RGBColor(0x1F, 0x4E, 0x79)

_REFERENCES_KEYS = {"references", "bibliography"}
_LIST_STYLES = {BULLET: "List Bullet", NUMBER: "List Number"}
_MAX_IMAGE_HEIGHT = Inches(4)
_IMAGE_PLACEHOLDER = "[Image unavailable]"


@dataclass
class _RenderState:
    table_number: int = 0
    figure_number: int = 0


def _brand_color(owner: User) -> RGBColor | None:
    rgb = parse_hex_color(owner.brand_color)
    return RGBColor(*rgb) if rgb is not None else None


def _accent(owner: User) -> RGBColor:
    return _brand_color(owner) or ACCENT


def _brand_hex(owner: User) -> str:
    rgb = parse_hex_color(owner.brand_color)
    if rgb is None:
        return "1F4E79"
    return "{:02X}{:02X}{:02X}".format(*rgb)


def _add_picture(paragraph, path: Path, width) -> bool:
    try:
        paragraph.add_run().add_picture(str(path), width=width)
        return True
    except Exception:  # noqa: BLE001 - branding is best-effort
        return False


def _base_font(doc: Document) -> None:
    normal = doc.styles["Normal"]
    normal.font.name = "Calibri"
    normal.font.size = Pt(11)
    rpr = normal.element.get_or_add_rPr()
    rfonts = rpr.find(qn("w:rFonts"))
    if rfonts is not None:
        rfonts.set(qn("w:eastAsia"), "Calibri")


def _add_heading(
    doc: Document,
    text: str,
    level: int = 1,
    size: int = 14,
    color: RGBColor | None = None,
) -> None:
    heading = doc.add_heading(text, level=level)
    for run in heading.runs:
        run.font.color.rgb = color or ACCENT
        run.font.size = Pt(size)
    return heading


def _add_spans(
    paragraph,
    spans,
    *,
    accent: RGBColor | None = None,
    force_bold: bool = False,
    size=None,
) -> None:
    for span in spans:
        run = paragraph.add_run(span.text)
        if span.bold or force_bold:
            run.bold = True
        if span.italic:
            run.italic = True
        if span.placeholder:
            run.font.highlight_color = WD_COLOR_INDEX.YELLOW
        if accent is not None:
            run.font.color.rgb = accent
        if size is not None:
            run.font.size = size


def _add_block(
    doc: Document,
    block,
    accent: RGBColor,
    state: _RenderState | None = None,
    images: dict[str, DocumentImage] | None = None,
) -> None:
    if block.kind == IMAGE:
        _add_image_block(doc, block, state or _RenderState(), images or {})
        return
    if block.kind == SUBHEADING:
        paragraph = doc.add_heading("", level=2)
    else:
        paragraph = doc.add_paragraph(style=_LIST_STYLES.get(block.kind))
    _add_spans(
        paragraph,
        block.spans,
        accent=accent if block.kind == SUBHEADING else None,
    )


def _tint(rgb: RGBColor) -> str:
    return "{:02X}{:02X}{:02X}".format(
        *[round(channel + (255 - channel) * 0.88) for channel in rgb]
    )


def _child(parent, tag: str):
    element = parent.find(qn(tag))
    if element is None:
        element = OxmlElement(tag)
        parent.append(element)
    return element


def _set_table_chrome(table, width: int) -> None:
    properties = table._tbl.tblPr
    table.autofit = False
    layout = _child(properties, "w:tblLayout")
    layout.set(qn("w:type"), "fixed")
    table_width = _child(properties, "w:tblW")
    table_width.set(qn("w:w"), str(int(width / 635)))
    table_width.set(qn("w:type"), "dxa")

    borders = _child(properties, "w:tblBorders")
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        border = _child(borders, f"w:{edge}")
        border.set(qn("w:val"), "single")
        border.set(qn("w:sz"), "6")
        border.set(qn("w:space"), "0")
        border.set(qn("w:color"), "B8BFC8")

    margins = _child(properties, "w:tblCellMar")
    for side, twips in (("top", 80), ("left", 110), ("bottom", 80), ("right", 110)):
        margin = _child(margins, f"w:{side}")
        margin.set(qn("w:w"), str(twips))
        margin.set(qn("w:type"), "dxa")


def _set_row_flags(row, repeat: bool = False) -> None:
    properties = row._tr.get_or_add_trPr()
    cant_split = _child(properties, "w:cantSplit")
    cant_split.set(qn("w:val"), "1")
    if repeat:
        header = _child(properties, "w:tblHeader")
        header.set(qn("w:val"), "true")


def _shade_cell(cell, fill: str) -> None:
    shading = _child(cell._tc.get_or_add_tcPr(), "w:shd")
    shading.set(qn("w:val"), "clear")
    shading.set(qn("w:color"), "auto")
    shading.set(qn("w:fill"), fill)


def _column_widths(block: TableBlock, available: int) -> list[int]:
    counts = [len(plain_text(cell)) for cell in block.header]
    for row in block.rows:
        for index, cell in enumerate(row):
            counts[index] = max(counts[index], len(plain_text(cell)))
    weights = [max(6, count) for count in counts]
    total = sum(weights)
    floor = int(available * 0.07)
    widths = [max(floor, int(available * weight / total)) for weight in weights]
    excess = sum(widths) - available
    for index in sorted(range(len(widths)), key=widths.__getitem__, reverse=True):
        if excess <= 0:
            break
        reducible = widths[index] - floor
        take = min(reducible, excess)
        widths[index] -= take
        excess -= take
    widths[-1] += available - sum(widths)
    return widths


def _add_seq_field(paragraph, number: int, label: str = "Table") -> None:
    run = paragraph.add_run()
    begin = OxmlElement("w:fldChar")
    begin.set(qn("w:fldCharType"), "begin")
    instruction = OxmlElement("w:instrText")
    instruction.set("{http://www.w3.org/XML/1998/namespace}space", "preserve")
    instruction.text = f" SEQ {label} \\* ARABIC "
    separate = OxmlElement("w:fldChar")
    separate.set(qn("w:fldCharType"), "separate")
    result = OxmlElement("w:t")
    result.text = str(number)
    end = OxmlElement("w:fldChar")
    end.set(qn("w:fldCharType"), "end")
    for element in (begin, instruction, separate, result, end):
        run._r.append(element)


def _add_table_caption(doc: Document, block: TableBlock, number: int) -> None:
    try:
        paragraph = doc.add_paragraph(style="Caption")
    except KeyError:
        paragraph = doc.add_paragraph()
    paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
    paragraph.add_run("Table ")
    _add_seq_field(paragraph, number)
    if plain_text(block.caption).strip():
        paragraph.add_run(": ")
        _add_spans(paragraph, block.caption)
    for run in paragraph.runs:
        run.font.size = Pt(10)
        run.font.color.rgb = BLACK


def _add_table(doc: Document, block: TableBlock, accent: RGBColor, state: _RenderState) -> None:
    state.table_number += 1
    section = doc.sections[-1]
    available = section.page_width - section.left_margin - section.right_margin
    widths = _column_widths(block, available)

    table = doc.add_table(rows=1 + len(block.rows), cols=block.columns)
    _set_table_chrome(table, available)
    for column, width in zip(table.columns, widths):
        column.width = width

    fill = _tint(accent)
    header_row = table.rows[0]
    _set_row_flags(header_row, repeat=True)
    for cell, spans, width in zip(header_row.cells, block.header, widths):
        cell.width = width
        _shade_cell(cell, fill)
        paragraph = cell.paragraphs[0]
        paragraph.paragraph_format.space_after = Pt(0)
        _add_spans(paragraph, spans, force_bold=True, size=Pt(10.5))

    for row, values in zip(table.rows[1:], block.rows):
        _set_row_flags(row)
        for cell, spans, width in zip(row.cells, values, widths):
            cell.width = width
            paragraph = cell.paragraphs[0]
            paragraph.paragraph_format.space_after = Pt(0)
            _add_spans(paragraph, spans, size=Pt(10.5))

    _add_table_caption(doc, block, state.table_number)


def _image_caption(image: DocumentImage | None) -> str:
    if image is None:
        return ""
    return strip_image_markers(str(image.caption or "")).strip()


def _image_path(image: DocumentImage | None) -> Path | None:
    if image is None:
        return None
    try:
        from app.services.image_storage import resolve_image_path

        path = resolve_image_path(image)
    except Exception:
        return None
    if path is None:
        return None
    candidate = Path(path)
    try:
        return candidate if candidate.is_file() else None
    except OSError:
        return None


def _picture_dimensions(
    path: Path, max_width: int, max_height: int
) -> tuple[int, int] | None:
    try:
        image = DocxImage.from_file(str(path))
        width = int(image.width)
        height = int(image.height)
    except Exception:
        return None
    if width <= 0 or height <= 0:
        return None
    scale = min(1.0, max_width / width, max_height / height)
    return max(1, int(width * scale)), max(1, int(height * scale))


def _add_picture_fit(
    paragraph, path: Path, max_width: int, max_height: int, alt: str
) -> bool:
    dimensions = _picture_dimensions(path, max_width, max_height)
    if dimensions is None:
        return False
    width, height = dimensions
    try:
        shape = paragraph.add_run().add_picture(str(path), width=width, height=height)
        shape._inline.docPr.set("descr", alt)
    except Exception:
        return False
    return True


def _add_image_placeholder(paragraph) -> None:
    paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = paragraph.add_run(_IMAGE_PLACEHOLDER)
    run.italic = True


def _caption_paragraph(parent):
    try:
        return parent.add_paragraph(style="Caption")
    except KeyError:
        return parent.add_paragraph()


def _add_figure_caption(paragraph, number: int, caption: str) -> None:
    paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
    paragraph.add_run("Figure ")
    _add_seq_field(paragraph, number, "Figure")
    paragraph.add_run(f": {caption}")
    for run in paragraph.runs:
        run.font.size = Pt(9)
        run.font.color.rgb = BLACK
    paragraph.paragraph_format.space_before = Pt(2)
    paragraph.paragraph_format.space_after = Pt(8)


def _set_image_table_chrome(table, width: int, columns: int) -> int:
    properties = table._tbl.tblPr
    table.autofit = False
    layout = _child(properties, "w:tblLayout")
    layout.set(qn("w:type"), "fixed")
    table_width = _child(properties, "w:tblW")
    table_width.set(qn("w:w"), str(int(width / 635)))
    table_width.set(qn("w:type"), "dxa")

    borders = _child(properties, "w:tblBorders")
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        border = _child(borders, f"w:{edge}")
        border.set(qn("w:val"), "nil")

    margins = _child(properties, "w:tblCellMar")
    for side, twips in (("top", 40), ("left", 70), ("bottom", 40), ("right", 70)):
        margin = _child(margins, f"w:{side}")
        margin.set(qn("w:w"), str(twips))
        margin.set(qn("w:type"), "dxa")

    column_width = int(width / columns)
    for column in table.columns:
        column.width = column_width
    return column_width


def _add_single_image(
    doc: Document,
    image_id: str,
    images: dict[str, DocumentImage],
    state: _RenderState,
    available_width: int,
) -> None:
    image = images.get(image_id)
    caption = _image_caption(image)
    number = state.figure_number + 1
    state.figure_number = number

    paragraph = doc.add_paragraph()
    paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
    paragraph.paragraph_format.keep_with_next = True
    paragraph.paragraph_format.space_after = Pt(2)
    path = _image_path(image)
    added = False
    if path is not None:
        added = _add_picture_fit(paragraph, path, available_width, _MAX_IMAGE_HEIGHT, caption)
    if not added:
        _add_image_placeholder(paragraph)
    _add_figure_caption(_caption_paragraph(doc), number, caption)


def _add_image_row(
    doc: Document,
    ids: tuple[str, ...],
    images: dict[str, DocumentImage],
    state: _RenderState,
    available_width: int,
) -> None:
    table = doc.add_table(rows=1, cols=len(ids))
    column_width = _set_image_table_chrome(table, available_width, len(ids))
    row = table.rows[0]
    _set_row_flags(row)
    picture_width = max(Inches(0.5), column_width - Inches(0.16))

    for cell, image_id in zip(row.cells, ids):
        image = images.get(image_id)
        caption = _image_caption(image)
        number = state.figure_number + 1
        state.figure_number = number

        paragraph = cell.paragraphs[0]
        paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
        paragraph.paragraph_format.keep_with_next = True
        paragraph.paragraph_format.space_after = Pt(2)
        path = _image_path(image)
        added = False
        if path is not None:
            added = _add_picture_fit(
                paragraph, path, picture_width, _MAX_IMAGE_HEIGHT, caption
            )
        if not added:
            _add_image_placeholder(paragraph)
        _add_figure_caption(_caption_paragraph(cell), number, caption)


def _add_image_block(
    doc: Document,
    block: ImageBlock,
    state: _RenderState,
    images: dict[str, DocumentImage],
) -> None:
    section = doc.sections[-1]
    available_width = section.page_width - section.left_margin - section.right_margin
    for start in range(0, len(block.ids), 3):
        row_ids = block.ids[start : start + 3]
        if len(row_ids) == 1:
            _add_single_image(doc, row_ids[0], images, state, available_width)
        else:
            _add_image_row(doc, row_ids, images, state, available_width)


def _add_markdown_text(
    doc: Document,
    text: str,
    accent: RGBColor,
    state: _RenderState,
    default_kind: str = PARAGRAPH,
    images: dict[str, DocumentImage] | None = None,
) -> None:
    for block in parse_section(text, default_kind=default_kind):
        if block.kind == TABLE:
            _add_table(doc, block, accent, state)
        else:
            _add_block(doc, block, accent, state, images)


def _content_of(document: DocumentModel) -> dict:
    if not document.content_json:
        return {}
    payload = document.content_json
    if isinstance(payload, dict) and "content" in payload:
        payload = payload["content"]
    return payload if isinstance(payload, dict) else {}


def _render_academic(
    doc: Document,
    document: DocumentModel,
    document_type: DocumentType,
    owner: User,
    state: _RenderState,
    images: dict[str, DocumentImage],
) -> None:
    content = _content_of(document)
    accent = _accent(owner)

    title = doc.add_paragraph()
    title.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = title.add_run(strip_image_markers(document.title))
    run.bold = True
    run.font.size = Pt(28)
    run.font.color.rgb = BLACK

    subtitle = doc.add_paragraph()
    subtitle.alignment = WD_ALIGN_PARAGRAPH.CENTER
    sub_run = subtitle.add_run(strip_image_markers(document_type.name))
    sub_run.font.size = Pt(14)
    sub_run.font.color.rgb = accent

    org_name = strip_image_markers(owner.org_name or "").strip()
    if org_name:
        org_para = doc.add_paragraph()
        org_para.alignment = WD_ALIGN_PARAGRAPH.CENTER
        org_run = org_para.add_run(org_name)
        org_run.font.size = Pt(12)
        org_run.font.color.rgb = accent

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
            _add_heading(
                doc, strip_image_markers(section["title"]), level=1, color=accent
            )
            _add_markdown_text(
                doc,
                text,
                accent,
                state,
                default_kind=BULLET,
                images=images,
            )
            continue
        number += 1
        _add_heading(
            doc,
            f"{number}. {strip_image_markers(section['title'])}",
            level=1,
            color=accent,
        )
        _add_markdown_text(doc, text, accent, state, images=images)


def _render_institutional(
    doc: Document,
    document: DocumentModel,
    document_type: DocumentType,
    owner: User,
    state: _RenderState,
    images: dict[str, DocumentImage],
) -> None:
    content = _content_of(document)
    accent = _accent(owner)
    org_name = strip_image_markers(owner.org_name or "").strip()
    logo_path = resolve_logo_path(owner)

    if org_name or logo_path is not None:
        header = doc.sections[0].header
        header.is_linked_to_previous = False
        header_para = header.paragraphs[0]
        header_para.alignment = WD_ALIGN_PARAGRAPH.CENTER

        if logo_path is not None:
            if _add_picture(header_para, logo_path, Inches(1.6)):
                header_para.add_run().add_break()
        if org_name:
            name_run = header_para.add_run(org_name)
            name_run.bold = True
            name_run.font.size = Pt(12)
            name_run.font.color.rgb = accent

    title = doc.add_paragraph()
    title_run = title.add_run(strip_image_markers(document.title))
    title_run.bold = True
    title_run.font.size = Pt(20)
    title_run.font.color.rgb = BLACK

    for section in document_type.section_schema:
        key = section["key"]
        text = content.get(key, "")
        if not text.strip():
            continue
        _add_heading(
            doc, strip_image_markers(section["title"]), level=1, color=accent
        )
        _add_markdown_text(doc, text, accent, state, images=images)


def _render_professional(
    doc: Document,
    document: DocumentModel,
    document_type: DocumentType,
    owner: User,
    state: _RenderState,
    images: dict[str, DocumentImage],
) -> None:
    content = _content_of(document)
    accent = _accent(owner)
    title_color = _brand_color(owner) or BLACK

    title = doc.add_paragraph()
    title.alignment = WD_ALIGN_PARAGRAPH.CENTER
    title_run = title.add_run(strip_image_markers(document.title))
    title_run.bold = True
    title_run.font.size = Pt(22)
    title_run.font.color.rgb = title_color

    for section in document_type.section_schema:
        key = section["key"]
        text = content.get(key, "")
        if not text.strip():
            continue
        _add_heading(
            doc, strip_image_markers(section["title"]), level=1, color=accent
        )
        _add_markdown_text(doc, text, accent, state, images=images)


def _set_page_border(section, color: str = "1F4E79") -> None:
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
        edge.set(qn("w:color"), color)


def _render_certificate(
    doc: Document,
    document: DocumentModel,
    document_type: DocumentType,
    owner: User,
    state: _RenderState,
    images: dict[str, DocumentImage],
) -> None:
    content = _content_of(document)
    accent = _accent(owner)
    logo_path = resolve_logo_path(owner)
    _set_page_border(doc.sections[0], _brand_hex(owner))

    def centered(
        text: str,
        size: int,
        bold: bool = False,
        color: RGBColor = BLACK,
    ) -> None:
        para = doc.add_paragraph()
        para.alignment = WD_ALIGN_PARAGRAPH.CENTER
        run = para.add_run(text)
        run.font.size = Pt(size)
        run.bold = bold
        run.font.color.rgb = color
        return para

    doc.add_paragraph()
    if logo_path is not None:
        logo_para = doc.add_paragraph()
        logo_para.alignment = WD_ALIGN_PARAGRAPH.CENTER
        if _add_picture(logo_para, logo_path, Inches(1.4)):
            doc.add_paragraph()

    title = strip_image_markers(str(content.get("certificate_title") or document.title))
    centered(title, 36, bold=True, color=accent)
    centered("Certificate of Participation" if not title else "", 16)

    doc.add_paragraph()
    centered("This is to certify that", 12)
    recipient = strip_image_markers(str(content.get("recipient_name", "") or ""))
    if recipient:
        centered(recipient, 28, bold=True)
    event_desc = strip_image_markers(str(content.get("event_description", "") or ""))
    if event_desc:
        centered(event_desc, 14)
    event_dates = strip_image_markers(str(content.get("event_dates", "") or ""))
    if event_dates:
        centered(event_dates, 12)

    doc.add_paragraph()
    doc.add_paragraph()
    signatures = strip_image_markers(str(content.get("signatures", "") or ""))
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
    core.title = strip_image_markers(document.title)


_RENDERERS = {
    DocumentCategory.academic: _render_academic,
    DocumentCategory.institutional: _render_institutional,
    DocumentCategory.professional: _render_professional,
    DocumentCategory.certificate: _render_certificate,
}


def build_document_docx(
    document: DocumentModel,
    document_type: DocumentType,
    owner: User,
    images: list[DocumentImage] | None = None,
) -> Path:
    """Render a document to .docx and return the path it was saved to."""
    target_dir = (
        Path(settings.STORAGE_PATH) / str(owner.id) / str(document.id)
    )
    target_dir.mkdir(parents=True, exist_ok=True)
    target = target_dir / "document.docx"

    doc = Document()
    _base_font(doc)
    doc.core_properties.title = strip_image_markers(document.title)
    doc.core_properties.subject = strip_image_markers(document_type.name)

    image_map = {str(image.id): image for image in images or []}
    renderer = _RENDERERS.get(document_type.category, _render_professional)
    renderer(doc, document, document_type, owner, _RenderState(), image_map)

    doc.save(str(target))
    return target
