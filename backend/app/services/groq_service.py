"""Groq-backed AI content generation with strict JSON extraction and retry."""

import asyncio
import json
import logging
import time
from typing import Callable, TypeVar

from groq import (
    APIConnectionError,
    APITimeoutError,
    AuthenticationError,
    BadRequestError,
    RateLimitError,
    AsyncGroq,
)
import httpx

from app.core.config import settings
from app.models.document_type import DocumentType
from app.services.prompt_blueprints import (
    build_scanner_strict_retry_prompt,
    build_scanner_system_prompt,
    build_scanner_user_prompt,
    build_section_regenerate_system_prompt,
    build_section_regenerate_user_prompt,
    build_strict_retry_prompt,
    build_structure_proposal_strict_retry_prompt,
    build_structure_proposal_system_prompt,
    build_structure_proposal_user_prompt,
    build_system_prompt,
    build_user_prompt,
    normalize_section_key,
)

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)
if not logger.handlers:
    handler = logging.StreamHandler()
    handler.setFormatter(logging.Formatter("%(levelname)s: %(message)s"))
    logger.addHandler(handler)
logger.propagate = False


class GroqServiceError(Exception):
    """A failure while generating content with Groq, safe to surface to clients."""

    def __init__(self, status_code: int, detail: str):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


def extract_json(text: str) -> dict:
    """Parse the first JSON object found in a model response.

    Tolerates markdown code fences and surrounding prose.
    """
    cleaned = text.strip()
    if cleaned.startswith("```"):
        lines = cleaned.splitlines()
        if lines and lines[0].startswith("```"):
            lines = lines[1:]
        if lines and lines[-1].strip() == "```":
            lines = lines[:-1]
        cleaned = "\n".join(lines).strip()

    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start == -1 or end == -1 or end <= start:
        raise ValueError("No JSON object found in model response")
    return json.loads(cleaned[start : end + 1])


def validate_content(content: dict, section_schema: list[dict]) -> tuple[bool, list[str]]:
    """Ensure every required section key is present with non-empty text.

    Returns (ok, missing_keys).
    """
    if not isinstance(content, dict):
        return False, ["content is not an object"]
    missing: list[str] = []
    for section in section_schema:
        key = section["key"]
        value = content.get(key)
        if not isinstance(value, str) or not value.strip():
            missing.append(key)
    return (not missing), missing


MAX_PROPOSED_SECTIONS = 15


def normalize_proposed_sections(raw: str) -> list[dict]:
    """Parse and normalise a structure-proposal response into section dicts.

    Raises ValueError on any malformed or unusable structure so the caller's
    retry loop can fire.
    """
    parsed = extract_json(raw)
    sections = parsed.get("sections")
    if not isinstance(sections, list) or not sections:
        raise ValueError("Response missing a non-empty 'sections' list")

    normalized: list[dict] = []
    seen: set[str] = set()
    for item in sections:
        if not isinstance(item, dict):
            raise ValueError("Each section must be an object")
        key = normalize_section_key(str(item.get("key") or ""))
        title = str(item.get("title") or "").strip()
        description = str(item.get("description_for_ai") or "").strip()
        if not key or not title:
            raise ValueError("Each section needs a non-empty key and title")
        if key in seen:
            raise ValueError(f"Duplicate section key: {key}")
        if len(normalized) >= MAX_PROPOSED_SECTIONS:
            raise ValueError(f"Too many sections (max {MAX_PROPOSED_SECTIONS})")
        seen.add(key)
        normalized.append(
            {
                "key": key[:100],
                "title": title[:200],
                "description_for_ai": description[:1000],
            }
        )
    return normalized


_SCAN_DIMENSIONS = ("relevance", "clarity", "completeness", "tone_formatting")


def _scan_string_list(raw: object, max_items: int, max_chars: int) -> list[str]:
    if not isinstance(raw, list):
        raise ValueError("Expected a list of strings")
    result: list[str] = []
    for item in raw:
        if not isinstance(item, str):
            raise ValueError("List items must be strings")
        value = item.strip()
        if value:
            result.append(value[:max_chars])
        if len(result) >= max_items:
            break
    return result


def normalize_scan_feedback(raw: str) -> dict:
    parsed = extract_json(raw)
    raw_dimensions = parsed.get("dimensions")
    if not isinstance(raw_dimensions, dict):
        raise ValueError("Response missing 'dimensions' object")

    dimensions: dict[str, dict] = {}
    for name in _SCAN_DIMENSIONS:
        item = raw_dimensions.get(name)
        if not isinstance(item, dict):
            raise ValueError(f"Missing dimension: {name}")
        score = item.get("score")
        if isinstance(score, bool) or not isinstance(score, (int, float)):
            raise ValueError(f"Invalid score for {name}")
        score = float(score)
        if score < 0 or score > 100:
            raise ValueError(f"Score out of range for {name}")
        comment = str(item.get("comment") or "").strip()
        if not comment:
            raise ValueError(f"Missing comment for {name}")
        dimensions[name] = {"score": round(score, 1), "comment": comment[:1000]}

    issues = _scan_string_list(parsed.get("issues"), 8, 500)
    suggestions = _scan_string_list(parsed.get("suggestions"), 8, 500)
    if not issues and not suggestions:
        raise ValueError("Response missing issues and suggestions")

    return {"dimensions": dimensions, "issues": issues, "suggestions": suggestions}


T = TypeVar("T")


class GroqService:
    def __init__(self) -> None:
        self.model = settings.GROQ_MODEL
        self._client_instance: AsyncGroq | None = None
        self._client_lock = asyncio.Lock()

    async def _client(self) -> AsyncGroq:
        if self._client_instance is None:
            async with self._client_lock:
                if self._client_instance is None:
                    if not settings.GROQ_API_KEY:
                        raise GroqServiceError(502, "GROQ_API_KEY is not configured")
                    http_client = httpx.AsyncClient(
                        timeout=httpx.Timeout(
                            connect=10.0,
                            read=100.0,
                            write=100.0,
                            pool=10.0,
                        )
                    )
                    self._client_instance = AsyncGroq(
                        api_key=settings.GROQ_API_KEY,
                        max_retries=0,
                        http_client=http_client,
                    )
        return self._client_instance

    async def aclose(self) -> None:
        async with self._client_lock:
            if self._client_instance is not None:
                await self._client_instance.close()
                self._client_instance = None

    async def _chat(
        self,
        system_prompt: str,
        user_prompt: str,
        *,
        strict: bool,
    ) -> str:
        messages = [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ]
        client = await self._client()
        create_kwargs: dict[str, object] = {
            "model": self.model,
            "messages": messages,
            "temperature": 0.2 if strict else 0.6,
            "max_tokens": 4000,
        }
        if self.model.startswith("openai/gpt-oss"):
            create_kwargs["reasoning_effort"] = "low"
        try:
            try:
                response = await client.chat.completions.create(
                    **create_kwargs,
                    response_format={"type": "json_object"},
                )
            except BadRequestError:
                logger.warning("Groq rejected response_format; retrying without it.")
                response = await client.chat.completions.create(**create_kwargs)
            content = response.choices[0].message.content
            if not content:
                raise GroqServiceError(502, "Groq returned an empty response")
            return content
        except AuthenticationError as exc:
            raise GroqServiceError(502, "AI service authentication failed") from exc
        except RateLimitError as exc:
            raise GroqServiceError(429, "AI service rate limit exceeded") from exc
        except APITimeoutError as exc:
            raise GroqServiceError(
                504, "The AI is taking longer than usual. Please try again."
            ) from exc
        except APIConnectionError as exc:
            raise GroqServiceError(503, "AI service unreachable") from exc
        except BadRequestError as exc:
            raise GroqServiceError(502, "AI service rejected the request") from exc
        except GroqServiceError:
            raise
        except Exception as exc:  # noqa: BLE001 - never leak internals to clients
            logger.exception("Unexpected Groq error")
            raise GroqServiceError(502, "AI service error") from exc

    def _parse_and_validate(
        self, raw: str, document_type: DocumentType
    ) -> dict:
        parsed = extract_json(raw)
        content = parsed.get("content")
        if not isinstance(content, dict):
            raise ValueError("Response missing top-level 'content' object")
        ok, missing = validate_content(content, document_type.section_schema)
        if not ok:
            raise ValueError(f"Missing or empty sections: {', '.join(missing)}")
        return content

    async def _call_with_retry(
        self,
        system_prompt: str,
        user_prompt: str,
        strict_retry_prompt: str,
        parse: Callable[[str], T],
        *,
        operation: str,
        error_message: str,
    ) -> T:
        """Call Groq and parse the response, retrying once on parse failures.

        A stricter instruction is appended on the retry attempt. Raises
        GroqServiceError(502) after a double failure.
        """
        started = time.perf_counter()
        retried = False
        try:
            for attempt, strict in enumerate((False, True), start=1):
                retried = attempt > 1
                try:
                    prompt = user_prompt
                    if strict:
                        prompt = f"{user_prompt}\n\n{strict_retry_prompt}"
                    raw = await self._chat(system_prompt, prompt, strict=strict)
                    result = parse(raw)
                    logger.info(
                        "Groq %s finished in %.2fs retry=%s model=%s",
                        operation,
                        time.perf_counter() - started,
                        retried,
                        self.model,
                    )
                    return result
                except ValueError as exc:
                    if attempt == 2:
                        raise GroqServiceError(502, error_message) from exc
                    logger.warning("AI response invalid on attempt %s: %s", attempt, exc)

            raise GroqServiceError(502, error_message)  # pragma: no cover
        except GroqServiceError as exc:
            logger.warning(
                "Groq %s failed in %.2fs retry=%s model=%s status=%s",
                operation,
                time.perf_counter() - started,
                retried,
                self.model,
                exc.status_code,
            )
            raise

    async def generate_content(
        self, document_type: DocumentType, field_values: dict[str, str]
    ) -> dict:
        """Generate and validate section content for a document type.

        Retries once with a stricter instruction if the first response is
        malformed or incomplete; raises GroqServiceError on double failure.
        """
        system_prompt = build_system_prompt(document_type)
        user_prompt = build_user_prompt(document_type, field_values)
        return await self._call_with_retry(
            system_prompt,
            user_prompt,
            build_strict_retry_prompt(document_type),
            lambda raw: self._parse_and_validate(raw, document_type),
            operation="generate_content",
            error_message=(
                "The AI model returned invalid or incomplete content after retrying"
            ),
        )

    async def propose_structure(self, title: str, description: str) -> list[dict]:
        """Propose a section structure for a freeform document description.

        Structure only — no content is generated. Retries once with a stricter
        instruction on a malformed response; raises GroqServiceError otherwise.
        """
        return await self._call_with_retry(
            build_structure_proposal_system_prompt(),
            build_structure_proposal_user_prompt(title, description),
            build_structure_proposal_strict_retry_prompt(),
            normalize_proposed_sections,
            operation="propose_structure",
            error_message=(
                "The AI model returned an invalid structure after retrying"
            ),
        )

    async def score_document(
        self,
        *,
        extracted_text: str,
        expected_sections: list[dict],
        document_label: str,
    ) -> dict:
        return await self._call_with_retry(
            build_scanner_system_prompt(),
            build_scanner_user_prompt(extracted_text, expected_sections, document_label),
            build_scanner_strict_retry_prompt(),
            normalize_scan_feedback,
            operation="score_document",
            error_message=(
                "The AI model returned invalid scan feedback after retrying"
            ),
        )

    async def regenerate_section(
        self,
        *,
        current_text: str,
        instruction: str,
        document_title: str,
        section_title: str,
        other_section_titles: list[str],
    ) -> str:
        """Rewrite a single section based on the user's instruction.

        Returns the rewritten text. Raises GroqServiceError on failure.
        """
        system_prompt = build_section_regenerate_system_prompt()
        user_prompt = build_section_regenerate_user_prompt(
            document_title=document_title,
            section_title=section_title,
            current_text=current_text,
            other_section_titles=other_section_titles,
            instruction=instruction,
        )
        strict_retry = (
            "Your previous response was not valid JSON or was missing the "
            '"text" key. Return ONLY valid JSON in exactly this shape:\n'
            '{"text": "the rewritten section text here"}\n'
            "Do not include any other text."
        )

        started = time.perf_counter()
        retried = False
        try:
            for attempt, strict in enumerate((False, True), start=1):
                retried = attempt > 1
                try:
                    prompt = user_prompt
                    if strict:
                        prompt = f"{user_prompt}\n\n{strict_retry}"
                    raw = await self._chat(system_prompt, prompt, strict=strict)
                    parsed = extract_json(raw)
                    text = parsed.get("text")
                    if not isinstance(text, str) or not text.strip():
                        raise ValueError("Response missing non-empty 'text' key")
                    logger.info(
                        "Groq regenerate_section finished in %.2fs retry=%s model=%s",
                        time.perf_counter() - started,
                        retried,
                        self.model,
                    )
                    return text.strip()
                except ValueError as exc:
                    if attempt == 2:
                        raise GroqServiceError(
                            502,
                            "The AI model returned invalid content after retrying",
                        ) from exc
                    logger.warning(
                        "Section regen invalid on attempt %s: %s", attempt, exc
                    )

            raise GroqServiceError(502, "The AI model returned invalid content after retrying")  # pragma: no cover
        except GroqServiceError as exc:
            logger.warning(
                "Groq regenerate_section failed in %.2fs retry=%s model=%s status=%s",
                time.perf_counter() - started,
                retried,
                self.model,
                exc.status_code,
            )
            raise


groq_service = GroqService()
