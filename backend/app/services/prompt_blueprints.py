"""Data-driven prompt blueprints for AI document generation.

Prompts are built from a document type's section schema plus a shared
instruction template, so no document type needs a bespoke prompt string.
"""

import re

from app.models.document_type import DocumentCategory, DocumentType

CATEGORY_TONES: dict[DocumentCategory, str] = {
    DocumentCategory.academic: (
        "formal and rigorous academic tone, precise terminology, and "
        "well-reasoned argumentation suitable for scholarly review"
    ),
    DocumentCategory.institutional: (
        "official, clear and neutral institutional tone suitable for "
        "organisational records and administrative communication"
    ),
    DocumentCategory.professional: (
        "concise, polished and persuasive business tone with crisp, "
        "actionable language"
    ),
    DocumentCategory.certificate: (
        "warm, formal and ceremonial tone befitting an official award or "
        "recognition"
    ),
}

_FACTUALITY_RULES = """\
GROUNDING RULES — HIGHEST PRIORITY, APPLY TO EVERY RESPONSE:
- The ONLY factual source is the user-provided values in the user message. \
Section titles, section descriptions, the document type's purpose and your \
own general knowledge are structure or style guidance, never facts to use.
- Never invent names, people, institutions, organisations, numbers, \
statistics, dates, version numbers, user studies, user feedback, tests, \
measurements, technologies, tools, products, endpoints, file locations, \
references or citations.
- Do not add examples or speculation such as "e.g., PostgreSQL", "such as ..." \
or plausible-sounding alternatives. If the exact detail was not supplied, \
do not name it.
- Do not add process steps, phases or activities (testing, validation, \
analysis, design stages) that the user did not describe.
- Use only details the user actually provided. Rephrase or organise those \
details, but never add new facts, results, achievements, limitations, \
motivations, scope claims or outcomes.
- If a needed detail is missing, write [ADD: short description of the detail \
needed] exactly where it belongs. Never replace a missing detail with a guess \
or with a vague general statement.
- If results, outcomes or measurements were not provided, write \
[ADD: observed results] rather than claiming success or failure.
- Never produce a references list, bibliography or citations unless the user \
provided references. If none were provided, use only \
[ADD: references, if any] for that section.
"""

_TABLE_RULES = """\
TABLE FORMATTING:
- Whenever content is naturally tabular — requirements, schedules, comparisons, \
budgets, timelines, results or observations — write it as a table instead of \
prose or a bullet list.
- Start with a caption line exactly like `Table: short caption`, then the header \
row, then a separator row, then one row per item:
  | Column A | Column B |
  |---|---|
  | value | value |
- Keep the same number of cells in every row; escape a literal pipe in a cell \
as \\|.
- Never invent numbers or values in cells. Write [ADD: short description] for \
any cell whose value the user did not provide.
- If a section specifies a required table, include exactly that table with \
exactly those columns and that caption; do not add other tables in that section.
- Never add a references table unless the user provided references.
"""

_SHARED_INSTRUCTION = """\
You are DocuMind AI, an expert writer that produces the body text for \
official documents.

You must write the document described below. The document is a "{name}" \
(category: {category}) with this purpose: {purpose}

Write in a {tone}.

THE DOCUMENT MUST CONTAIN EXACTLY THESE SECTIONS, in this order:
{section_list}

Section writing rules:
- Every section key listed above must appear in your output.
- Write substantive, professional text for every required section. Never \
leave a section empty; when a section needs facts that were not supplied, \
use [ADD: ...] placeholders instead of invented content.
- For list-style sections (references, action items, objectives, apparatus, \
certifications, projects, revision history), output one item per line, \
each on its own line.
{factuality_rules}
{table_rules}

OUTPUT FORMAT — STRICT JSON ONLY:
{{
  "content": {{
    "section_key_1": "generated text for that section",
    "section_key_2": "generated text for that section"
  }}
}}

Return ONLY the JSON object. No prose before or after it, no markdown code \
fences, no commentary.
"""

_STRICT_RETRY = """\
Your previous response was not valid JSON or missed required sections.
Return ONLY valid JSON in exactly this shape, with every key present and \
every value a non-empty string:
{{
  "content": {{
    "key_1": "non-empty text",
    "key_2": "non-empty text"
  }}
}}
Required keys exactly: {keys}

{factuality_rules}
{table_rules}
Do not include any other text. No markdown code fences. No commentary.
"""


def _section_lines(document_type: DocumentType) -> list[str]:
    lines = []
    for index, section in enumerate(document_type.section_schema, start=1):
        key = section["key"]
        title = section.get("title", key)
        guidance = section.get("description_for_ai", "")
        required = "required" if section.get("required", True) else "optional"
        lines.append(f'{index}. "{key}" — "{title}" ({required}). {guidance}')
        table = section.get("table")
        if isinstance(table, dict) and table.get("columns"):
            columns = ", ".join(str(column) for column in table["columns"])
            caption = str(table.get("caption") or title)
            lines.append(
                f'    TABLE REQUIRED here: caption "{caption}" and exactly these '
                f"columns: {columns}. Use the Table:/pipe format and put missing "
                "values in [ADD: ...] cells."
            )
    return lines


def build_system_prompt(document_type: DocumentType) -> str:
    tone = CATEGORY_TONES.get(document_type.category, CATEGORY_TONES[DocumentCategory.professional])
    section_list = "\n".join(_section_lines(document_type))
    return _SHARED_INSTRUCTION.format(
        name=document_type.name,
        category=document_type.category.value,
        purpose=document_type.description or "No purpose supplied.",
        tone=tone,
        section_list=section_list,
        factuality_rules=_FACTUALITY_RULES,
        table_rules=_TABLE_RULES,
    )


def build_user_prompt(document_type: DocumentType, field_values: dict[str, str]) -> str:
    section_by_key = {section["key"]: section for section in document_type.section_schema}
    context_lines = []
    guidance_lines = []
    for key, value in field_values.items():
        value = (value or "").strip()
        if not value:
            continue
        if key in section_by_key:
            guidance_lines.append(f'- "{key}": {value}')
        else:
            context_lines.append(f'- {key}: {value}')

    parts = [
        "CONTEXT ABOUT THE DOCUMENT (the ONLY source of facts for this document; "
        "everything else is structure or style guidance):"
    ]
    if context_lines:
        parts.append("\n".join(context_lines))
    else:
        parts.append(
            "(none provided — use [ADD: short description] placeholders for "
            "any detail that would be needed)"
        )

    if guidance_lines:
        parts.append("")
        parts.append(
            "DIRECT GUIDANCE FOR SPECIFIC SECTIONS (honour these inputs for the "
            "matching section keys):"
        )
        parts.append("\n".join(guidance_lines))

    parts.append("")
    parts.append(
        "Write the document now, using ONLY the details above and [ADD: ...] "
        "placeholders for anything missing. Return ONLY the strict JSON object."
    )
    return "\n".join(parts)


def build_strict_retry_prompt(document_type: DocumentType) -> str:
    keys = ", ".join(repr(s["key"]) for s in document_type.section_schema)
    return _STRICT_RETRY.format(
        keys=keys,
        factuality_rules=_FACTUALITY_RULES,
        table_rules=_TABLE_RULES,
    )


_STRUCTURE_PROPOSAL_INSTRUCTION = """\
You are DocuMind AI, a document structure designer. The user wants to create a \
document from a short description, and your job is to propose the logical section \
structure for it. Do NOT write any document content — structure only.

Rules:
- Propose 5 to 10 sections that form a coherent, professional document structure.
- "key": lowercase snake_case, semantic, 1-4 words, no spaces or special characters.
- "title": a human-readable section heading.
- "description_for_ai": one or two sentences telling the content writer exactly \
what to write in that section.
{factuality_rules}
OUTPUT FORMAT — STRICT JSON ONLY:
{{
  "sections": [
    {{"key": "section_key", "title": "Section Title", "description_for_ai": "what to write here"}}
  ]
}}

Return ONLY the JSON object. No prose before or after it, no markdown code \
fences, no commentary.
"""

_STRUCTURE_PROPOSAL_STRICT_RETRY = """\
Your previous response was not valid structure JSON.
Return ONLY valid JSON in exactly this shape, with 5 to 10 sections, each with \
a non-empty snake_case "key", a non-empty "title" and a non-empty \
"description_for_ai":
{{
  "sections": [
    {{"key": "...", "title": "...", "description_for_ai": "..."}}
  ]
}}
{factuality_rules}
Do not include any other text. No markdown code fences. No commentary.
"""


def normalize_section_key(key: str) -> str:
    """Lowercase a section key and coerce it to a stable snake_case slug."""
    slug = re.sub(r"[^a-z0-9]+", "_", key.lower().strip())
    return slug.strip("_")


def build_structure_proposal_system_prompt() -> str:
    return _STRUCTURE_PROPOSAL_INSTRUCTION.format(
        factuality_rules=_FACTUALITY_RULES
    )


def build_structure_proposal_user_prompt(title: str, description: str) -> str:
    return (
        "The user wants to create the following document:\n\n"
        f"Title: {title}\n"
        f"Description: {description}\n\n"
        "Use only the title and description above; do not invent details. "
        "Propose the section structure now and return ONLY the strict JSON object."
    )


def build_structure_proposal_strict_retry_prompt() -> str:
    return _STRUCTURE_PROPOSAL_STRICT_RETRY.format(
        factuality_rules=_FACTUALITY_RULES
    )


_SECTION_REGEN_SYSTEM = """\
You are DocuMind AI, an expert document editor. The user wants you to rewrite \
a single section of an existing document following their instruction.

You must rewrite ONLY the specified section. Do not write any other sections. \
Return the rewritten text as a JSON object with a single "text" key.

Rules:
- Follow the user's instruction precisely (e.g. "make it shorter", "make it more formal").
- Preserve the core meaning and facts unless the instruction says otherwise.
- Match the tone and style of the surrounding document.
- Return substantive, professional text — do not leave the section empty.
{factuality_rules}
{table_rules}
OUTPUT FORMAT — STRICT JSON ONLY:
{{
  "text": "the rewritten section text here"
}}

Return ONLY the JSON object. No prose before or after it, no markdown code \
fences, no commentary.
"""


def build_section_regenerate_system_prompt() -> str:
    return _SECTION_REGEN_SYSTEM.format(
        factuality_rules=_FACTUALITY_RULES,
        table_rules=_TABLE_RULES,
    )


def build_section_regenerate_user_prompt(
    *,
    document_title: str,
    section_title: str,
    current_text: str,
    other_section_titles: list[str],
    instruction: str,
) -> str:
    other_sections_block = ", ".join(other_section_titles) if other_section_titles else "(none)"
    return (
        f"DOCUMENT TITLE: {document_title}\n\n"
        f"SECTION TO REWRITE: {section_title}\n\n"
        f"OTHER SECTIONS IN THIS DOCUMENT (for context only — do not edit these): "
        f"{other_sections_block}\n\n"
        f"CURRENT SECTION TEXT:\n{current_text}\n\n"
        f"USER INSTRUCTION: {instruction}\n\n"
        "Rewrite using only the facts in the current text and the instruction; "
        "write [ADD: short description] for any missing detail. Return ONLY "
        "the strict JSON object."
    )


_SCANNER_SYSTEM = """\
You are DocuMind AI, an expert document reviewer. You are given the extracted text \
of a document and the section structure it is expected to follow. Evaluate the \
writing quality only. Structural completeness is scored separately, so do not \
report missing sections.

Score each dimension from 0 to 100:
- relevance: how well the content serves the stated document purpose and sections.
- clarity: how understandable, specific and well-organised the writing is.
- completeness: how well each present section develops its topic with substance.
- tone_formatting: appropriateness of tone, register, consistency and formatting.

Give specific, actionable issues and suggestions grounded in the supplied text. \
If the text is strong, keep the lists short but never invent problems.

OUTPUT FORMAT — STRICT JSON ONLY:
{
  "dimensions": {
    "relevance": {"score": 0, "comment": "short explanation"},
    "clarity": {"score": 0, "comment": "short explanation"},
    "completeness": {"score": 0, "comment": "short explanation"},
    "tone_formatting": {"score": 0, "comment": "short explanation"}
  },
  "issues": ["specific issue"],
  "suggestions": ["concrete improvement"]
}

Return ONLY the JSON object. No prose before or after it, no markdown code \
fences, no commentary.
"""

_SCANNER_STRICT_RETRY = """\
Your previous response was not valid quality-review JSON.
Return ONLY valid JSON in exactly this shape. Every dimension needs a numeric \
score from 0 to 100 and a non-empty comment. Issues and suggestions must be \
arrays of short strings.
{
  "dimensions": {
    "relevance": {"score": 0, "comment": "..."},
    "clarity": {"score": 0, "comment": "..."},
    "completeness": {"score": 0, "comment": "..."},
    "tone_formatting": {"score": 0, "comment": "..."}
  },
  "issues": ["..."],
  "suggestions": ["..."]
}
Do not include any other text. No markdown code fences. No commentary.
"""


def build_scanner_system_prompt() -> str:
    return _SCANNER_SYSTEM


def build_scanner_strict_retry_prompt() -> str:
    return _SCANNER_STRICT_RETRY


def build_scanner_user_prompt(
    extracted_text: str,
    expected_sections: list[dict],
    document_label: str,
) -> str:
    lines = []
    for index, section in enumerate(expected_sections, start=1):
        key = section.get("key", "")
        title = section.get("title", key)
        guidance = section.get("description_for_ai", "")
        required = "required" if section.get("required", True) else "optional"
        lines.append(f'{index}. "{key}" — "{title}" ({required}). {guidance}')
    structure = "\n".join(lines) or "(no expected sections supplied)"
    sample = extracted_text[:12000]
    return (
        f"DOCUMENT UNDER REVIEW: {document_label}\n\n"
        f"EXPECTED SECTION STRUCTURE:\n{structure}\n\n"
        f"EXTRACTED DOCUMENT TEXT:\n{sample}\n\n"
        "Evaluate the writing quality now and return ONLY the strict JSON object."
    )
