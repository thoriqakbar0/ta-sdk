"""Prove that both import checks pass on this repo and fail on a forbidden import.
python3 test_checks.py   Each test runs the real commands on a scratch copy."""
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

TOOLS = Path(__file__).resolve().parent
REPO = TOOLS.parents[1]


def run(script, *args):
    command = [sys.executable, str(TOOLS / script), *map(str, args)]
    result = subprocess.run(command, capture_output=True, text=True)
    return result.returncode, result.stdout + result.stderr


class ImportChecks(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.repo = Path(scratch.name)
        shutil.copy(REPO / "layers.json", self.repo)
        skip = shutil.ignore_patterns("node_modules")
        shutil.copytree(REPO / "packages", self.repo / "packages", ignore=skip)

    def write(self, path, text):
        file = self.repo / path
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(text)

    def add_package(self, name):
        """Add a stub package in a new top layer, above the real ones."""
        source = f"packages/{name}/src"
        self.write(f"{source}/index.ts", "export {}\n")
        config = json.loads((self.repo / "layers.json").read_text())
        config["aliases"][f"@ta-sdk/{name}"] = source
        config["layers"].append({"name": f"Stub {name}", "packages": [source]})
        self.write("layers.json", json.dumps(config))

    def assert_layers(self, code, text=""):
        actual, output = run("scripts/layers.py", "check", "--repo", self.repo)
        self.assertEqual(actual, code, output)
        self.assertIn(text, output)

    def assert_allowed(self, code, text=""):
        actual, output = run("allowed.py", self.repo)
        self.assertEqual(actual, code, output)
        self.assertIn(text, output)

    def test_clean_repo(self):
        self.assert_layers(0)
        self.assert_allowed(0)

    def test_upward_import(self):
        self.add_package("backup")
        self.write("packages/core/src/extra.ts", "import '@ta-sdk/backup'\n")
        self.assert_layers(1, '"inversion"')
        self.assert_allowed(1, "forbidden: packages/core/src -> packages/backup/src")

    def test_unlisted_downward_import(self):
        self.add_package("cli")
        self.add_package("auth")
        self.write("packages/auth/src/extra.ts", "import '@ta-sdk/cli'\n")
        self.assert_layers(0)
        self.assert_allowed(1, "forbidden: packages/auth/src -> packages/cli/src")

    def test_unmapped_package(self):
        self.write("packages/stray/src/index.ts", "export {}\n")
        self.assert_layers(1, '"unassigned"')

    def test_unplanned_package(self):
        self.add_package("unplanned")
        self.assert_allowed(1, "not in the allowed list: packages/unplanned/src")

    def test_declared_dependencies(self):
        def declare(field, name):
            self.write("packages/db/package.json", json.dumps({field: {name: "workspace:*"}}))

        for field, name in [("dependencies", "@ta-sdk/core"), ("devDependencies", "@ta-sdk/testing")]:
            declare(field, name)
            self.assert_allowed(0)
        for field, name in [
            ("dependencies", "@ta-sdk/auth"),
            ("peerDependencies", "@ta-sdk/cli"),
            ("devDependencies", "@ta-sdk/auth"),
            ("dependencies", "@ta-sdk/testing"),
        ]:
            declare(field, name)
            self.assert_allowed(1, f"packages/db/package.json {field} -> {name}")


if __name__ == "__main__":
    unittest.main()
