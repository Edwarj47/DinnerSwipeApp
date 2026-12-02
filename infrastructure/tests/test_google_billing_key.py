import importlib.util
import json
import os
import stat
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from google.oauth2.service_account import Credentials

SCRIPT = (
    Path(__file__).resolve().parents[1] / "scripts" / "rotate_google_billing_key.py"
)
SPEC = importlib.util.spec_from_file_location("billing_rotation", SCRIPT)
rotation = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(rotation)


class BillingKeyRotationTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="dinner-key-test-")
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.target = self.root / "installed.json"
        private = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        self.old = {
            "type": "service_account",
            "project_id": rotation.PROJECT,
            "client_email": rotation.EMAIL,
            "client_id": "123456789",
            "private_key_id": "a" * 40,
            "private_key": private.private_bytes(
                serialization.Encoding.PEM,
                serialization.PrivateFormat.PKCS8,
                serialization.NoEncryption(),
            ).decode(),
        }
        rotation.write_private(self.target, rotation.encoded(self.old), 0o400)
        self.before = self.target.read_bytes()
        self.directory = self.root / "rotation"
        self.state = rotation.prepare(self.directory, self.target)
        self.certificates = {"b" * 40: (self.directory / "public.pem").read_text()}

    def install(self, verify=lambda _: None, certificates=None):
        return rotation.install(
            self.directory,
            self.target,
            verify=verify,
            certificates=self.certificates if certificates is None else certificates,
        )

    def test_preparation_is_private_and_preserves_installed_key(self):
        self.assertEqual(self.target.read_bytes(), self.before)
        self.assertEqual(
            (self.directory / "previous-credential.json").read_bytes(), self.before
        )
        self.assertEqual(stat.S_IMODE(self.directory.stat().st_mode), 0o700)
        for file in self.directory.iterdir():
            self.assertEqual(stat.S_IMODE(file.stat().st_mode), 0o600)
        self.assertNotIn("PRIVATE KEY", json.dumps(self.state))
        self.assertNotEqual(
            (self.directory / "private.pem").read_text(), self.old["private_key"]
        )

    def test_preparation_cannot_overwrite_pending_material(self):
        pending = (self.directory / "private.pem").read_bytes()
        with self.assertRaises(FileExistsError):
            rotation.prepare(self.directory, self.target)
        self.assertEqual((self.directory / "private.pem").read_bytes(), pending)

    def test_public_block_has_no_secret_or_old_key_revocation(self):
        block = rotation.cloud_shell(self.directory)
        self.assertIn("keys upload /dev/stdin", block)
        self.assertIn("--project=" + rotation.PROJECT, block)
        self.assertIn("--iam-account=" + rotation.EMAIL, block)
        self.assertNotIn("PRIVATE KEY", block)
        self.assertNotIn("keys disable", block)
        self.assertNotIn("keys delete", block)
        self.assertNotIn("add-iam", block)
        self.assertEqual(
            subprocess.run(
                ["bash", "-n"], input=block, text=True, check=False
            ).returncode,
            0,
        )

    def test_unregistered_certificate_never_authenticates_or_overwrites(self):
        with self.assertRaises(ValueError):
            self.install(
                verify=lambda _: self.fail("Unexpected authentication"), certificates={}
            )
        self.assertEqual(self.target.read_bytes(), self.before)

    def test_authentication_failure_leaves_original_untouched(self):
        def fail(_):
            self.assertEqual(self.target.read_bytes(), self.before)
            raise RuntimeError("Authentication denied")

        with self.assertRaises(RuntimeError):
            self.install(verify=fail)
        self.assertEqual(self.target.read_bytes(), self.before)

    def test_success_authenticates_before_atomic_install(self):
        def verify(candidate):
            self.assertEqual(self.target.read_bytes(), self.before)
            self.assertEqual(candidate["token_uri"], rotation.TOKEN_URI)
            self.assertEqual(candidate["client_email"], rotation.EMAIL)
            self.assertEqual(
                Credentials.from_service_account_info(candidate).signer.key_id, "b" * 40
            )

        result = self.install(verify=verify)
        self.assertEqual(result["phase"], "installed")
        self.assertEqual(
            json.loads(self.target.read_bytes())["private_key_id"], "b" * 40
        )
        self.assertEqual(stat.S_IMODE(self.target.stat().st_mode), 0o400)
        self.assertEqual(
            (self.directory / "previous-credential.json").read_bytes(), self.before
        )
        self.assertNotIn("PRIVATE KEY", json.dumps(result))

    def test_installed_retry_reauthenticates_without_rewriting(self):
        self.install()
        original = self.target.stat().st_mtime_ns
        calls = []
        self.install(verify=lambda _: calls.append(True))
        self.assertEqual(calls, [True])
        self.assertEqual(self.target.stat().st_mtime_ns, original)

    def test_interrupted_receipt_update_recovers_after_reauthentication(self):
        self.install()
        (self.directory / "state.json").write_bytes(rotation.encoded(self.state))
        self.assertEqual(self.install()["phase"], "installed")

    def test_installed_drift_is_not_silently_overwritten(self):
        os.chmod(self.target, 0o600)
        self.target.write_bytes(
            rotation.encoded({**self.old, "client_id": "different"})
        )
        with self.assertRaises(ValueError):
            self.install()

    def test_changed_private_key_is_rejected_before_authentication(self):
        (self.directory / "private.pem").write_text(self.old["private_key"])
        with self.assertRaises(ValueError):
            self.install(verify=lambda _: self.fail("Unexpected authentication"))
        self.assertEqual(self.target.read_bytes(), self.before)

    def test_public_file_cannot_include_appended_private_material(self):
        with (self.directory / "public.pem").open("a") as stream:
            stream.write(self.old["private_key"])
        with self.assertRaises(ValueError):
            rotation.cloud_shell(self.directory)

    def test_nonprivate_or_symlink_files_are_rejected(self):
        os.chmod(self.target, 0o644)
        with self.assertRaises(ValueError):
            rotation.secret_bytes(self.target)
        link = self.root / "link"
        link.symlink_to(self.target)
        with self.assertRaises(ValueError):
            rotation.secret_bytes(link)

    def test_network_failure_never_changes_installed_credential(self):
        with (
            patch.object(rotation.requests, "get", side_effect=OSError("Offline")),
            self.assertRaises(OSError),
        ):
            rotation.install(self.directory, self.target)
        self.assertEqual(self.target.read_bytes(), self.before)


if __name__ == "__main__":
    unittest.main()
