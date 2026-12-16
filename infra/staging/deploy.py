#!/usr/bin/python3 -I
"""Admit and switch a staging candidate under the host deployment lock."""

import fcntl
import hashlib
import io
import json
import os
from pathlib import Path
import re
import select
import subprocess
import sys
import tempfile
import time

REPOSITORY = "ghcr.io/desoul2411/mega-tickets/auth-service"
SOURCE = "https://github.com/desoul2411/mega-tickets"
INSTALL_DIR = Path("/opt/mega-staging")
STATE_DIR = Path("/var/lib/mega-staging")
ENV_FILE = Path("/etc/mega-staging/staging.env")
DOCKER = "/usr/bin/docker"
MIGRATION_NAME = "mega-staging-migration"
MAX_REQUEST = 4096
DIGEST = re.compile(r"sha256:[0-9a-f]{64}\Z")
REVISION = re.compile(r"[0-9a-f]{40}\Z")


class DeployError(Exception):
    """A sanitized deployment failure."""


def unique_fields(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate field")
        result[key] = value
    return result


def parse_request(stream):
    raw = stream.readline(MAX_REQUEST + 1)
    if len(raw) > MAX_REQUEST or not raw.endswith(b"\n"):
        raise DeployError("invalid_request")
    try:
        data = json.loads(raw, object_pairs_hook=unique_fields)
    except (ValueError, UnicodeDecodeError):
        raise DeployError("invalid_request") from None
    fields = {"version", "run", "attempt", "revision", "digest", "config_hash"}
    if not isinstance(data, dict) or set(data) != fields:
        raise DeployError("invalid_request")
    if type(data["version"]) is not int or data["version"] != 1:
        raise DeployError("invalid_request")
    for field in ("run", "attempt"):
        if type(data[field]) is not int or data[field] < 1:
            raise DeployError("invalid_request")
    if not isinstance(data["revision"], str) or not REVISION.fullmatch(data["revision"]):
        raise DeployError("invalid_request")
    for field in ("digest", "config_hash"):
        if not isinstance(data[field], str) or not DIGEST.fullmatch(data[field]):
            raise DeployError("invalid_request")
    return data


def config_hash(install_dir):
    digest = hashlib.sha256()
    for name in ("deploy.py", "compose.yaml", "Caddyfile"):
        data = (install_dir / name).read_bytes()
        digest.update(name.encode("utf-8") + b"\0")
        digest.update(len(data).to_bytes(8, "big"))
        digest.update(data)
    return "sha256:" + digest.hexdigest()


def write_state(path, state):
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    descriptor, temp_path = tempfile.mkstemp(prefix=".state-", dir=path.parent)
    try:
        with os.fdopen(descriptor, "w", encoding="utf-8") as output:
            json.dump(state, output, separators=(",", ":"))
            output.write("\n")
            output.flush()
            os.fsync(output.fileno())
        os.replace(temp_path, path)
        directory = os.open(path.parent, os.O_RDONLY)
        try:
            os.fsync(directory)
        finally:
            os.close(directory)
    finally:
        if os.path.exists(temp_path):
            os.unlink(temp_path)


class Controller:
    def __init__(self, install_dir=INSTALL_DIR, state_dir=STATE_DIR,
                 env_file=ENV_FILE, docker=DOCKER, lock_timeout=300):
        self.install_dir = Path(install_dir)
        self.state_dir = Path(state_dir)
        self.env_file = Path(env_file)
        self.docker = str(docker)
        self.lock_timeout = lock_timeout
        self.database_timeout = 120
        self.database_poll_interval = 1
        self.state_path = self.state_dir / "state.json"

    def run(self, args, image, timeout=300):
        environment = {
            "PATH": "/usr/bin:/bin",
            "HOME": "/root",
            "DOCKER_CONFIG": "/root/.docker",
            "AUTH_IMAGE": image,
        }
        try:
            result = subprocess.run(
                [self.docker, *args], stdin=subprocess.DEVNULL,
                stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                env=environment, timeout=timeout, check=False,
                pass_fds=(self.lock_fd,) if hasattr(self, "lock_fd") else (),
            )
        except (OSError, subprocess.TimeoutExpired):
            raise DeployError("docker_unavailable") from None
        if result.returncode:
            raise DeployError("docker_failed")
        if len(result.stdout) > 1048576:
            raise DeployError("docker_output_invalid")
        return result.stdout.decode("utf-8", errors="strict").strip()

    def compose(self, image, *args, timeout=300):
        return self.run([
            "compose", "--project-name", "mega-staging",
            "--project-directory", str(self.install_dir),
            "--env-file", str(self.env_file),
            "-f", str(self.install_dir / "compose.yaml"), *args,
        ], image, timeout)

    def wait_for_database(self, image):
        deadline = time.monotonic() + self.database_timeout
        while True:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise DeployError("database_not_ready")
            try:
                self.compose(image, "exec", "-T", "postgres", "pg_isready", "-h", "127.0.0.1",
                             "-U", "postgres", "-d", "auth_db", timeout=min(5, remaining))
                return
            except DeployError:
                remaining = deadline - time.monotonic()
                if remaining > 0:
                    time.sleep(min(self.database_poll_interval, remaining))

    def read_state(self):
        if not self.state_path.exists():
            return {"highest": None, "phase": "initial", "verified": []}
        try:
            state = json.loads(self.state_path.read_text(encoding="utf-8"))
            if not isinstance(state, dict) or not isinstance(state["verified"], list):
                raise ValueError()
            return state
        except (OSError, ValueError, KeyError, TypeError):
            raise DeployError("invalid_state") from None

    def verify_image(self, image, request):
        self.run(["pull", "--platform", "linux/amd64", image], image)
        output = self.run(["image", "inspect", image], image, timeout=120)
        try:
            inspected = json.loads(output)
            record = inspected[0]
            labels = record["Config"]["Labels"]
            image_id = record["Id"]
            valid = (
                len(inspected) == 1
                and record["Os"] == "linux"
                and record["Architecture"] == "amd64"
                and labels["org.opencontainers.image.source"] == SOURCE
                and labels["org.opencontainers.image.revision"] == request["revision"]
                and image in record["RepoDigests"]
                and isinstance(image_id, str)
                and DIGEST.fullmatch(image_id)
            )
        except (IndexError, KeyError, TypeError, ValueError):
            valid = False
        if not valid:
            raise DeployError("invalid_image")
        return image_id

    def active_image(self, image):
        container = self.compose(image, "ps", "-q", "auth", timeout=120)
        if not container:
            return None
        if not re.fullmatch(r"[0-9a-f]{12,64}", container):
            raise DeployError("invalid_container")
        active = self.run(["inspect", "--format", "{{.Image}}", container], image, timeout=120)
        if not DIGEST.fullmatch(active):
            raise DeployError("invalid_container")
        return active

    def reconcile(self, state):
        if state["phase"] in ("initial", "failed", "verified"):
            return state
        image = REPOSITORY + "@" + state["highest"]["digest"]
        existing = self.run(["ps", "-aq", "--filter", f"name=^/{MIGRATION_NAME}$"], image, timeout=120)
        if existing:
            inspection = self.run(["inspect", "--format", "{{json .}}", MIGRATION_NAME], image, timeout=120)
            try:
                container = json.loads(inspection)
                status = container["State"]["Status"]
                labels = container["Config"]["Labels"]
                owned = (labels["com.docker.compose.project"] == "mega-staging"
                         and labels["com.docker.compose.service"] == "migrate")
                exit_code = container["State"]["ExitCode"]
            except (ValueError, KeyError, TypeError):
                raise DeployError("migration_unknown") from None
            if not owned:
                raise DeployError("migration_unknown")
            if status in ("created", "running", "restarting", "paused"):
                raise DeployError("migration_pending")
            if status not in ("exited", "dead"):
                raise DeployError("migration_unknown")
            if status != "exited" or exit_code != 0:
                raise DeployError("migration_requires_inspection")
            self.run(["rm", MIGRATION_NAME], image, timeout=120)
        state["active_image_id"] = self.active_image(image)
        state["phase"] = "failed"
        state["failure"] = "interrupted"
        state["last_failure"] = {"phase": "interrupted", "release": state["highest"]}
        write_state(self.state_path, state)
        return state

    def candidate(self, request):
        if config_hash(self.install_dir) != request["config_hash"]:
            raise DeployError("config_mismatch")
        state = self.read_state()
        highest = state["highest"]
        if highest is not None:
            if request["run"] < highest["run"]:
                raise DeployError("stale_release")
            if request["run"] == highest["run"]:
                if request["revision"] != highest["revision"] or request["attempt"] < highest["attempt"]:
                    raise DeployError("stale_release")
                if request["attempt"] == highest["attempt"] and request["digest"] != highest["digest"]:
                    raise DeployError("conflicting_release")
        state = self.reconcile(state)
        image = f"{REPOSITORY}@{request['digest']}"
        existing = self.run(["ps", "-aq", "--filter", f"name=^/{MIGRATION_NAME}$"], image, timeout=120)
        if existing:
            raise DeployError("migration_pending")
        current = {key: request[key] for key in ("run", "attempt", "revision", "digest")}
        if state["phase"] == "verified" and highest == current and state["verified"]:
            known = state["verified"][0]
            if known["digest"] == request["digest"] and self.active_image(image) == known["image_id"]:
                return state, known, "skipped"
            if known["digest"] != request["digest"]:
                raise DeployError("stale_release")
        state["highest"] = current
        state["phase"] = "admitted"
        write_state(self.state_path, state)
        try:
            image_id = self.verify_image(image, request)
            self.compose(image, "up", "-d", "postgres", "redis", "mailpit", "caddy")
            self.wait_for_database(image)
            state["phase"] = "migrating"
            write_state(self.state_path, state)
            try:
                self.compose(image, "--profile", "migration", "run", "--name",
                             MIGRATION_NAME, "--no-deps", "migrate")
            except DeployError:
                raise DeployError("migration_failed") from None
            self.run(["rm", MIGRATION_NAME], image, timeout=120)
            candidate = dict(current, image_id=image_id)
            state["candidate"] = candidate
            state["phase"] = "switching"
            write_state(self.state_path, state)
            self.compose(image, "up", "-d", "--no-deps", "auth", timeout=120)
            active = self.active_image(image)
            if active != image_id:
                raise DeployError("image_mismatch")
            state["phase"] = "awaiting_smoke"
            state["active_image_id"] = active
            write_state(self.state_path, state)
            return state, candidate, "applied"
        except DeployError as error:
            state["failure"] = str(error)
            state["last_failure"] = {"phase": str(error), "release": current}
            # A Docker operation may outlive its client.
            if state["phase"] not in ("migrating", "switching"):
                state["phase"] = "failed"
            write_state(self.state_path, state)
            raise

    def with_lock(self, action):
        self.state_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
        with (self.state_dir / "deploy.lock").open("a", encoding="utf-8") as lock:
            deadline = time.monotonic() + self.lock_timeout
            while True:
                try:
                    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                    break
                except BlockingIOError:
                    if time.monotonic() >= deadline:
                        raise DeployError("lock_timeout") from None
                    time.sleep(0.1)
            self.lock_fd = lock.fileno()
            try:
                return action()
            finally:
                del self.lock_fd

    def confirm(self, state, candidate, exchange, migration, recovery=False):
        state["candidate"] = candidate
        state["phase"] = "awaiting_smoke"
        write_state(self.state_path, state)
        try:
            exchange({"phase": "ready_for_smoke", "bootstrap": not state["verified"] and not recovery,
                      "migration": migration})
            image = REPOSITORY + "@" + candidate["digest"]
            if self.active_image(image) != candidate["image_id"]:
                raise DeployError("image_mismatch")
        except (DeployError, OSError, ValueError) as error:
            state["phase"] = "failed"
            state["failure"] = str(error) if isinstance(error, DeployError) else "smoke_failed"
            state["last_failure"] = {"phase": state["failure"], "release": candidate}
            write_state(self.state_path, state)
            raise
        state["verified"] = [candidate] + [
            release for release in state["verified"] if release["digest"] != candidate["digest"]
        ][:1]
        state["phase"] = "verified"
        state.pop("failure", None)
        write_state(self.state_path, state)

    def deploy(self, request, exchange):
        def transaction():
            state, candidate, migration = self.candidate(request)
            self.confirm(state, candidate, exchange, migration)
        return self.with_lock(transaction)

    def recover(self, digest, exchange):
        if not DIGEST.fullmatch(digest):
            raise DeployError("invalid_digest")
        def transaction():
            state = self.reconcile(self.read_state())
            candidate = next((entry for entry in state["verified"] if entry["digest"] == digest), None)
            if candidate is None:
                raise DeployError("unknown_recovery")
            image = REPOSITORY + "@" + digest
            image_id = self.verify_image(image, candidate)
            if image_id != candidate["image_id"]:
                raise DeployError("image_mismatch")
            state["candidate"] = candidate
            state["phase"] = "switching"
            write_state(self.state_path, state)
            self.compose(image, "up", "-d", "--no-deps", "auth", timeout=120)
            if self.active_image(image) != image_id:
                raise DeployError("image_mismatch")
            state["active_image_id"] = image_id
            self.confirm(state, candidate, exchange, "skipped", recovery=True)
        return self.with_lock(transaction)

    def status(self):
        def inspect():
            state = self.read_state()
            image = REPOSITORY + "@" + (state["highest"]["digest"] if state["highest"] else "sha256:" + "0" * 64)
            active = self.active_image(image)
            return {"phase": state["phase"], "failure": state.get("failure"),
                    "highest": state["highest"], "verified": state["verified"],
                    "active_image_id": active, "last_failure": state.get("last_failure")}
        return self.with_lock(inspect)


def read_line(fd, timeout=120):
    deadline = time.monotonic() + timeout
    data = bytearray()
    while len(data) <= MAX_REQUEST:
        remaining = deadline - time.monotonic()
        if remaining <= 0 or not select.select([fd], [], [], remaining)[0]:
            raise DeployError("input_timeout")
        chunk = os.read(fd, 1)
        if not chunk:
            raise DeployError("input_closed")
        data.extend(chunk)
        if chunk == b"\n":
            return bytes(data)
    raise DeployError("invalid_request")


def exchange(message):
    print(json.dumps(message), flush=True)
    try:
        data = json.loads(read_line(sys.stdin.fileno()), object_pairs_hook=unique_fields)
    except (ValueError, UnicodeDecodeError):
        raise DeployError("invalid_smoke_ack") from None
    if not isinstance(data, dict) or set(data) != {"result", "phase"}:
        raise DeployError("invalid_smoke_ack")
    if data == {"result": "pass", "phase": "complete"}:
        return
    if data["result"] == "fail" and data["phase"] in ("liveness", "readiness", "bootstrap", "login", "me", "logout"):
        raise DeployError("smoke_" + data["phase"])
    raise DeployError("invalid_smoke_ack")


def main():
    try:
        if sys.argv[1:] == ["--help"]:
            print("Usage: deploy.py [status | recover <sha256:digest>]")
            return 0
        if os.geteuid() != 0:
            raise DeployError("root_required")
        controller = Controller()
        if len(sys.argv) == 1:
            request = parse_request(io.BytesIO(read_line(sys.stdin.fileno(), 120)))
            controller.deploy(request, exchange)
        elif sys.argv[1:] == ["status"]:
            print(json.dumps(controller.status()), flush=True)
            return 0
        elif len(sys.argv) == 3 and sys.argv[1] == "recover":
            controller.recover(sys.argv[2], exchange)
        else:
            raise DeployError("invalid_command")
        print(json.dumps({"phase": "verified"}), flush=True)
    except (DeployError, OSError, UnicodeError, KeyError, TypeError, ValueError) as error:
        phase = str(error) if isinstance(error, DeployError) else "internal_error"
        print(json.dumps({"phase": phase}), flush=True)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
