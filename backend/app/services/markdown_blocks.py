"""Shared lightweight Markdown parsing for generated document sections."""

import re
from dataclasses import dataclass

PARAGRAPH = "paragraph"
BULLET = "bullet"
NUMBER = "number"
SUBHEADING = "subheading"
TABLE = "table"
IMAGE = "image"

_IMAGE_MARKER_RE = re.compile(r"\{\{\s*image\s*:\s*([^{}\s]+)\s*\}\}")
_INLINE_RE = re.compile(
    r"\[ADD:\s*[^\]]*\]"
    r"|\*\*\*(?P<bold_italic>.+?)\*\*\*"
    r"|\*\*(?P<bold>.+?)\*\*"
    r"|\*(?P<italic>[^*]+?)\*"
)
_BULLET_RE = re.compile(r"^\s*[-*•]\s+(.*)$")
_NUMBER_RE = re.compile(r"^\s*(\d+)[.)]\s+(.*)$")
_SUBHEADING_RE = re.compile(r"^\s*###\s+(.*?)\s*#*\s*$")
_CAPTION_RE = re.compile(r"^\s*table\s*:\s*(.*?)\s*$", re.IGNORECASE)
_PIPE_RE = re.compile(r"(?<!\\)\|")
_SEPARATOR_CELL_RE = re.compile(r"^:?-{3,}:?$")


@dataclass(frozen=True)
class InlineSpan:
    text: str
    bold: bool = False
    italic: bool = False
    placeholder: bool = False


@dataclass(frozen=True)
class SectionBlock:
    kind: str
    spans: tuple[InlineSpan, ...]
    marker: str | None = None

    @property
    def text(self) -> str:
        return "".join(span.text for span in self.spans)


@dataclass(frozen=True)
class ImageBlock:
    ids: tuple[str, ...]
    kind: str = IMAGE


@dataclass(frozen=True)
class TableBlock:
    caption: tuple[InlineSpan, ...]
    header: tuple[tuple[InlineSpan, ...], ...]
    rows: tuple[tuple[tuple[InlineSpan, ...], ...], ...]
    kind: str = TABLE

    @property
    def columns(self) -> int:
        return len(self.header)


def plain_text(spans: tuple[InlineSpan, ...]) -> str:
    return "".join(span.text for span in spans)


def strip_image_markers(text: str | None) -> str:
    return _IMAGE_MARKER_RE.sub("", text or "")


def _image_ids(line: str) -> tuple[str, ...]:
    ids: list[str] = []
    cursor = 0
    for match in _IMAGE_MARKER_RE.finditer(line):
        if line[cursor : match.start()].strip():
            return ()
        ids.append(match.group(1))
        cursor = match.end()
    if not ids or line[cursor:].strip():
        return ()
    return tuple(ids)


def _merge(spans: list[InlineSpan]) -> list[InlineSpan]:
    merged: list[InlineSpan] = []
    for span in spans:
        if merged:
            previous = merged[-1]
            if (
                previous.bold == span.bold
                and previous.italic == span.italic
                and previous.placeholder == span.placeholder
            ):
                merged[-1] = InlineSpan(
                    previous.text + span.text,
                    previous.bold,
                    previous.italic,
                    previous.placeholder,
                )
                continue
        merged.append(span)
    return merged


def _inline_spans(
    text: str, bold: bool = False, italic: bool = False
) -> list[InlineSpan]:
    text = strip_image_markers(text)
    spans: list[InlineSpan] = []
    position = 0
    for match in _INLINE_RE.finditer(text):
        if match.start() > position:
            spans.append(InlineSpan(text[position : match.start()], bold, italic))
        if match.group("bold_italic") is not None:
            spans.extend(_inline_spans(match.group("bold_italic"), True, True))
        elif match.group("bold") is not None:
            spans.extend(_inline_spans(match.group("bold"), True, italic))
        elif match.group("italic") is not None:
            spans.extend(_inline_spans(match.group("italic"), bold, True))
        else:
            spans.append(InlineSpan(match.group(0), bold, italic, True))
        position = match.end()
    if position < len(text):
        spans.append(InlineSpan(text[position:], bold, italic))
    return _merge(spans)


def _split_row(line: str) -> list[str]:
    cells = _PIPE_RE.split(line.strip())
    if cells and not cells[0].strip():
        cells = cells[1:]
    if cells and not cells[-1].strip():
        cells = cells[:-1]
    return [cell.strip().replace(r"\|", "|") for cell in cells]


def _is_separator(cells: list[str]) -> bool:
    return bool(cells) and all(
        _SEPARATOR_CELL_RE.fullmatch(cell.replace(" ", "")) for cell in cells
    )


def _table_at(
    lines: list[str], index: int
) -> tuple[TableBlock, int] | None:
    caption = ""
    row_index = index
    caption_match = _CAPTION_RE.match(lines[index].strip())
    if caption_match is not None:
        caption = caption_match.group(1)
        row_index += 1
        while row_index < len(lines) and not lines[row_index].strip():
            row_index += 1

    if row_index + 1 >= len(lines):
        return None

    header_line = lines[row_index]
    if not _PIPE_RE.search(header_line):
        return None
    header_cells = _split_row(header_line)
    if len(header_cells) < 2 or _is_separator(header_cells):
        return None

    separator_cells = _split_row(lines[row_index + 1])
    if not _is_separator(separator_cells):
        return None

    width = len(header_cells)
    header = tuple(tuple(_inline_spans(cell)) for cell in header_cells)
    rows: list[tuple[tuple[InlineSpan, ...], ...]] = []
    cursor = row_index + 2
    while cursor < len(lines):
        line = lines[cursor].strip()
        if not line or not _PIPE_RE.search(line):
            break
        cells = _split_row(line)
        if len(cells) < 2 or _is_separator(cells):
            break
        normalized = (cells + [""] * width)[:width]
        rows.append(tuple(tuple(_inline_spans(cell)) for cell in normalized))
        cursor += 1

    return (
        TableBlock(
            tuple(_inline_spans(caption)),
            header,
            tuple(rows),
        ),
        cursor,
    )


def parse_section(
    text: str, default_kind: str = PARAGRAPH
) -> list[SectionBlock | TableBlock | ImageBlock]:
    """Parse section text into paragraphs, lists, subheadings and tables.

    Lines with no Markdown become plain paragraph blocks, preserving the
    original one-paragraph-per-line rendering for unformatted text.
    """
    blocks: list[SectionBlock | TableBlock | ImageBlock] = []
    lines = (text or "").splitlines()
    index = 0
    while index < len(lines):
        stripped = lines[index].strip()
        if not stripped:
            index += 1
            continue

        image_ids = _image_ids(stripped)
        if image_ids:
            blocks.append(ImageBlock(image_ids))
            index += 1
            continue

        table = _table_at(lines, index)
        if table is not None:
            block, index = table
            blocks.append(block)
            continue

        subheading = _SUBHEADING_RE.match(stripped)
        if subheading:
            blocks.append(
                SectionBlock(SUBHEADING, tuple(_inline_spans(subheading.group(1))))
            )
            index += 1
            continue

        numbered = _NUMBER_RE.match(stripped)
        if numbered:
            blocks.append(
                SectionBlock(
                    NUMBER,
                    tuple(_inline_spans(numbered.group(2))),
                    f"{numbered.group(1)}.",
                )
            )
            index += 1
            continue

        bullet = _BULLET_RE.match(stripped)
        if bullet:
            blocks.append(
                SectionBlock(BULLET, tuple(_inline_spans(bullet.group(1))), "•")
            )
            index += 1
            continue

        marker = "•" if default_kind == BULLET else None
        blocks.append(SectionBlock(default_kind, tuple(_inline_spans(stripped)), marker))
        index += 1
    return blocks
