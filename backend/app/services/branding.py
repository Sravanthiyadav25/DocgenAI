"""Branding storage helpers shared by DOCX, PDF and API routes."""

import re
import uuid
from pathlib import Path

from app.core.config import settings
from app.models.user import User

LOGO_MAX_BYTES = 2 * 1024 * 1024
_HEX_RE = re.compile(r"^#[0-9a-fA-F]{6}$")

_PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
_JPEG_SIGNATURE = b"\xff\xd8\xff"


def detect_image_extension(data: bytes) -> str | None:
    """Return 'png'/'jpg' based on magic bytes, or None for unsupported data."""
    if data.startswith(_PNG_SIGNATURE):
        return "png"
    if data.startswith(_JPEG_SIGNATURE):
        return "jpg"
    return None


def storage_root() -> Path:
    return Path(settings.STORAGE_PATH).resolve()


def branding_dir(user_id: uuid.UUID) -> Path:
    return storage_root() / str(user_id) / "branding"


def logo_filename(extension: str) -> str:
    return f"logo.{extension}"


def logo_relative_path(user_id: uuid.UUID, extension: str) -> str:
    """Storage-relative path persisted on the user record."""
    return f"{user_id}/branding/{logo_filename(extension)}"


def save_branding_logo(user_id: uuid.UUID, data: bytes, extension: str) -> Path:
    """Atomically write a logo, replacing any previous logo file."""
    target_dir = branding_dir(user_id)
    target_dir.mkdir(parents=True, exist_ok=True)

    target = target_dir / logo_filename(extension)
    temp = target.with_name(f"{target.name}.tmp")
    temp.write_bytes(data)
    temp.replace(target)

    for stale in target_dir.glob("logo.*"):
        if stale != target and stale.is_file():
            try:
                stale.unlink()
            except OSError:
                pass

    return target


def delete_branding_logo(user_id: uuid.UUID) -> None:
    """Remove all stored logos for a user, ignoring missing files."""
    for stale in branding_dir(user_id).glob("logo.*"):
        if stale.is_file():
            try:
                stale.unlink()
            except OSError:
                pass


def resolve_logo_path(user: User | None) -> Path | None:
    """Resolve a user's logo, refusing paths outside the storage root."""
    if user is None or not user.letterhead_logo_url:
        return None

    raw = str(user.letterhead_logo_url).strip()
    if not raw:
        return None

    root = storage_root()
    candidate = Path(raw)
    if not candidate.is_absolute():
        candidate = root / candidate

    try:
        resolved = candidate.resolve()
    except OSError:
        return None

    if not resolved.is_relative_to(root) or not resolved.is_file():
        return None
    return resolved


def parse_hex_color(value: str | None) -> tuple[int, int, int] | None:
    """Parse '#rrggbb' into an RGB tuple, or return None when unset/invalid."""
    if not value:
        return None
    cleaned = value.strip()
    if not _HEX_RE.match(cleaned):
        return None
    return (
        int(cleaned[1:3], 16),
        int(cleaned[3:5], 16),
        int(cleaned[5:7], 16),
    )


def logo_media_type(path: Path) -> str:
    if path.suffix.lower() in {".jpg", ".jpeg"}:
        return "image/jpeg"
    return "image/png"
