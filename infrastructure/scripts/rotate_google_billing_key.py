"""Two-phase Play verifier rotation; private material never leaves the VPS."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import stat
from datetime import UTC, datetime, timedelta
from pathlib import Path
from urllib.parse import quote

import requests
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID
from google.auth.transport.requests import Request
from google.oauth2.service_account import Credentials

PROJECT = "dinner-swipe-nutrition"
EMAIL = f"dinner-swipe-billing@{PROJECT}.iam.gserviceaccount.com"
TARGET = Path("/etc/dinner-swipe/native-billing/google-play-service-account.json")
BASE = Path("/var/lib/dinner-swipe/native-billing-setup")
TOKEN_URI = "https://oauth2.googleapis.com/token"
SCOPE = "https://www.googleapis.com/auth/androidpublisher"
KEY_ID = re.compile(r"[0-9a-f]{40}")


def secret_bytes(path: Path) -> bytes:
    info = path.lstat()
    if not stat.S_ISREG(info.st_mode) or stat.S_IMODE(info.st_mode) & 0o177:
        raise ValueError("Expected a private regular file")
    return path.read_bytes()


def write_private(path: Path, value: bytes, mode: int = 0o600) -> None:
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, mode)
    with os.fdopen(fd, "wb") as stream:
        stream.write(value)
        stream.flush()
        os.fsync(stream.fileno())


def encoded(value: dict) -> bytes:
    return (json.dumps(value, indent=2) + "\n").encode()


def fingerprint(pem: bytes) -> str:
    certificate = x509.load_pem_x509_certificate(pem)
    if pem.strip() + b"\n" != certificate.public_bytes(serialization.Encoding.PEM):
        raise ValueError("Expected only a canonical public certificate")
    return certificate.fingerprint(hashes.SHA256()).hex()


def prepare(directory: Path, target: Path = TARGET) -> dict:
    original = secret_bytes(target)
    current = json.loads(original)
    if (
        current.get("type"),
        current.get("project_id"),
        current.get("client_email"),
    ) != ("service_account", PROJECT, EMAIL) or not KEY_ID.fullmatch(
        current.get("private_key_id", "")
    ):
        raise ValueError("Unexpected installed service-account identity")
    directory.mkdir(mode=0o700)
    write_private(directory / "previous-credential.json", original)
    if secret_bytes(directory / "previous-credential.json") != original:
        raise ValueError("Backup differs")
    private = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    now = datetime.now(UTC)
    subject = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "unused")])
    certificate = (
        x509.CertificateBuilder()
        .subject_name(subject)
        .issuer_name(subject)
        .public_key(private.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - timedelta(minutes=5))
        .not_valid_after(now + timedelta(days=365))
        .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
        .sign(private, hashes.SHA256())
    )
    write_private(
        directory / "private.pem",
        private.private_bytes(
            serialization.Encoding.PEM,
            serialization.PrivateFormat.PKCS8,
            serialization.NoEncryption(),
        ),
    )
    public = certificate.public_bytes(serialization.Encoding.PEM)
    write_private(directory / "public.pem", public)
    state = {
        "phase": "prepared",
        "email": EMAIL,
        "project": PROJECT,
        "old_key_id": current["private_key_id"],
        "previous_sha256": hashlib.sha256(original).hexdigest(),
        "certificate_sha256": fingerprint(public),
        "created_at": now.isoformat(),
        "expires_at": certificate.not_valid_after_utc.isoformat(),
    }
    write_private(directory / "state.json", encoded(state))
    return state


def registered_key(directory: Path, certificates: dict | None = None) -> str | None:
    public = secret_bytes(directory / "public.pem")
    state = json.loads(secret_bytes(directory / "state.json"))
    expected = fingerprint(public)
    if expected != state["certificate_sha256"]:
        raise ValueError("Pending certificate changed")
    if certificates is None:
        response = requests.get(
            "https://www.googleapis.com/service_accounts/v1/metadata/x509/"
            + quote(EMAIL, safe=""),
            params={"rotation": expected},
            headers={"Cache-Control": "no-cache"},
            timeout=(5, 15),
        )
        response.raise_for_status()
        if len(response.content) > 131072:
            raise ValueError("Unexpected certificate response")
        certificates = response.json()
    if not isinstance(certificates, dict):
        raise TypeError("Unexpected certificate response")
    matches = [
        key
        for key, pem in certificates.items()
        if KEY_ID.fullmatch(key) and fingerprint(pem.encode()) == expected
    ]
    if len(matches) > 1:
        raise ValueError("Ambiguous registered certificate")
    return matches[0] if matches else None


def authenticate(candidate: dict) -> None:
    credentials = Credentials.from_service_account_info(candidate, scopes=[SCOPE])
    with requests.Session() as session:
        transport = Request(session=session)
        # Google Auth owns JWT signing and refresh; never print or persist its token.
        credentials.refresh(lambda **kwargs: transport(**{**kwargs, "timeout": 15}))
    if not credentials.valid or not credentials.token:
        raise ValueError("Replacement did not authenticate")


def install(
    directory: Path,
    target: Path = TARGET,
    *,
    certificates: dict | None = None,
    verify=authenticate,
) -> dict:
    state = json.loads(secret_bytes(directory / "state.json"))
    if state["phase"] not in {"prepared", "installed"}:
        raise ValueError("Unexpected rotation phase")
    key = registered_key(directory, certificates)
    if key is None:
        raise ValueError("Public certificate is not registered yet")
    original = secret_bytes(target)
    previous_bytes = secret_bytes(directory / "previous-credential.json")
    if (
        hashlib.sha256(previous_bytes).hexdigest() != state["previous_sha256"]
        or key == state["old_key_id"]
    ):
        raise ValueError("Previous credential changed during rotation")
    previous = json.loads(previous_bytes)
    private = secret_bytes(directory / "private.pem")
    public_key = serialization.load_pem_private_key(private, password=None).public_key()
    certificate_key = x509.load_pem_x509_certificate(
        secret_bytes(directory / "public.pem")
    ).public_key()
    public_format = (
        serialization.Encoding.DER,
        serialization.PublicFormat.SubjectPublicKeyInfo,
    )
    if public_key.public_bytes(*public_format) != certificate_key.public_bytes(
        *public_format
    ):
        raise ValueError("Private key does not match certificate")
    candidate = {
        "type": "service_account",
        "project_id": PROJECT,
        "private_key_id": key,
        "private_key": private.decode(),
        "client_email": EMAIL,
        "client_id": previous["client_id"],
        "auth_uri": "https://accounts.google.com/o/oauth2/auth",
        "token_uri": TOKEN_URI,
        "auth_provider_x509_cert_url": "https://www.googleapis.com/oauth2/v1/certs",
        "client_x509_cert_url": "https://www.googleapis.com/robot/v1/metadata/x509/"
        + quote(EMAIL, safe=""),
        "universe_domain": "googleapis.com",
    }
    already_installed = json.loads(original) == candidate
    if state["phase"] == "installed" and (
        not already_installed or key != state["new_key_id"]
    ):
        raise ValueError("Installed credential drifted")
    if (
        not already_installed
        and hashlib.sha256(original).hexdigest() != state["previous_sha256"]
    ):
        raise ValueError("Installed credential changed during rotation")
    verify(candidate)
    if state["phase"] == "installed":
        return state
    if secret_bytes(target) != original:
        raise ValueError("Installed credential changed concurrently")
    if not already_installed:
        owner = target.stat()
        pending = target.with_name(target.name + ".rotation-pending")
        write_private(pending, encoded(candidate), 0o400)
        os.chown(pending, owner.st_uid, owner.st_gid)
        os.replace(pending, target)
    state.update(
        phase="installed",
        new_key_id=key,
        authenticated=True,
        installed_at=datetime.now(UTC).isoformat(),
    )
    receipt = directory / "state.next.json"
    write_private(receipt, encoded(state))
    os.replace(receipt, directory / "state.json")
    return state


def cloud_shell(directory: Path) -> str:
    certificate = secret_bytes(directory / "public.pem").decode().strip()
    state = json.loads(secret_bytes(directory / "state.json"))
    if fingerprint(certificate.encode()) != state["certificate_sha256"]:
        raise ValueError("Pending certificate changed")
    return f"""bash <<'REGISTER'
set -Eeuo pipefail
A=$(gcloud auth list --filter=status:ACTIVE --format='value(account)')
[[ -n "$A" && "$A" != *gserviceaccount.com && "$A" != *$'\\n'* ]] || {{ echo 'Use your Google user login.' >&2; exit 1; }}
gcloud --quiet --project={PROJECT} iam service-accounts keys upload /dev/stdin --iam-account={EMAIL} --format='value(name)' <<'PUBLIC_CERTIFICATE'
{certificate}
PUBLIC_CERTIFICATE
echo 'Public certificate registered. Keep the old key active until VPS verification.'
REGISTER"""


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "command", choices=["prepare", "status", "cloud-shell", "install"]
    )
    parser.add_argument("directory", type=Path)
    args = parser.parse_args()
    try:
        if os.geteuid() != 0 or args.directory.parent.resolve() != BASE:
            raise ValueError(
                "Use a private rotation directory under the billing setup directory"
            )
        if args.directory.exists() and (
            args.directory.is_symlink() or args.directory.stat().st_mode & 0o077
        ):
            raise ValueError("Expected a private rotation directory")
        os.umask(0o077)
        if args.command == "cloud-shell":
            print(cloud_shell(args.directory))
        else:
            result = (
                prepare(args.directory)
                if args.command == "prepare"
                else (
                    install(args.directory)
                    if args.command == "install"
                    else {"registered_key_id": registered_key(args.directory)}
                )
            )
            print(json.dumps(result))
    except Exception as exc:  # noqa: BLE001 - CLI errors must never expose provider payloads.
        print(
            f"Rotation stopped ({type(exc).__name__}). No key values or tokens are logged."
        )
        raise SystemExit(1) from None
