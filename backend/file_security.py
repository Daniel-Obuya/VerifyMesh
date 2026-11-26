"""
VerifyMesh — Secure Certificate Document Validation & Storage Utilities
=======================================================================

Provides server-side magic-byte content validation, unpredictable storage key
generation, path-traversal prevention, and safe file persistence outside any
publicly served static directory.

Note on malware scanning:
External antivirus/ClamAV scanning infrastructure is not provisioned in this
environment. Instead, uploads are restricted to PDF/JPEG/PNG verified by binary
file signatures (magic bytes), bounded by configurable size limits, stored with
UUID keys outside static web roots, and served only through authenticated,
RBAC-authorized endpoints with `X-Content-Type-Options: nosniff`.
"""

import hashlib
import os
import re
import uuid
from pathlib import Path
from backend.config import Config

EXTENSION_TO_MIME = {
    "pdf": "application/pdf",
    "jpg": "image/jpeg",
    "jpeg": "image/jpeg",
    "png": "image/png",
}

MIME_TO_CANONICAL_EXT = {
    "application/pdf": "pdf",
    "image/jpeg": "jpg",
    "image/png": "png",
}


def detect_mime_from_magic_bytes(header_bytes: bytes) -> str | None:
    """Inspect leading file bytes to determine true PDF, JPEG, or PNG content."""
    if not header_bytes:
        return None
    if header_bytes.startswith(b"%PDF-"):
        return "application/pdf"
    if header_bytes.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if header_bytes.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    return None


def sanitize_display_filename(raw_filename: str | None) -> str:
    """Strip directory components and unsafe characters for display/Content-Disposition."""
    base = os.path.basename(str(raw_filename or "certificate"))
    cleaned = re.sub(r"[^A-Za-z0-9._ -]", "_", base).strip(" .")
    if not cleaned:
        cleaned = "certificate"
    return cleaned[:180]


def get_cert_upload_root() -> Path:
    """Return resolved non-public certificate storage root, creating it if needed."""
    root = Path(Config.CERT_UPLOAD_DIR).resolve()
    root.mkdir(parents=True, exist_ok=True)
    return root


def validate_and_save_certificate_file(file_storage) -> dict:
    """
    Validate an uploaded Werkzeug FileStorage object and persist it under a
    cryptographically random storage key.

    Returns dict with:
        original_name, storage_key, mime_type, size_bytes
    Raises ValueError on validation failure.
    """
    if file_storage is None or not getattr(file_storage, "filename", ""):
        raise ValueError("No certificate document file provided.")

    original_name = sanitize_display_filename(file_storage.filename)
    ext = original_name.rsplit(".", 1)[-1].lower() if "." in original_name else ""
    if ext not in EXTENSION_TO_MIME:
        raise ValueError("Unsupported file format. Only PDF, JPG/JPEG, and PNG files are allowed.")

    stream = file_storage.stream
    stream.seek(0)
    raw_bytes = stream.read(Config.CERT_MAX_FILE_SIZE_BYTES + 1)
    size_bytes = len(raw_bytes)

    if size_bytes == 0:
        raise ValueError("Uploaded certificate file is empty.")
    if size_bytes > Config.CERT_MAX_FILE_SIZE_BYTES:
        max_mb = Config.CERT_MAX_FILE_SIZE_BYTES / (1024 * 1024)
        raise ValueError(f"File exceeds the maximum allowed size of {max_mb:.1f} MB.")

    detected_mime = detect_mime_from_magic_bytes(raw_bytes[:16])
    if detected_mime not in Config.CERT_ALLOWED_MIME_TYPES:
        raise ValueError("File content does not match a valid PDF, JPEG, or PNG document.")

    expected_mime = EXTENSION_TO_MIME[ext]
    if detected_mime != expected_mime:
        raise ValueError(
            f"File extension '.{ext}' does not match the actual file content ({detected_mime})."
        )

    declared_mime = (getattr(file_storage, "mimetype", "") or "").lower().strip()
    if declared_mime and declared_mime not in ("application/octet-stream", "", detected_mime):
        # Allow image/jpg alias for image/jpeg
        if not (declared_mime == "image/jpg" and detected_mime == "image/jpeg"):
            raise ValueError(
                f"Declared MIME type '{declared_mime}' does not match actual content ({detected_mime})."
            )

    canonical_ext = MIME_TO_CANONICAL_EXT[detected_mime]
    storage_key = f"{uuid.uuid4().hex}.{canonical_ext}"
    root = get_cert_upload_root()
    target_path = (root / storage_key).resolve()
    if target_path.parent != root:
        raise ValueError("Invalid storage path.")

    with open(target_path, "wb") as f:
        f.write(raw_bytes)

    file_sha256 = hashlib.sha256(raw_bytes).hexdigest()

    return {
        "original_name": original_name,
        "storage_key": storage_key,
        "mime_type": detected_mime,
        "size_bytes": size_bytes,
        "sha256": file_sha256,
    }


def resolve_certificate_file_path(storage_key: str | None) -> Path | None:
    """Safely resolve a stored certificate key inside CERT_UPLOAD_DIR."""
    if not storage_key or not re.fullmatch(r"[a-f0-9]{32}\.(pdf|jpg|png)", str(storage_key)):
        return None
    root = get_cert_upload_root()
    candidate = (root / storage_key).resolve()
    if candidate.parent != root or not candidate.is_file():
        return None
    return candidate


def delete_certificate_file(storage_key: str | None) -> bool:
    """Delete a stored certificate file if it exists safely within CERT_UPLOAD_DIR."""
    path = resolve_certificate_file_path(storage_key)
    if path and path.exists():
        try:
            path.unlink()
            return True
        except OSError:
            return False
    return False
