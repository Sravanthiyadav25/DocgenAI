"""Category-aware PDF rendering for generated documents."""

from __future__ import annotations

from datetime import date
from functools import partial
from pathlib import Path
from typing import TYPE_CHECKING
from xml.sax.saxutils import escape

from reportlab.lib.colors import Color, HexColor
from reportlab.lib.enums import TA_CENTER, TA_LEFT
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.lib.utils import ImageReader
from reportlab.platypus import (
    Image,
    KeepTogether,
    PageBreak,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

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

_REFERENCES_KEYS = {"references", "bibliography"}
_DEFAULT_ACCENT = HexColor("#1F4E79")
_MAX_IMAGE_HEIGHT = 3.2 * inch
_IMAGE_PLACEHOLDER = "[Image unavailable]"


def _brand_hex(owner: User) -> str:
    rgb = parse_hex_color(owner.brand_color)
    if rgb is None:
        return "#1F4E79"
    return "#{:02x}{:02x}{:02x}".format(*rgb)


def _brand_color(owner: User) -> HexColor:
    return HexColor(_brand_hex(owner))


def _content_of(document: DocumentModel) -> dict:
    if not document.content_json:
        return {}
    payload = document.content_json
    if isinstance(payload, dict) and "content" in payload:
        payload = payload["content"]
    return payload if isinstance(payload, dict) else {}


def _logo_dimensions(
    path: Path, max_width: float, max_height: float
) -> tuple[float, float] | None:
    try:
        width, height = ImageReader(str(path)).getSize()
    except Exception:  # noqa: BLE001 - branding is best-effort
        return None
    if not width or not height:
        return None
    scale = min(max_width / width, max_height / height)
    return width * scale, height * scale


def _logo_flowable(owner: User) -> Image | None:
    path = resolve_logo_path(owner)
    if path is None:
        return None
    dimensions = _logo_dimensions(path, 1.4 * inch, 1.0 * inch)
    if dimensions is None:
        return None
    width, height = dimensions
    try:
        image = Image(str(path), width=width, height=height)
        image.hAlign = "CENTER"
        return image
    except Exception:  # noqa: BLE001
        return None


def _styles(accent: HexColor) -> dict[str, ParagraphStyle]:
    base = getSampleStyleSheet()
    body = ParagraphStyle(
        "Body",
        parent=base["BodyText"],
        fontName="Helvetica",
        fontSize=11,
        leading=15,
        spaceAfter=6,
        alignment=TA_LEFT,
    )
    return {
        "body": body,
        "bullet": ParagraphStyle(
            "Bullet",
            parent=body,
            leftIndent=18,
            bulletIndent=6,
            spaceAfter=4,
        ),
        "title": ParagraphStyle(
            "Title",
            parent=body,
            fontName="Helvetica-Bold",
            fontSize=28,
            leading=32,
            alignment=TA_CENTER,
            spaceAfter=8,
        ),
        "title_medium": ParagraphStyle(
            "TitleMedium",
            parent=body,
            fontName="Helvetica-Bold",
            fontSize=22,
            leading=26,
            alignment=TA_CENTER,
            spaceAfter=10,
        ),
        "title_institutional": ParagraphStyle(
            "TitleInstitutional",
            parent=body,
            fontName="Helvetica-Bold",
            fontSize=20,
            leading=24,
            spaceAfter=10,
            alignment=TA_LEFT,
        ),
        "subtitle": ParagraphStyle(
            "Subtitle",
            parent=body,
            fontSize=14,
            leading=18,
            alignment=TA_CENTER,
            textColor=accent,
            spaceAfter=6,
        ),
        "org": ParagraphStyle(
            "Org",
            parent=body,
            fontSize=12,
            leading=16,
            alignment=TA_CENTER,
            textColor=accent,
            spaceAfter=4,
        ),
        "meta": ParagraphStyle(
            "Meta",
            parent=body,
            fontSize=10,
            leading=14,
            alignment=TA_CENTER,
            textColor=HexColor("#4B5563"),
        ),
        "heading": ParagraphStyle(
            "Heading",
            parent=body,
            fontName="Helvetica-Bold",
            fontSize=14,
            leading=18,
            textColor=accent,
            spaceBefore=12,
            spaceAfter=6,
        ),
        "subheading": ParagraphStyle(
            "Subheading",
            parent=body,
            fontName="Helvetica-Bold",
            fontSize=12,
            leading=16,
            textColor=accent,
            spaceBefore=8,
            spaceAfter=4,
        ),
        "table_cell": ParagraphStyle(
            "TableCell",
            parent=body,
            fontName="Helvetica",
            fontSize=10,
            leading=13,
            spaceAfter=0,
        ),
        "table_header": ParagraphStyle(
            "TableHeader",
            parent=body,
            fontName="Helvetica-Bold",
            fontSize=10,
            leading=13,
            spaceAfter=0,
        ),
        "table_caption": ParagraphStyle(
            "TableCaption",
            parent=body,
            fontName="Helvetica",
            fontSize=10,
            leading=13,
            alignment=TA_CENTER,
            textColor=HexColor("#4B5563"),
            spaceBefore=4,
            spaceAfter=8,
        ),
        "figure_caption": ParagraphStyle(
            "FigureCaption",
            parent=body,
            fontName="Helvetica",
            fontSize=9,
            leading=12,
            alignment=TA_CENTER,
            textColor=HexColor("#4B5563"),
            spaceBefore=3,
            spaceAfter=8,
        ),
        "centered_12": ParagraphStyle(
            "Centered12",
            parent=body,
            fontSize=12,
            leading=16,
            alignment=TA_CENTER,
            spaceAfter=6,
        ),
        "certificate_title": ParagraphStyle(
            "CertificateTitle",
            parent=body,
            fontName="Helvetica-Bold",
            fontSize=36,
            leading=42,
            alignment=TA_CENTER,
            textColor=accent,
            spaceAfter=10,
        ),
        "certificate_recipient": ParagraphStyle(
            "CertificateRecipient",
            parent=body,
            fontName="Helvetica-Bold",
            fontSize=28,
            leading=34,
            alignment=TA_CENTER,
            spaceAfter=8,
        ),
        "certificate_text": ParagraphStyle(
            "CertificateText",
            parent=body,
            fontSize=14,
            leading=19,
            alignment=TA_CENTER,
            spaceAfter=6,
        ),
        "certificate_small": ParagraphStyle(
            "CertificateSmall",
            parent=body,
            fontSize=12,
            leading=16,
            alignment=TA_CENTER,
            spaceAfter=4,
        ),
        "certificate_line": ParagraphStyle(
            "CertificateLine",
            parent=body,
            fontSize=12,
            leading=16,
            alignment=TA_CENTER,
            spaceAfter=12,
        ),
    }


def _spans_markup(spans) -> str:
    chunks: list[str] = []
    for span in spans:
        markup = escape(span.text)
        if span.placeholder:
            markup = f'<font backColor="#FFFF00">{markup}</font>'
        if span.bold:
            markup = f"<b>{markup}</b>"
        if span.italic:
            markup = f"<i>{markup}</i>"
        chunks.append(markup)
    return "".join(chunks)


def _tint(color: HexColor) -> Color:
    return Color(*[channel + (1.0 - channel) * 0.88 for channel in (color.red, color.green, color.blue)])


def _column_widths(block: TableBlock, available: float) -> list[float]:
    counts = [len(plain_text(cell)) for cell in block.header]
    for row in block.rows:
        for index, cell in enumerate(row):
            counts[index] = max(counts[index], len(plain_text(cell)))
    weights = [max(6, count) for count in counts]
    total = sum(weights)
    floor = available * 0.07
    widths = [max(floor, available * weight / total) for weight in weights]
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


def _table_flowables(
    block: TableBlock,
    styles: dict[str, ParagraphStyle],
    available_width: float,
    accent: HexColor,
    table_counter: list[int],
) -> list:
    table_counter[0] += 1
    widths = _column_widths(block, available_width)
    header = [
        Paragraph(_spans_markup(cells), styles["table_header"])
        for cells in block.header
    ]
    data = [header]
    data.extend(
        [Paragraph(_spans_markup(cells), styles["table_cell"]) for cells in row]
        for row in block.rows
    )
    table = Table(data, colWidths=widths, repeatRows=1, hAlign="LEFT")
    table.setStyle(
        TableStyle(
            [
                ("GRID", (0, 0), (-1, -1), 0.5, HexColor("#B8BFC8")),
                ("BACKGROUND", (0, 0), (-1, 0), _tint(accent)),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("LEFTPADDING", (0, 0), (-1, -1), 6),
                ("RIGHTPADDING", (0, 0), (-1, -1), 6),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    caption = Paragraph(
        f"<b>Table {table_counter[0]}: {_spans_markup(block.caption)}</b>",
        styles["table_caption"],
    )
    return [table, caption, Spacer(1, 6)]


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


def _image_dimensions(
    path: Path, max_width: float, max_height: float
) -> tuple[float, float] | None:
    try:
        width, height = ImageReader(str(path)).getSize()
    except Exception:
        return None
    if not width or not height:
        return None
    scale = min(1.0, max_width / width, max_height / height)
    return width * scale, height * scale


def _image_flowable(
    path: Path, max_width: float, max_height: float
) -> Image | None:
    dimensions = _image_dimensions(path, max_width, max_height)
    if dimensions is None:
        return None
    width, height = dimensions
    try:
        image = Image(str(path), width=width, height=height)
        image.hAlign = "CENTER"
        return image
    except Exception:
        return None


def _figure_paragraph(number: int, caption: str, styles) -> Paragraph:
    return Paragraph(
        f"Figure {number}: {escape(caption)}", styles["figure_caption"]
    )


def _image_placeholder(styles) -> Paragraph:
    return Paragraph(f"<i>{_IMAGE_PLACEHOLDER}</i>", styles["figure_caption"])


def _image_flowables(
    block: ImageBlock,
    styles,
    available_width: float,
    images: dict[str, DocumentImage] | None,
    figure_counter: list[int],
) -> list:
    flowables: list = []
    image_map = images or {}
    for start in range(0, len(block.ids), 3):
        ids = block.ids[start : start + 3]
        columns = len(ids)
        column_width = available_width / columns
        cells: list[list] = []
        for image_id in ids:
            image = image_map.get(image_id)
            caption = _image_caption(image)
            number = figure_counter[0] + 1
            figure_counter[0] = number

            path = _image_path(image)
            cell: list = []
            image_flowable = None
            if path is not None:
                image_flowable = _image_flowable(
                    path, column_width - 12, _MAX_IMAGE_HEIGHT
                )
            if image_flowable is None:
                cell.append(_image_placeholder(styles))
            else:
                cell.append(image_flowable)
            cell.append(_figure_paragraph(number, caption, styles))
            cells.append(cell)

        if columns == 1:
            flowables.append(KeepTogether(cells[0] + [Spacer(1, 4)]))
            continue

        table = Table(
            [cells], colWidths=[column_width] * columns, hAlign="CENTER"
        )
        table.setStyle(
            TableStyle(
                [
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("LEFTPADDING", (0, 0), (-1, -1), 4),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 4),
                    ("TOPPADDING", (0, 0), (-1, -1), 2),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 2),
                ]
            )
        )
        flowables.append(KeepTogether([table, Spacer(1, 4)]))
    return flowables


def _section_flowables(
    text: str,
    styles: dict[str, ParagraphStyle],
    *,
    available_width: float,
    accent: HexColor,
    table_counter: list[int],
    default_kind: str = PARAGRAPH,
    figure_counter: list[int] | None = None,
    images: dict[str, DocumentImage] | None = None,
) -> list:
    flowables: list = []
    for block in parse_section(text, default_kind=default_kind):
        if block.kind == TABLE:
            flowables.extend(
                _table_flowables(block, styles, available_width, accent, table_counter)
            )
            continue
        if block.kind == IMAGE:
            flowables.extend(
                _image_flowables(
                    block,
                    styles,
                    available_width,
                    images,
                    figure_counter if figure_counter is not None else [0],
                )
            )
            continue
        if block.kind == SUBHEADING:
            flowables.append(
                Paragraph(_spans_markup(block.spans), styles["subheading"])
            )
            continue
        if block.kind == BULLET:
            style = styles["bullet"]
            bullet_text = "•"
        elif block.kind == NUMBER:
            style = styles["bullet"]
            bullet_text = block.marker
        else:
            style = styles["body"]
            bullet_text = None
        flowables.append(
            Paragraph(_spans_markup(block.spans), style, bulletText=bullet_text)
        )
    return flowables


def _institutional_header(canvas, doc, owner: User, brand: HexColor) -> None:
    page_width, page_height = letter
    canvas.saveState()

    top_y = page_height - 0.45 * inch
    path = resolve_logo_path(owner)
    if path is not None:
        dimensions = _logo_dimensions(path, 1.4 * inch, 0.65 * inch)
        if dimensions is not None:
            width, height = dimensions
            try:
                canvas.drawImage(
                    str(path),
                    (page_width - width) / 2,
                    top_y - height,
                    width=width,
                    height=height,
                    preserveAspectRatio=True,
                    mask="auto",
                )
                top_y -= height + 4
            except Exception:  # noqa: BLE001
                pass

    org_name = strip_image_markers(owner.org_name or "").strip()
    if org_name:
        canvas.setFillColor(brand)
        canvas.setFont("Helvetica-Bold", 12)
        canvas.drawCentredString(page_width / 2, top_y - 12, org_name)
        top_y -= 22

    canvas.setStrokeColor(brand)
    canvas.setLineWidth(1)
    canvas.line(0.9 * inch, top_y - 4, page_width - 0.9 * inch, top_y - 4)
    canvas.restoreState()


def _certificate_border(canvas, doc, brand: HexColor) -> None:
    page_width, page_height = letter
    canvas.saveState()
    canvas.setStrokeColor(brand)
    canvas.setLineWidth(3)
    canvas.rect(
        0.5 * inch,
        0.5 * inch,
        page_width - 1.0 * inch,
        page_height - 1.0 * inch,
    )
    canvas.restoreState()


def _academic_story(
    document: DocumentModel,
    document_type: DocumentType,
    owner: User,
    styles: dict[str, ParagraphStyle],
    available_width: float,
    accent: HexColor,
    table_counter: list[int],
    figure_counter: list[int],
    images: dict[str, DocumentImage],
) -> list:
    content = _content_of(document)
    story: list = [Spacer(1, 1.1 * inch)]

    story.append(Paragraph(escape(strip_image_markers(document.title)), styles["title"]))
    story.append(
        Paragraph(escape(strip_image_markers(document_type.name)), styles["subtitle"])
    )
    org_name = strip_image_markers(owner.org_name or "").strip()
    if org_name:
        story.append(Paragraph(escape(org_name), styles["org"]))
    story.append(Spacer(1, 0.15 * inch))
    story.append(
        Paragraph(f"Generated on {date.today().isoformat()}", styles["meta"])
    )
    story.append(PageBreak())

    number = 0
    for section in document_type.section_schema:
        key = section["key"]
        text = content.get(key, "")
        if not text.strip():
            continue
        if key in _REFERENCES_KEYS:
            story.append(
                Paragraph(
                    escape(strip_image_markers(section["title"])), styles["heading"]
                )
            )
            story.extend(
                _section_flowables(
                    text,
                    styles,
                    available_width=available_width,
                    accent=accent,
                    table_counter=table_counter,
                    default_kind=BULLET,
                    figure_counter=figure_counter,
                    images=images,
                )
            )
            continue
        number += 1
        story.append(
            Paragraph(
                escape(f"{number}. {strip_image_markers(section['title'])}"),
                styles["heading"],
            )
        )
        story.extend(
            _section_flowables(
                text,
                styles,
                available_width=available_width,
                accent=accent,
                table_counter=table_counter,
                figure_counter=figure_counter,
                images=images,
            )
        )
    return story


def _institutional_story(
    document: DocumentModel,
    document_type: DocumentType,
    styles: dict[str, ParagraphStyle],
    available_width: float,
    accent: HexColor,
    table_counter: list[int],
    figure_counter: list[int],
    images: dict[str, DocumentImage],
) -> list:
    content = _content_of(document)
    story: list = [
        Spacer(1, 0.1 * inch),
        Paragraph(
            escape(strip_image_markers(document.title)),
            styles["title_institutional"],
        ),
    ]

    for section in document_type.section_schema:
        key = section["key"]
        text = content.get(key, "")
        if not text.strip():
            continue
        story.append(
            Paragraph(
                escape(strip_image_markers(section["title"])), styles["heading"]
            )
        )
        story.extend(
            _section_flowables(
                text,
                styles,
                available_width=available_width,
                accent=accent,
                table_counter=table_counter,
                figure_counter=figure_counter,
                images=images,
            )
        )
    return story


def _professional_story(
    document: DocumentModel,
    document_type: DocumentType,
    styles: dict[str, ParagraphStyle],
    available_width: float,
    accent: HexColor,
    table_counter: list[int],
    figure_counter: list[int],
    images: dict[str, DocumentImage],
) -> list:
    content = _content_of(document)
    story: list = [
        Paragraph(
            escape(strip_image_markers(document.title)), styles["title_medium"]
        )
    ]

    for section in document_type.section_schema:
        key = section["key"]
        text = content.get(key, "")
        if not text.strip():
            continue
        story.append(
            Paragraph(
                escape(strip_image_markers(section["title"])), styles["heading"]
            )
        )
        story.extend(
            _section_flowables(
                text,
                styles,
                available_width=available_width,
                accent=accent,
                table_counter=table_counter,
                figure_counter=figure_counter,
                images=images,
            )
        )
    return story


def _certificate_story(
    document: DocumentModel,
    owner: User,
    styles: dict[str, ParagraphStyle],
) -> list:
    content = _content_of(document)
    story: list = [Spacer(1, 0.35 * inch)]

    logo = _logo_flowable(owner)
    if logo is not None:
        story.append(logo)
        story.append(Spacer(1, 0.2 * inch))

    title = strip_image_markers(
        str(content.get("certificate_title") or document.title)
    )
    story.append(Paragraph(escape(title), styles["certificate_title"]))
    story.append(Spacer(1, 0.15 * inch))
    story.append(
        Paragraph("This is to certify that", styles["certificate_small"])
    )

    recipient = strip_image_markers(str(content.get("recipient_name", "") or ""))
    if recipient:
        story.append(
            Paragraph(escape(recipient), styles["certificate_recipient"])
        )
    event_description = strip_image_markers(
        str(content.get("event_description", "") or "")
    )
    if event_description:
        story.append(
            Paragraph(escape(event_description), styles["certificate_text"])
        )
    event_dates = strip_image_markers(str(content.get("event_dates", "") or ""))
    if event_dates:
        story.append(Paragraph(escape(event_dates), styles["certificate_small"]))

    story.append(Spacer(1, 0.55 * inch))

    signatures = strip_image_markers(str(content.get("signatures", "") or ""))
    signature_lines = [
        line.strip() for line in signatures.splitlines() if line.strip()
    ]
    if signature_lines:
        for line in signature_lines:
            story.append(
                Paragraph("__________________________", styles["certificate_line"])
            )
            story.append(Paragraph(escape(line), styles["certificate_small"]))
    else:
        story.append(
            Paragraph("__________________________", styles["certificate_line"])
        )
    return story


def build_document_pdf(
    document: DocumentModel,
    document_type: DocumentType,
    owner: User,
    images: list[DocumentImage] | None = None,
) -> Path:
    """Render a document to .pdf and return the path it was saved to."""
    target_dir = Path(settings.STORAGE_PATH) / str(owner.id) / str(document.id)
    target_dir.mkdir(parents=True, exist_ok=True)
    target = target_dir / "document.pdf"
    temp = target.with_name("document.pdf.tmp")

    brand = _brand_color(owner)
    styles = _styles(brand)

    category = document_type.category
    logo_path = resolve_logo_path(owner)
    has_institutional_branding = bool(
        strip_image_markers(owner.org_name or "").strip() or logo_path
    )

    page_kwargs = {
        "pagesize": letter,
        "leftMargin": 0.9 * inch,
        "rightMargin": 0.9 * inch,
        "bottomMargin": 0.9 * inch,
        "title": strip_image_markers(document.title),
        "subject": strip_image_markers(document_type.name),
    }
    if category == DocumentCategory.institutional and has_institutional_branding:
        page_kwargs["topMargin"] = 1.5 * inch
    elif category == DocumentCategory.certificate:
        page_kwargs["leftMargin"] = 1.0 * inch
        page_kwargs["rightMargin"] = 1.0 * inch
        page_kwargs["topMargin"] = 1.0 * inch
        page_kwargs["bottomMargin"] = 1.0 * inch
    else:
        page_kwargs["topMargin"] = 0.9 * inch

    template = SimpleDocTemplate(str(temp), **page_kwargs)
    table_counter = [0]
    figure_counter = [0]
    image_map = {str(image.id): image for image in images or []}
    table_kwargs = {
        "available_width": template.width,
        "accent": brand,
        "table_counter": table_counter,
        "figure_counter": figure_counter,
        "images": image_map,
    }

    if category == DocumentCategory.academic:
        story = _academic_story(document, document_type, owner, styles, **table_kwargs)
        on_first = on_later = None
    elif category == DocumentCategory.institutional:
        story = _institutional_story(document, document_type, styles, **table_kwargs)
        if has_institutional_branding:
            on_first = on_later = partial(
                _institutional_header, owner=owner, brand=brand
            )
        else:
            on_first = on_later = None
    elif category == DocumentCategory.certificate:
        story = _certificate_story(document, owner, styles)
        on_first = on_later = partial(_certificate_border, brand=brand)
    else:
        story = _professional_story(document, document_type, styles, **table_kwargs)
        on_first = on_later = None

    build_kwargs = {}
    if on_first is not None:
        build_kwargs["onFirstPage"] = on_first
    if on_later is not None:
        build_kwargs["onLaterPages"] = on_later

    try:
        template.build(story, **build_kwargs)
        temp.replace(target)
    finally:
        if temp.exists():
            try:
                temp.unlink()
            except OSError:
                pass

    return target
