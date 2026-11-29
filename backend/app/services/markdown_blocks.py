"""Shared lightweight Markdown parsing for generated document sections."""

import re
from dataclasses import dataclass

PARAGRAPH = "paragraph"
BULLET = "bullet"
NUMBER = "number"
SUBHEADING = "subheading"

_INLINE_RE = re.compile(
    r"\[ADD:\s*[^\]]*\]"
    r"|\*\*\*(?P<bold_italic>.+?)\*\*\*"
    r"|\*\*(?P<bold>.+?)\*\*"
    r"|\*(?P<italic>[^*]+?)\*"
)
_BULLET_RE = re.compile(r"^\s*[-*•]\s+(.*)$")
_NUMBER_RE = re.compile(r"^\s*(\d+)[.)]\s+(.*)$")
_SUBHEADING_RE = re.compile(r"^\s*###\s+(.*?)\s*#*\s*$")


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


def parse_section(text: str, default_kind: str = PARAGRAPH) -> list[SectionBlock]:
    """Parse section text into paragraph, list and subheading blocks.

    Lines with no Markdown become plain paragraph blocks, preserving the
    original one-paragraph-per-line rendering for unformatted text.
    """
    blocks: list[SectionBlock] = []
    for line in (text or "").splitlines():
        stripped = line.strip()
        if not stripped:
            continue

        subheading = _SUBHEADING_RE.match(stripped)
        if subheading:
            blocks.append(
                SectionBlock(SUBHEADING, tuple(_inline_spans(subheading.group(1))))
            )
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
            continue

        bullet = _BULLET_RE.match(stripped)
        if bullet:
            blocks.append(
                SectionBlock(BULLET, tuple(_inline_spans(bullet.group(1))), "•")
            )
            continue

        marker = "•" if default_kind == BULLET else None
        blocks.append(SectionBlock(default_kind, tuple(_inline_spans(stripped)), marker))
    return blocks
