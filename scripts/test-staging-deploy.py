"""Tests for staging candidate admission with a local Docker command double."""

import importlib.util
import io
import json
import multiprocessing
import os
from pathlib import Path
import stat
import sys
import tempfile
import time
import unittest

sys.dont_write_bytecode = True
DEPLOY_FILE = Path(__file__).resolve().parents[1] / "infra/staging/deploy.py"
spec = importlib.util.spec_from_file_location("staging_deploy", DEPLOY_FILE)
deploy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(deploy)

REVISION = "a" * 40
IMAGE_ID = "sha256:" + "b" * 64
DIGEST = "sha256:" + "c" * 64


def deploy_process(paths, request, queue):
    controller = deploy.Controller(*paths, lock_timeout=3)
    try:
        controller.deploy(request, lambda message: None)
        queue.put("ok")
    except deploy.DeployError as error:
        queue.put(str(error))


class DeploymentFixture(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        root = Path(self.temp.name)
        self.install = root / "install"
        self.install.mkdir()
        self.state = root / "state"
        self.env = root / "staging.env"
        self.env.write_text("PLACEHOLDER=synthetic\n")
        for name in ("deploy.py", "compose.yaml", "Caddyfile"):
            (self.install / name).write_text(name)
        self.log = root / "commands"
        self.migration = root / "migration"
        self.active = root / "active"
        self.active.write_text("old-image")
        self.fail = root / "fail-migration"
        self.pause = root / "pause-migration"
        self.database_wait = root / "database-wait"
        self.docker = root / "docker"
        self.docker.write_text(
            "#!" + sys.executable + "\n"
            + "import json, pathlib, sys, time\n"
            + "args = sys.argv[1:]\n"
            + "log = pathlib.Path(" + repr(str(self.log)) + ")\n"
            + "migration = pathlib.Path(" + repr(str(self.migration)) + ")\n"
            + "active = pathlib.Path(" + repr(str(self.active)) + ")\n"
            + "fail = pathlib.Path(" + repr(str(self.fail)) + ")\n"
            + "pause = pathlib.Path(" + repr(str(self.pause)) + ")\n"
            + "database_wait = pathlib.Path(" + repr(str(self.database_wait)) + ")\n"
            + "with log.open('a') as output: output.write(json.dumps(args) + '\\n')\n"
            + "if args[:2] == ['ps', '-aq']:\n"
            + "    print('existing' if migration.exists() else '')\n"
            + "elif args[:2] == ['image', 'inspect']:\n"
            + "    print(json.dumps([{'Id': " + repr(IMAGE_ID)
            + ", 'Os': 'linux', 'Architecture': 'amd64', 'RepoDigests': [args[2]], "
            + "'Config': {'Labels': {'org.opencontainers.image.source': " + repr(deploy.SOURCE)
            + ", 'org.opencontainers.image.revision': " + repr(REVISION) + "}}}]))\n"
            + "elif args[:1] == ['rm']:\n"
            + "    migration.unlink()\n"
            + "elif args[:2] == ['inspect', '--format'] and args[-1] == 'mega-staging-migration':\n"
            + "    print(json.dumps({'State': {'Status': 'running', 'ExitCode': 0}, 'Config': {'Labels': {'com.docker.compose.project': 'mega-staging', 'com.docker.compose.service': 'migrate'}}}))\n"
            + "elif args[:2] == ['inspect', '--format']:\n"
            + "    print(active.read_text())\n"
            + "elif 'pg_isready' in args and database_wait.exists():\n"
            + "    remaining = int(database_wait.read_text())\n"
            + "    if remaining != 0:\n"
            + "        if remaining > 0: database_wait.write_text(str(remaining - 1))\n"
            + "        sys.exit(1)\n"
            + "elif 'run' in args and 'migrate' in args:\n"
            + "    migration.write_text('running')\n"
            + "    if pause.exists(): time.sleep(0.7)\n"
            + "    if fail.exists(): sys.exit(1)\n"
            + "elif args[-4:] == ['up', '-d', '--no-deps', 'auth']:\n"
            + "    active.write_text(" + repr(IMAGE_ID) + ")\n"
            + "elif args[-3:] == ['ps', '-q', 'auth']:\n"
            + "    print('a' * 64)\n"
        )
        self.docker.chmod(self.docker.stat().st_mode | stat.S_IXUSR)
        self.paths = (self.install, self.state, self.env, self.docker)
        self.request = {
            "version": 1,
            "run": 11,
            "attempt": 1,
            "revision": REVISION,
            "digest": DIGEST,
            "config_hash": deploy.config_hash(self.install),
        }

    def controller(self):
        return deploy.Controller(*self.paths, lock_timeout=3)

    def commands(self):
        if not self.log.exists():
            return []
        return [json.loads(line) for line in self.log.read_text().splitlines()]


class AdmissionTests(DeploymentFixture):
    def test_database_readiness_precedes_migration_and_failure_preserves_auth(self):
        self.database_wait.write_text('2')
        controller = self.controller()
        controller.database_timeout = 2
        controller.database_poll_interval = 0.01
        controller.deploy(self.request, lambda message: None)
        commands = self.commands()
        checks = [index for index, args in enumerate(commands) if 'pg_isready' in args]
        migration = next(index for index, args in enumerate(commands) if 'run' in args and 'migrate' in args)
        self.assertEqual(len(checks), 3)
        self.assertLess(checks[-1], migration)

        self.database_wait.write_text('-1')
        controller.database_timeout = 0.1
        with self.assertRaisesRegex(deploy.DeployError, 'database_not_ready'):
            controller.deploy(dict(self.request, run=12), lambda message: None)
        self.assertEqual(self.active.read_text(), IMAGE_ID)
        self.assertEqual(sum('run' in args and 'migrate' in args for args in self.commands()), 1)
        state = json.loads((self.state / 'state.json').read_text())
        self.assertEqual(state['phase'], 'failed')
        self.assertEqual(state['failure'], 'database_not_ready')

    def test_successful_migration_precedes_switch(self):
        self.controller().deploy(self.request, lambda message: None)
        commands = self.commands()
        migration = next(index for index, args in enumerate(commands) if "run" in args and "migrate" in args)
        switch = next(index for index, args in enumerate(commands) if args[-4:] == ["up", "-d", "--no-deps", "auth"])
        self.assertLess(migration, switch)
        self.assertEqual(self.active.read_text(), IMAGE_ID)
        self.assertEqual(json.loads((self.state / "state.json").read_text())["phase"], "verified")

    def test_failed_migration_preserves_active_and_blocks_retry(self):
        self.fail.touch()
        with self.assertRaisesRegex(deploy.DeployError, "migration_failed"):
            self.controller().deploy(self.request, lambda message: None)
        self.assertEqual(self.active.read_text(), "old-image")
        self.assertTrue(self.migration.exists())
        with self.assertRaisesRegex(deploy.DeployError, "migration_pending"):
            self.controller().deploy(self.request, lambda message: None)
        self.assertEqual(sum("run" in args and "migrate" in args for args in self.commands()), 1)

    def test_stale_release_is_rejected(self):
        self.state.mkdir()
        deploy.write_state(self.state / "state.json", {
            "highest": dict(self.request, run=12),
            "phase": "verified",
            "verified": [],
        })
        with self.assertRaisesRegex(deploy.DeployError, "stale_release"):
            self.controller().deploy(self.request, lambda message: None)
        self.assertEqual(self.commands(), [])

    def test_competing_processes_serialize_migrations(self):
        self.pause.touch()
        context = multiprocessing.get_context("fork")
        queue = context.Queue()
        first = context.Process(target=deploy_process, args=(self.paths, self.request, queue))
        second = context.Process(target=deploy_process, args=(self.paths, self.request, queue))
        first.start()
        deadline = time.monotonic() + 3
        while not self.migration.exists() and time.monotonic() < deadline:
            time.sleep(0.01)
        self.assertTrue(self.migration.exists())
        second.start()
        first.join(5)
        second.join(5)
        self.assertEqual(first.exitcode, 0)
        self.assertEqual(second.exitcode, 0)
        self.assertCountEqual([queue.get(timeout=1), queue.get(timeout=1)], ["ok", "ok"])
        self.assertEqual(sum("run" in args and "migrate" in args for args in self.commands()), 1)

    def test_request_and_configuration_validation(self):
        raw = json.dumps(self.request).encode() + b"\n"
        self.assertEqual(deploy.parse_request(io.BytesIO(raw)), self.request)
        for bad in (b"{}", b"x" * 4097 + b"\n", b"{}\n", b'{"version":1,"version":1}\n'):
            with self.assertRaises(deploy.DeployError):
                deploy.parse_request(io.BytesIO(bad))
        (self.install / "Caddyfile").write_text("changed")
        with self.assertRaisesRegex(deploy.DeployError, "config_mismatch"):
            self.controller().deploy(self.request, lambda message: None)
        self.assertEqual(self.commands(), [])


class RecoveryTests(DeploymentFixture):
    def test_failed_smoke_retains_verified_and_recovery_keeps_high_water(self):
        controller = self.controller()
        messages = []
        controller.deploy(self.request, messages.append)
        self.assertEqual(messages, [{"phase": "ready_for_smoke", "bootstrap": True, "migration": "applied"}])
        first = json.loads((self.state / "state.json").read_text())["verified"]
        next_request = dict(self.request, run=12, digest="sha256:" + "d" * 64)
        def failed(message):
            raise deploy.DeployError("smoke_login")
        with self.assertRaisesRegex(deploy.DeployError, "smoke_login"):
            controller.deploy(next_request, failed)
        state = json.loads((self.state / "state.json").read_text())
        self.assertEqual(state["phase"], "failed")
        self.assertEqual(state["failure"], "smoke_login")
        self.assertEqual(state["verified"], first)
        before = len([args for args in self.commands() if "run" in args and "migrate" in args])
        messages.clear()
        controller.recover(DIGEST, messages.append)
        self.assertEqual(messages, [{"phase": "ready_for_smoke", "bootstrap": False, "migration": "skipped"}])
        state = json.loads((self.state / "state.json").read_text())
        self.assertEqual(state["highest"]["run"], 12)
        self.assertEqual(state["phase"], "verified")
        self.assertEqual(state["last_failure"]["phase"], "smoke_login")
        self.assertEqual(before, len([args for args in self.commands() if "run" in args and "migrate" in args]))
        with self.assertRaisesRegex(deploy.DeployError, "stale_release"):
            controller.deploy(next_request, lambda message: None)
        with self.assertRaisesRegex(deploy.DeployError, "unknown_recovery"):
            controller.recover("sha256:" + "e" * 64, lambda message: None)

    def test_interrupted_after_switch_reconciles_and_retries(self):
        context = multiprocessing.get_context("fork")
        ready = context.Event()
        def run():
            self.controller().deploy(self.request, lambda message: (ready.set(), time.sleep(30)))
        process = context.Process(target=run)
        process.start()
        self.assertTrue(ready.wait(10))
        process.terminate()
        process.join(5)
        self.assertNotEqual(process.exitcode, 0)
        state = json.loads((self.state / "state.json").read_text())
        self.assertEqual(state["phase"], "awaiting_smoke")
        self.assertEqual(state["verified"], [])
        self.controller().deploy(self.request, lambda message: None)
        self.assertEqual(json.loads((self.state / "state.json").read_text())["phase"], "verified")

    def test_smoke_timeout_and_changed_container_do_not_promote(self):
        def disconnected(message):
            raise deploy.DeployError("input_closed")
        with self.assertRaisesRegex(deploy.DeployError, "input_closed"):
            self.controller().deploy(self.request, disconnected)
        state = json.loads((self.state / "state.json").read_text())
        self.assertEqual(state["verified"], [])
        def changed(message):
            self.active.write_text("sha256:" + "e" * 64)
        with self.assertRaisesRegex(deploy.DeployError, "image_mismatch"):
            self.controller().deploy(self.request, changed)
        self.assertEqual(json.loads((self.state / "state.json").read_text())["verified"], [])

    def test_bounded_protocol_handles_eof_and_timeout(self):
        reader, writer = os.pipe()
        try:
            with self.assertRaisesRegex(deploy.DeployError, "input_timeout"):
                deploy.read_line(reader, timeout=0.01)
            os.close(writer)
            writer = None
            with self.assertRaisesRegex(deploy.DeployError, "input_closed"):
                deploy.read_line(reader, timeout=0.1)
        finally:
            os.close(reader)
            if writer is not None:
                os.close(writer)


if __name__ == "__main__":
    unittest.main()
