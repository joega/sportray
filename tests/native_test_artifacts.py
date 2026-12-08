"""Durable evidence for isolated native test children, including interruption."""

import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
import threading
import time


class NativeArtifacts:
    def __init__(self, captures, *, subdirectory, log_name):
        captures = Path(captures)
        destination = os.environ.get("SPORTRAY_TEST_ARTIFACT_DIR")
        self.directory = Path(destination) / subdirectory if destination else captures
        self.directory.mkdir(parents=True, exist_ok=True)
        self.log_path = self.directory / log_name
        self.run_path = self.directory / "native-run.json"
        for source in captures.iterdir():
            if source.is_file():
                self.preserve_file(source)

    def preserve_file(self, source, name=None):
        source = Path(source)
        if source.is_file():
            target = self.directory / (name or source.name)
            if source.resolve() != target.resolve():
                shutil.copy2(source, target)

    def write_json(self, name, value):
        target = self.directory / name
        temporary = target.with_name(target.name + ".next")
        temporary.write_text(json.dumps(value, indent=2) + "\n")
        temporary.replace(target)

    @property
    def transcript(self):
        return self.log_path.read_text(errors="replace") if self.log_path.exists() else ""

    def run(self, command, *, env, timeout):
        """Return CompletedProcess; preserve and re-raise timeout/interruption.

        Logs and existing source manifests live at their final paths before
        launch. Captures are written there by the child as they become ready.
        SIGTERM exits with 143 after reaping the child. It cannot be swallowed
        by unittest.subTest, or erase evidence in a TemporaryDirectory.
        """
        environment = dict(env)
        environment["SPORTRAY_TEST_CAPTURE"] = str(self.directory.resolve())
        metadata = {"schemaVersion": 1, "command": [str(value) for value in command],
                    "timeoutSeconds": timeout, "status": "starting", "pid": None,
                    "startedAtUnixMs": int(time.time() * 1000)}
        self.write_json("native-run.json", metadata)
        child = None
        previous_handler = None
        install_handler = threading.current_thread() is threading.main_thread()

        def interrupted(signum, frame):
            metadata["interruptedSignal"] = signum
            raise SystemExit(128 + signum)

        try:
            if install_handler:
                previous_handler = signal.signal(signal.SIGTERM, interrupted)
            with self.log_path.open("wb") as log:
                child = subprocess.Popen(command, env=environment, stdout=log, stderr=subprocess.STDOUT)
                metadata.update(status="running", pid=child.pid)
                self.write_json("native-run.json", metadata)
                try:
                    returncode = child.wait(timeout=timeout)
                except subprocess.TimeoutExpired:
                    metadata["status"] = "timed-out"
                    child.kill()
                    child.wait()
                    raise
                metadata.update(status="finished", returncode=returncode)
                return subprocess.CompletedProcess(command, returncode)
        except BaseException:
            if metadata["status"] != "timed-out":
                metadata["status"] = "interrupted" if "interruptedSignal" in metadata else "failed"
            if child is not None and child.poll() is None:
                child.terminate()
                try:
                    child.wait(timeout=2)
                except subprocess.TimeoutExpired:
                    child.kill()
                    child.wait()
            raise
        finally:
            if install_handler and previous_handler is not None:
                signal.signal(signal.SIGTERM, previous_handler)
            if child is not None:
                metadata["returncode"] = child.poll()
            browser_log = environment.get("SPORTRAY_TEST_BROWSER_LOG")
            if browser_log:
                self.preserve_file(browser_log, "browser.log")
            metadata["finishedAtUnixMs"] = int(time.time() * 1000)
            self.write_json("native-run.json", metadata)
            if "interruptedSignal" in metadata:
                # unittest catches SystemExit inside a subTest and would start
                # the next layout. Cancellation must stop this wrapper after
                # its child and evidence have been finalized.
                os._exit(128 + metadata["interruptedSignal"])
