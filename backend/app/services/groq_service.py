"""Groq-backed AI content generation with strict JSON extraction and retry."""

import json
import logging

from groq import (
    APIConnectionError,
    APITimeoutError,
    AuthenticationError,
    BadRequestError,
    RateLimitError,
    AsyncGroq,
)

from app.core.config import settings
from app.models.document_type import DocumentType
from app.services.prompt_blueprints import (
    build_strict_retry_prompt,
    build_system_prompt,
    build_user_prompt,
)

logger = logging.getLogger(__name__)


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


class GroqService:
    def __init__(self) -> None:
        self.model = settings.GROQ_MODEL

    def _client(self) -> AsyncGroq:
        if not settings.GROQ_API_KEY:
            raise GroqServiceError(502, "GROQ_API_KEY is not configured")
        return AsyncGroq(api_key=settings.GROQ_API_KEY, timeout=60.0)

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
        client = self._client()
        try:
            try:
                response = await client.chat.completions.create(
                    model=self.model,
                    messages=messages,
                    temperature=0.2 if strict else 0.6,
                    max_tokens=4000,
                    response_format={"type": "json_object"},
                )
            except BadRequestError:
                logger.warning("Groq rejected response_format; retrying without it.")
                response = await client.chat.completions.create(
                    model=self.model,
                    messages=messages,
                    temperature=0.2 if strict else 0.6,
                    max_tokens=4000,
                )
            content = response.choices[0].message.content
            if not content:
                raise GroqServiceError(502, "Groq returned an empty response")
            return content
        except AuthenticationError as exc:
            raise GroqServiceError(502, "AI service authentication failed") from exc
        except RateLimitError as exc:
            raise GroqServiceError(429, "AI service rate limit exceeded") from exc
        except APITimeoutError as exc:
            raise GroqServiceError(504, "AI service timed out") from exc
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

    async def generate_content(
        self, document_type: DocumentType, field_values: dict[str, str]
    ) -> dict:
        """Generate and validate section content for a document type.

        Retries once with a stricter instruction if the first response is
        malformed or incomplete; raises GroqServiceError on double failure.
        """
        system_prompt = build_system_prompt(document_type)
        user_prompt = build_user_prompt(document_type, field_values)

        for attempt, strict in enumerate((False, True), start=1):
            try:
                prompt = user_prompt
                if strict:
                    prompt = f"{user_prompt}\n\n{build_strict_retry_prompt(document_type)}"
                raw = await self._chat(system_prompt, prompt, strict=strict)
                return self._parse_and_validate(raw, document_type)
            except ValueError as exc:
                if attempt == 2:
                    raise GroqServiceError(
                        502,
                        "The AI model returned invalid or incomplete content after retrying",
                    ) from exc
                logger.warning("Groq response invalid on attempt %s: %s", attempt, exc)

        raise GroqServiceError(502, "Failed to generate document content")  # pragma: no cover


groq_service = GroqService()
