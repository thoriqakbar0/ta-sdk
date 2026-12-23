#!/usr/bin/env python3
"""Check that a repo's packages sit in ordered layers and no import points upward.

Commands:
  suggest  Print the current package graph, its cycles and a mechanical layering.
  check    Check the repo against layers.json. Optionally write the graph as HTML or a PNG.

Exit codes: 0 pass, 1 layering violations, 2 usage or config error.
With --baseline, 0 means no worse than the saved run and 1 means worse.
Standard library only. Reads JS/TS and Python imports; other languages via --edges
plus "extensions" in layers.json.
"""

from __future__ import annotations

import argparse
import ast
import fnmatch
import glob
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from collections import defaultdict, deque
from pathlib import Path

JS_EXT = (".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs")
PY_EXT = (".py",)
SKIP_DIRS = {
    ".git", "node_modules", "dist", "build", "out", "target", "coverage", "vendor",
    ".next", ".turbo", ".venv", "venv", "__pycache__", ".react-router", ".wrangler",
    ".cache", ".pytest_cache", ".mypy_cache", ".ruff_cache", "site-packages",
}
SAME_LAYER = ("allow", "acyclic", "forbid")  # loosest first
# Violation kind -> (field that names it, field that sizes it) in the ledger.
LEDGER_FIELDS = {
    "unassigned": ("path", "files"),
    "empty_package": ("package", None),
    "unnamed_layer": ("layer", None),
    "unmapped_import": ("path", "imports"),
    "unresolved_import": ("package", "imports"),
    "unparsed_file": ("file", None),
}
LIST_SETTINGS = ("exclude", "ignore_unresolved")
EXAMPLES_PER_EDGE = 3
TOP_N = 8
PNG_WIDTH = 1200
PNG_FALLBACK_HEIGHT = 1600
PNG_MAX_HEIGHT = 6000
PNG_TIMEOUT = 60
BROWSER_NAMES = (
    "chrome-headless-shell", "chromium", "chromium-browser", "google-chrome", "google-chrome-stable",
)
PLAYWRIGHT_SHELL = "chromium_headless_shell-*/chrome-headless-shell-*/chrome-headless-shell"
BROWSER_GLOBS = (
    f"~/.cache/ms-playwright/{PLAYWRIGHT_SHELL}",
    "~/.cache/ms-playwright/chromium-*/chrome-linux*/chrome",
    f"~/Library/Caches/ms-playwright/{PLAYWRIGHT_SHELL}",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
)

JS_IMPORT = re.compile(
    r"""\b(?:import|export)\b(?:\s+type\b)?\s*(?:[\w$*\s{},]+?\s*\bfrom\s*)?["']([^"'\n]+)["']"""
    r"""|\b(?:import|require)\s*\(\s*["']([^"'\n]+)["']\s*\)""",
)
# A string is matched first and kept, so "~/*" or "src/**/*.ts" never opens a comment.
JS_STRING_OR_COMMENT = re.compile(
    r"""("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)"""
    r"""|/\*.*?\*/|//[^\n]*""",
    re.S,
)


class ConfigError(Exception):
    pass


def warn(message: str) -> None:
    print(f"warning: {message}", file=sys.stderr)


def posix(path: str) -> str:
    return path.replace(os.sep, "/").strip("/") or "."


def read_text(path: Path) -> str:
    return path.read_text(encoding="utf-8", errors="replace")


def strip_comments(text: str) -> str:
    """Remove JS comments but keep strings and line numbers."""
    return JS_STRING_OR_COMMENT.sub(lambda m: m.group(1) or "\n" * m.group().count("\n"), text)


def load_jsonc(path: Path) -> dict:
    """Read JSON that may carry comments and trailing commas. Missing file: {}."""
    if not path.is_file():
        return {}
    text = strip_comments(read_text(path))
    text = re.sub(r",(\s*[}\]])", r"\1", text)
    try:
        value = json.loads(text)
    except json.JSONDecodeError as error:
        warn(f"could not parse {path}: {error}. Imports that rely on it may be missed.")
        return {}
    return value if isinstance(value, dict) else {}


def excluded(rel: str, patterns: list[str]) -> bool:
    name = rel.rsplit("/", 1)[-1]
    for pattern in patterns:
        if fnmatch.fnmatch(rel, pattern) or fnmatch.fnmatch(name, pattern):
            return True
        if rel == pattern or rel.startswith(pattern.rstrip("/") + "/"):
            return True
    return False


def walk(base: Path):
    """Yield (directory, file name) below base, skipping dependency and build folders."""
    for directory, dirs, files in os.walk(base):
        dirs[:] = sorted(d for d in dirs if d not in SKIP_DIRS)
        for name in files:
            yield directory, name


def source_files(repo: Path, roots: list[str], exclude: list[str], extra=()) -> list[str]:
    """Files that must belong to a package. `extra` adds extensions the scanner cannot read."""
    wanted = JS_EXT + PY_EXT + tuple(extra)
    found: set[str] = set()
    for root in roots:
        base = repo / root
        if base.is_file():
            found.add(posix(root))
            continue
        if not base.is_dir():
            raise ConfigError(f"root does not exist: {root}")
        for directory, name in walk(base):
            rel = posix(os.path.relpath(os.path.join(directory, name), repo))
            if name.endswith(wanted) and not excluded(rel, exclude):
                found.add(rel)
    return sorted(found)


# ---------------------------------------------------------------- JS / TS


def tsconfig_aliases(repo: Path) -> dict[str, str]:
    options = load_jsonc(repo / "tsconfig.json").get("compilerOptions", {})
    base = options.get("baseUrl", ".")
    pairs: dict[str, str] = {}
    for pattern, targets in options.get("paths", {}).items():
        if not targets or not pattern.endswith("*"):
            continue
        target = os.path.normpath(os.path.join(base, targets[0].rstrip("*")))
        pairs[pattern[:-1]] = "" if target == "." else posix(target) + "/"
    return pairs


def workspace_aliases(repo: Path) -> dict[str, str]:
    """Names of packages inside the repo, from their package.json files."""
    pairs: dict[str, str] = {}
    for directory, name in walk(repo):
        folder = posix(os.path.relpath(directory, repo))
        if name != "package.json" or folder == ".":
            continue
        package = load_jsonc(Path(directory) / name).get("name")
        if isinstance(package, str) and package:
            pairs[package + "/"] = folder + "/"
            pairs[package] = folder + "/"
    return pairs


def js_aliases(repo: Path, config: dict) -> list[tuple[str, str]]:
    """Import prefix -> repo path prefix, longest prefix first."""
    pairs = workspace_aliases(repo)
    if isinstance(config.get("aliases"), dict):
        for prefix, target in config["aliases"].items():
            pairs[prefix] = "" if target in ("", ".") else posix(target) + "/"
    else:
        pairs.update(tsconfig_aliases(repo))
    return sorted(pairs.items(), key=lambda item: -len(item[0]))


def js_resolve(repo: Path, candidate: str) -> str | None:
    """Return the repo-relative file an import path points at, if it exists."""
    candidate = os.path.normpath(candidate)
    if candidate.startswith(".."):
        return None
    tries = [candidate]
    stem, ext = os.path.splitext(candidate)
    if ext in (".js", ".jsx", ".mjs", ".cjs"):
        tries += [stem + swap for swap in (".ts", ".tsx", ".mts", ".cts")]
    tries += [candidate + extension for extension in JS_EXT]
    tries += [os.path.join(candidate, "index" + extension) for extension in JS_EXT]
    tries += [os.path.join(candidate, "src", "index" + extension) for extension in JS_EXT]
    for attempt in tries:
        if (repo / attempt).is_file():
            return posix(attempt)
    return None


def js_target(repo: Path, rel: str, spec: str, aliases: list[tuple[str, str]]):
    """Resolve one import. Returns (known, target): known is False for outside packages."""
    if spec.startswith("."):
        joined = os.path.join(os.path.dirname(rel), spec.split("?")[0])
        target = js_resolve(repo, joined)
        # A stylesheet, image or data file that exists is not a missing import.
        is_asset = target is None and (repo / joined).is_file()
        return not is_asset, target
    for prefix, folder in aliases:
        if spec == prefix or (prefix.endswith("/") and spec.startswith(prefix)):
            rest = spec[len(prefix):]
            target = js_resolve(repo, os.path.join(folder, rest) if rest else folder)
            # A workspace package may resolve through its own exports map.
            return True, target or posix(folder + rest)
    return False, None


def js_edges(repo: Path, rel: str, aliases: list[tuple[str, str]]):
    """Yield (target, line, spec). target is a repo path, or None if unresolved."""
    stripped = strip_comments(read_text(repo / rel))
    for match in JS_IMPORT.finditer(stripped):
        spec = match.group(1) or match.group(2)
        known, target = js_target(repo, rel, spec, aliases)
        if known:
            yield target, stripped.count("\n", 0, match.start()) + 1, spec


# ---------------------------------------------------------------- Python


def py_module_at(stem: Path) -> Path | None:
    for attempt in (stem.with_suffix(".py"), stem / "__init__.py"):
        if attempt.is_file():
            return attempt
    return None


def py_resolve(bases: list[Path], repo: Path, parts: list[str]) -> str | None:
    """Longest prefix of a dotted name that is a module or package under a base."""
    for base in bases:
        for end in range(len(parts), 0, -1):
            stem = base.joinpath(*parts[:end])
            found = py_module_at(stem)
            if found is None and end == len(parts) and stem.is_dir():
                found = stem  # namespace package
            if found:
                return posix(os.path.relpath(found, repo))
    return None


def py_from_import(node: ast.ImportFrom, here: Path, bases: list[Path], repo: Path):
    """Yield (target, line, spec) for one `from x import a, b` statement."""
    module = node.module.split(".") if node.module else []
    search, spec = bases, node.module or ""
    if node.level:
        start = here
        for _ in range(node.level - 1):
            start = start.parent
        search, spec = [start], "." * node.level + spec
    for alias in node.names:
        target = py_resolve(search, repo, module + [alias.name])
        if target is None and module:
            target = py_resolve(search, repo, module)
        own_init = search[0] / "__init__.py"
        if target is None and node.level and not module and own_init.is_file():
            # `from . import name` where name is defined in the package itself.
            target = posix(os.path.relpath(own_init, repo))
        if target or node.level:
            yield target, node.lineno, spec


def py_edges(repo: Path, rel: str, tree: ast.AST, bases: list[Path]):
    """Yield (target, line, spec) for a parsed file."""
    here = (repo / rel).parent
    for node in ast.walk(tree):
        if isinstance(node, ast.ImportFrom):
            yield from py_from_import(node, here, bases, repo)
        if not isinstance(node, ast.Import):
            continue
        for alias in node.names:
            target = py_resolve(bases, repo, alias.name.split("."))
            if target:
                yield target, node.lineno, alias.name


# ---------------------------------------------------------------- graph


def file_edges(repo: Path, files: list[str], config: dict):
    """Return (edges, unresolved, unparsed). An edge is (from_file, to_path, line, spec)."""
    aliases = js_aliases(repo, config)
    python_paths = config.get("python_paths", ["."] + config.get("roots", []))
    bases = [repo / path for path in dict.fromkeys(python_paths)]
    edges, unresolved, unparsed = [], [], []
    for rel in files:
        if rel.endswith(JS_EXT):
            found = js_edges(repo, rel, aliases)
        elif rel.endswith(PY_EXT):
            try:
                tree = ast.parse(read_text(repo / rel))
            except (SyntaxError, ValueError) as error:
                line = getattr(error, "lineno", 0) or 0
                unparsed.append({"file": rel, "line": line, "error": str(error)})
                continue
            found = py_edges(repo, rel, tree, bases)
        else:
            continue
        for target, line, spec in found:
            if target is None:
                unresolved.append({"file": rel, "line": line, "import": spec})
            elif target != rel:
                edges.append((rel, target, line, spec))
    return edges, unresolved, unparsed


def edges_from_file(path: Path):
    try:
        rows = json.loads(read_text(path))
    except json.JSONDecodeError as error:
        raise ConfigError(f"{path}: {error}") from error
    if not isinstance(rows, list):
        raise ConfigError(f"{path}: expected a JSON list of {{from, to}} objects")
    edges = []
    for row in rows:
        if not isinstance(row, dict) or "from" not in row or "to" not in row:
            raise ConfigError(f"{path}: each entry needs 'from' and 'to'")
        line, spec = int(row.get("line") or 0), row.get("import") or ""
        edges.append((posix(row["from"]), posix(row["to"]), line, spec))
    return edges


def owner(path: str, packages: list[str]) -> str | None:
    """Longest package path that contains the given path."""
    best = None
    for package in packages:
        inside = package == "." or path == package or path.startswith(package + "/")
        if inside and (best is None or len(package) > len(best)):
            best = package
    return best


def package_graph(edges, packages: list[str]):
    """Aggregate file edges to package edges, keeping a few examples per edge."""
    graph: dict[tuple[str, str], dict] = {}
    for source, target, line, spec in edges:
        a, b = owner(source, packages), owner(target, packages)
        if a is None or b is None or a == b:
            continue
        entry = graph.setdefault((a, b), {"count": 0, "examples": []})
        entry["count"] += 1
        if len(entry["examples"]) < EXAMPLES_PER_EDGE:
            entry["examples"].append({"file": source, "line": line, "import": spec})
    return graph


def components(nodes: list[str], adjacency: dict[str, set[str]]) -> list[list[str]]:
    """Strongly connected components (Tarjan, with an explicit stack)."""
    index: dict[str, int] = {}
    low: dict[str, int] = {}
    stack: list[str] = []
    on_stack: set[str] = set()
    result: list[list[str]] = []
    work: list[tuple[str, object]] = []

    def enter(node: str) -> None:
        index[node] = low[node] = len(index)
        stack.append(node)
        on_stack.add(node)
        work.append((node, iter(sorted(adjacency.get(node, ())))))

    def leave(node: str) -> None:
        work.pop()
        if work:
            parent = work[-1][0]
            low[parent] = min(low[parent], low[node])
        if low[node] != index[node]:
            return
        group = []
        while not group or group[-1] != node:
            group.append(stack.pop())
            on_stack.discard(group[-1])
        result.append(sorted(group))

    def step() -> None:
        node, neighbours = work[-1]
        for nxt in neighbours:
            if nxt not in index:
                enter(nxt)
                return
            if nxt in on_stack:
                low[node] = min(low[node], index[nxt])
        leave(node)

    for root in nodes:
        if root not in index:
            enter(root)
        while work:
            step()
    return result


def reach(start: str, adjacency: dict[str, set[str]]) -> set[str]:
    seen: set[str] = set()
    todo = [start]
    while todo:
        fresh = set(adjacency.get(todo.pop(), ())) - seen - {start}
        seen |= fresh
        todo += fresh
    return seen


def adjacency_of(graph) -> tuple[dict[str, set[str]], dict[str, set[str]]]:
    forward: dict[str, set[str]] = defaultdict(set)
    backward: dict[str, set[str]] = defaultdict(set)
    for a, b in graph:
        forward[a].add(b)
        backward[b].add(a)
    return forward, backward


def knot_edges(group: list[str], graph) -> list[tuple[str, str]]:
    """Cheapest edges to cut so a cycle group becomes acyclic.

    Cuts the lightest edge that still sits on a cycle until none is left, then puts
    back any cut that turned out not to be needed, heaviest first.
    """
    members = set(group)
    weight = {
        (a, b): entry["count"]
        for (a, b), entry in graph.items()
        if a in members and b in members
    }
    live: dict[str, set[str]] = defaultdict(set)
    for a, b in weight:
        live[a].add(b)
    cut: list[tuple[str, str]] = []
    while True:
        knotted = {m: i for i, g in enumerate(components(group, live)) if len(g) > 1 for m in g}
        on_cycle = [
            (weight[(a, b)], a, b)
            for a in knotted for b in live[a]
            if knotted.get(b) == knotted[a]
        ]
        if not on_cycle:
            break
        _, a, b = min(on_cycle)
        live[a].discard(b)
        cut.append((a, b))
    for a, b in sorted(cut, key=lambda edge: (-weight[edge], edge)):
        if a not in reach(b, live):
            live[a].add(b)
            cut.remove((a, b))
    return sorted(cut)


# ---------------------------------------------------------------- suggest


def package_at_depth(rel: str, roots: list[str], depth: int) -> str:
    root = max((r for r in roots if r == "." or rel == r or rel.startswith(r + "/")), key=len)
    if rel == root:
        return root
    inside = rel if root == "." else rel[len(root) + 1:]
    parts = ([] if root == "." else [root]) + inside.split("/")[:-1][:depth]
    return "/".join(parts) or "."


def mechanical_layers(packages: list[str], graph, knots: set) -> list[list[str]]:
    """Longest path to a sink once the knot edges are set aside; sinks are layer 0."""
    below: dict[str, set[str]] = defaultdict(set)
    for edge in graph:
        if edge not in knots:
            below[edge[0]].add(edge[1])
    level: dict[str, int] = {}

    def depth_of(package: str) -> int:
        if package not in level:
            level[package] = 1 + max((depth_of(b) for b in below[package]), default=-1)
        return level[package]

    sys.setrecursionlimit(max(1000, len(packages) * 4))
    layers: dict[int, list[str]] = defaultdict(list)
    for package in packages:
        layers[depth_of(package)].append(package)
    return [layers[n] for n in sorted(layers)]


def suggest(args) -> int:
    repo = Path(args.repo).resolve()
    roots = [posix(root) for root in args.roots]
    files = source_files(repo, roots, args.exclude, args.ext)
    if not files:
        raise ConfigError("no source files under the given roots; pass --ext for other languages")
    packages = sorted({package_at_depth(rel, roots, args.depth) for rel in files})
    edges, unresolved, unparsed = file_edges(repo, files, {"roots": roots})
    if args.edges:
        edges += edges_from_file(Path(args.edges))
    graph = package_graph(edges, packages)
    forward, _ = adjacency_of(graph)
    cycles = [group for group in components(packages, forward) if len(group) > 1]
    knots = [edge for group in cycles for edge in knot_edges(group, graph)]
    layers = mechanical_layers(packages, graph, set(knots))

    draft = {"roots": roots, "exclude": args.exclude}
    if args.ext:
        draft["extensions"] = args.ext
    draft["same_layer"] = "acyclic"
    draft["layers"] = [
        {"name": f"TODO name layer {n} by responsibility", "packages": members}
        for n, members in enumerate(layers)
    ]
    report = {
        "packages": len(packages),
        "files": len(files),
        "edges": [
            {"from": a, "to": b, "imports": entry["count"], "example": entry["examples"][0]}
            for (a, b), entry in sorted(graph.items())
        ],
        "cycles": cycles,
        "knots": sorted(
            ({"from": a, "to": b, "imports": graph[(a, b)]["count"],
              "examples": graph[(a, b)]["examples"]} for a, b in knots),
            key=lambda knot: knot["imports"],
        ),
        "unresolved_relative_imports": len(unresolved),
        "unparsed_files": [entry["file"] for entry in unparsed],
        "draft": draft,
    }
    if args.write:
        target = Path(args.write)
        if target.exists():
            raise ConfigError(f"{target} already exists; edit it instead of overwriting")
        target.write_text(json.dumps(draft, indent=2) + "\n", encoding="utf-8")
        print(f"wrote {target}", file=sys.stderr)
    print(json.dumps(report, indent=2))
    print(
        f"{len(packages)} packages, {len(graph)} package edges, {len(cycles)} cycle group(s) "
        f"held by {len(knots)} knot edge(s), {len(layers)} mechanical layers",
        file=sys.stderr,
    )
    return 0


# ---------------------------------------------------------------- check


def expand_packages(entries: list[str], repo: Path, missing: list[str]) -> list[str]:
    """Turn a layer's package entries into paths, expanding globs."""
    expanded: list[str] = []
    for entry in entries:
        if not any(char in entry for char in "*?["):
            expanded.append(posix(entry))
            continue
        matches = sorted(
            posix(os.path.relpath(match, repo))
            for match in glob.glob(str(repo / entry))
            if os.path.basename(match) not in SKIP_DIRS
        )
        if not matches:
            missing.append(entry)
        expanded += matches
    return sorted(dict.fromkeys(expanded))


def load_config(path: Path, repo: Path) -> dict:
    if not path.is_file():
        raise ConfigError(f"{path} not found; run `suggest` first or pass --config")
    try:
        config = json.loads(read_text(path))
    except json.JSONDecodeError as error:
        raise ConfigError(f"{path}: {error}") from error
    if not isinstance(config, dict):
        raise ConfigError(f"{path}: expected a JSON object with 'roots' and 'layers'")
    layers = config.get("layers")
    if not isinstance(layers, list) or not layers:
        raise ConfigError("layers.json needs a non-empty 'layers' list, lowest layer first")
    if config.setdefault("same_layer", "acyclic") not in SAME_LAYER:
        raise ConfigError(f"same_layer must be one of {', '.join(SAME_LAYER)}")
    config["roots"] = [posix(root) for root in config.get("roots", [])]
    if not config["roots"]:
        raise ConfigError("layers.json needs 'roots': the directories whose files must all be layered")
    for key in (*LIST_SETTINGS, "extensions"):
        if not isinstance(config.setdefault(key, []), list):
            raise ConfigError(f"'{key}' must be a list")
    layer_of: dict[str, int] = {}
    config["_missing"] = []
    for number, layer in enumerate(layers):
        valid = isinstance(layer, dict) and layer.get("name") and isinstance(layer.get("packages"), list)
        if not valid:
            raise ConfigError(f"layer {number} needs a 'name' and a 'packages' list")
        layer["packages"] = expand_packages(layer["packages"], repo, config["_missing"])
        for package in layer["packages"]:
            if layer_of.setdefault(package, number) != number:
                raise ConfigError(f"package {package} is in two layers")
    config["_layer_of"] = layer_of
    return config


def assignment_violations(files, edges, config, names) -> list[dict]:
    """Files outside every package, and packages with nothing in them."""
    layer_of = config["_layer_of"]
    packages = sorted(layer_of)
    unassigned: dict[str, int] = defaultdict(int)
    populated: set[str | None] = set()
    for rel in files:
        package = owner(rel, packages)
        populated.add(package)
        if package is None:
            unassigned[posix(os.path.dirname(rel))] += 1
    # Packages in a language the scanner cannot read are known only from --edges.
    for source, target, _line, _spec in edges:
        populated.update((owner(source, packages), owner(target, packages)))
    found = [
        {"kind": "unassigned", "path": folder, "files": count}
        for folder, count in sorted(unassigned.items())
    ]
    found += [
        {"kind": "empty_package", "package": package, "layer": names[layer_of[package]]}
        for package in packages if package not in populated
    ]
    found += [
        {"kind": "empty_package", "package": entry, "layer": None}
        for entry in config["_missing"]
    ]
    return found


def edge_violations(graph, config, names) -> list[dict]:
    layer_of = config["_layer_of"]
    found = []
    for (a, b), entry in sorted(graph.items()):
        if layer_of[a] < layer_of[b]:
            kind = "inversion"
        elif layer_of[a] == layer_of[b] and config["same_layer"] == "forbid":
            kind = "same_layer"
        else:
            continue
        found.append({
            "kind": kind,
            "from": a, "from_layer": names[layer_of[a]],
            "to": b, "to_layer": names[layer_of[b]],
            "imports": entry["count"], "examples": entry["examples"],
        })
    return found


def cycle_violations(graph, config, names) -> list[dict]:
    """Loops among packages of one layer.

    A cycle that crosses layers always contains an inversion, which is reported on its own.
    """
    if config["same_layer"] != "acyclic":
        return []
    layer_of = config["_layer_of"]
    level: dict[str, set[str]] = defaultdict(set)
    for a, b in graph:
        if layer_of[a] == layer_of[b]:
            level[a].add(b)
    found = []
    for group in components(sorted(layer_of), level):
        if len(group) < 2:
            continue
        links = [
            {"from": a, "to": b, "example": graph[(a, b)]["examples"][0]}
            for a in group for b in sorted(level[a]) if b in group
        ]
        found.append({
            "kind": "cycle", "layer": names[layer_of[group[0]]], "packages": group, "links": links,
        })
    return found


def name_violations(names: list[str]) -> list[dict]:
    return [
        {"kind": "unnamed_layer", "layer": name, "position": number}
        for number, name in enumerate(names)
        if name.strip().upper().startswith("TODO")
    ]


def tally(groups: dict[str, dict], key: str, start: dict, example: dict) -> None:
    entry = groups.setdefault(key, {**start, "imports": 0, "examples": []})
    entry["imports"] += 1
    if len(entry["examples"]) < EXAMPLES_PER_EDGE:
        entry["examples"].append(example)


def unmapped_violations(repo: Path, scanned, extra, files, config) -> list[dict]:
    """Imports with one end in no package. The graph cannot place them, so they may not pass unseen."""
    packages = sorted(config["_layer_of"])
    source_code = JS_EXT + PY_EXT + tuple(config["extensions"])
    known = set(files)
    lost: dict[str, dict] = {}

    def note(path: str, source: str, line: int, spec: str) -> None:
        start = {"kind": "unmapped_import", "path": path}
        tally(lost, path, start, {"file": source, "line": line, "import": spec})

    for source, target, line, spec in scanned:
        # A stylesheet, image or data file is not code. An unassigned source is reported on its own.
        is_asset = (repo / target).is_file() and not target.endswith(source_code)
        if owner(source, packages) and not owner(target, packages) and not is_asset:
            note(target, source, line, spec)
    for source, target, line, spec in extra:
        for path in (source, target):
            # Another tool's edges may name things outside the repo. Only real paths count.
            if not owner(path, packages) and path not in known and (repo / path).exists():
                note(path, source, line, spec)
    return [lost[path] for path in sorted(lost)]


def unresolved_violations(unresolved: list[dict], config: dict) -> tuple[list[dict], int]:
    """Relative imports with no file behind them, by package. Returns (violations, ignored)."""
    packages = sorted(config["_layer_of"])
    groups: dict[str, dict] = {}
    ignored = 0
    for item in unresolved:
        if any(fnmatch.fnmatchcase(item["import"], p) for p in config["ignore_unresolved"]):
            ignored += 1
            continue
        package = owner(item["file"], packages) or posix(os.path.dirname(item["file"]))
        tally(groups, package, {"kind": "unresolved_import", "package": package}, item)
    return [groups[package] for package in sorted(groups)], ignored


def top(scores: dict[str, int]) -> list[dict]:
    ranked = sorted(scores.items(), key=lambda item: (-item[1], item[0]))[:TOP_N]
    return [{"package": package, "count": count} for package, count in ranked if count]


def graph_stats(graph, layer_of: dict[str, int], names: list[str]) -> dict:
    packages = sorted(layer_of)
    forward, backward = adjacency_of(graph)
    matrix = [[0] * len(names) for _ in names]
    for a, b in graph:
        matrix[layer_of[a]][layer_of[b]] += 1
    return {
        "layer_matrix": {"layers": names, "from_row_to_column": matrix},
        "most_depended_upon": top({p: len(backward.get(p, ())) for p in packages}),
        "widest_blast_radius": top({p: len(reach(p, backward)) for p in packages}),
        "largest_dependency_cone": top({p: len(reach(p, forward)) for p in packages}),
    }


def violating_edges(violations: list[dict]) -> set[tuple[str, str]]:
    """Package edges that break the map: upward, forbidden in their layer, or part of a loop."""
    bad: set[tuple[str, str]] = set()
    for violation in violations:
        if violation["kind"] in ("inversion", "same_layer"):
            bad.add((violation["from"], violation["to"]))
        for link in violation.get("links", ()):
            bad.add((link["from"], link["to"]))
    return bad


def ledger_of(violations: list[dict], graph) -> dict[str, int]:
    """Every problem under a stable name with its size, so two runs can be compared."""
    sizes = {f"edge: {a} -> {b}": graph[(a, b)]["count"] for a, b in violating_edges(violations)}
    for violation in violations:
        name, size = LEDGER_FIELDS.get(violation["kind"], (None, None))
        if name:
            sizes[f"{violation['kind']}: {violation[name]}"] = violation[size] if size else 1
    return sizes


def map_of(config: dict) -> dict:
    """The parts of layers.json a later run is compared against."""
    layers = [{"name": layer["name"], "packages": layer["packages"]} for layer in config["layers"]]
    return {"roots": config["roots"], "same_layer": config["same_layer"], "layers": layers,
            **{key: config[key] for key in LIST_SETTINGS}}


def load_baseline(path: Path) -> dict:
    try:
        saved = json.loads(read_text(path))
    except json.JSONDecodeError as error:
        raise ConfigError(f"{path}: {error}") from error
    shape = saved.get("map") if isinstance(saved, dict) else None
    complete = isinstance(shape, dict) and {"roots", "same_layer", "layers", *LIST_SETTINGS} <= set(shape)
    if not complete or not isinstance(saved.get("ledger"), list):
        raise ConfigError(f"{path} is not a report from this version of `check`; save a new one")
    return saved


def loosened_rules(old: dict, now: dict) -> list[str]:
    """Changes to layers.json that can turn a fail into a pass without touching the code."""
    found = []
    if len(now["layers"]) < len(old["layers"]):
        found.append(f"layers went from {len(old['layers'])} to {len(now['layers'])}")
    if SAME_LAYER.index(now["same_layer"]) < SAME_LAYER.index(old["same_layer"]):
        found.append(f"same_layer went from {old['same_layer']} to {now['same_layer']}")
    for key in LIST_SETTINGS:
        added = sorted(set(now[key]) - set(old[key]))
        if added:
            found.append(f"{key} gained {', '.join(added)}")
    dropped = sorted(set(old["roots"]) - set(now["roots"]))
    if dropped:
        found.append(f"roots lost {', '.join(dropped)}")
    return found


def moved_packages(old: dict, now: dict) -> list[dict]:
    was = {package: layer["name"] for layer in old["layers"] for package in layer["packages"]}
    return [
        {"package": package, "was": was[package], "now": layer["name"]}
        for layer in now["layers"] for package in layer["packages"]
        if was.get(package, layer["name"]) != layer["name"]
    ]


def compare(saved: dict, ledger: dict[str, int], shape: dict) -> dict:
    """What changed since the saved run. Worse: a new or bigger problem, or a looser rule."""
    old = {row["id"]: row["size"] for row in saved["ledger"]}
    both = sorted(set(old) & set(ledger))
    change = {
        "new": [{"id": key, "size": ledger[key]} for key in sorted(set(ledger) - set(old))],
        "grown": [
            {"id": key, "size": ledger[key], "was": old[key]} for key in both if ledger[key] > old[key]
        ],
        "loosened": loosened_rules(saved["map"], shape),
        "fixed": [{"id": key, "was": old[key]} for key in sorted(set(old) - set(ledger))],
        "smaller": [
            {"id": key, "size": ledger[key], "was": old[key]} for key in both if ledger[key] < old[key]
        ],
        "moved": moved_packages(saved["map"], shape),
    }
    return {"ok": not (change["new"] or change["grown"] or change["loosened"]), **change}


def write_html(target: str, title: str, config: dict, graph, report: dict, announce: bool = True) -> None:
    bad = violating_edges(report["violations"])
    data = {
        "title": title,
        "layers": [{"name": layer["name"], "packages": layer["packages"]} for layer in config["layers"]],
        "edges": [
            {"from": a, "to": b, "imports": entry["count"], "bad": (a, b) in bad,
             "example": entry["examples"][0]}
            for (a, b), entry in sorted(graph.items())
        ],
        "counts": report["counts"],
        "stats": report["stats"],
    }
    template_path = Path(__file__).resolve().parent.parent / "assets" / "graph.html"
    if not template_path.is_file():
        raise ConfigError(f"{template_path} is missing; --html needs it")
    template = read_text(template_path)
    if "/*DATA*/" not in template:
        raise ConfigError(f"{template_path} has no /*DATA*/ marker")
    payload = json.dumps(data).replace("</", "<\\/")
    Path(target).write_text(template.replace("/*DATA*/", payload), encoding="utf-8")
    if announce:
        print(f"wrote {target}", file=sys.stderr)


def find_browser() -> str | None:
    named = os.environ.get("LAYERS_BROWSER")
    if named:
        return named
    for name in BROWSER_NAMES:
        found = shutil.which(name)
        if found:
            return found
    for pattern in BROWSER_GLOBS:
        matches = sorted(glob.glob(os.path.expanduser(pattern)))
        if matches:
            return matches[-1]
    return None


def run_browser(command: list[str]) -> subprocess.CompletedProcess:
    return subprocess.run(command, capture_output=True, text=True, timeout=PNG_TIMEOUT)


def write_png(html: Path, target: str) -> bool:
    """Take a picture of the HTML graph with a headless Chromium. False when that cannot be done."""
    browser = find_browser()
    if not browser:
        print("png skipped: no Chromium found. Set LAYERS_BROWSER to one, or use --html.", file=sys.stderr)
        return False
    command = [browser, "--headless", "--hide-scrollbars", "--force-device-scale-factor=1",
               "--virtual-time-budget=3000"]
    if hasattr(os, "geteuid") and os.geteuid() == 0:
        command.append("--no-sandbox")  # Chromium refuses to start as root with its sandbox on
    url = html.resolve().as_uri()
    out = Path(target).resolve()
    out.unlink(missing_ok=True)
    try:
        # The page records its own height, so the picture is neither cut off nor padded.
        dom = run_browser([*command, f"--window-size={PNG_WIDTH},900", "--dump-dom", url])
        match = re.search(r'data-height="(\d+)"', dom.stdout)
        height = min(int(match.group(1)), PNG_MAX_HEIGHT) if match else PNG_FALLBACK_HEIGHT
        size = f"--window-size={PNG_WIDTH},{height}"
        shot = run_browser([*command, size, f"--screenshot={out}", url])
    except (OSError, subprocess.TimeoutExpired) as error:
        print(f"png failed: {browser}: {error}", file=sys.stderr)
        return False
    if not out.is_file():
        last = (shot.stderr.strip().splitlines() or ["no output"])[-1]
        print(f"png failed: {browser}: {last}", file=sys.stderr)
        return False
    print(f"wrote {target}", file=sys.stderr)
    return True


def find_violations(repo: Path, files: list[str], config: dict, extra_edges: list):
    """Return (violations, package graph, ignored unresolved imports)."""
    names = [layer["name"] for layer in config["layers"]]
    scanned, unresolved, unparsed = file_edges(repo, files, config)
    graph = package_graph(scanned + extra_edges, sorted(config["_layer_of"]))
    unresolved_found, ignored = unresolved_violations(unresolved, config)

    violations = assignment_violations(files, extra_edges, config, names)
    violations += edge_violations(graph, config, names)
    violations += cycle_violations(graph, config, names)
    violations += name_violations(names)
    violations += unmapped_violations(repo, scanned, extra_edges, files, config)
    violations += unresolved_found
    violations += [{"kind": "unparsed_file", **entry} for entry in unparsed]
    return violations, graph, ignored


def write_pictures(args, title: str, config: dict, graph, report: dict) -> None:
    if args.html:
        write_html(args.html, title, config, graph, report)
    if args.png and args.html:
        report["png"] = args.png if write_png(Path(args.html), args.png) else None
    elif args.png:
        with tempfile.TemporaryDirectory() as scratch:
            page = Path(scratch) / "graph.html"
            write_html(str(page), title, config, graph, report, announce=False)
            report["png"] = args.png if write_png(page, args.png) else None


def print_summary(report: dict) -> None:
    counts = report["counts"]
    kinds = ", ".join(f"{count} {kind}" for kind, count in sorted(counts["violations"].items()))
    print(
        f"{'PASS' if report['ok'] else 'FAIL'}: {counts['packages']} packages in {counts['layers']} "
        f"layers, {counts['package_edges']} package edges, {kinds or 'no violations'}; "
        f"{counts['violating_edges']} violating edges",
        file=sys.stderr,
    )
    change = report.get("baseline")
    if change:
        parts = ("new", "grown", "loosened", "fixed", "smaller")
        tail = ", ".join(f"{len(change[part])} {part}" for part in parts)
        print(f"baseline: {'no worse' if change['ok'] else 'WORSE'}. {tail}", file=sys.stderr)


def check(args) -> int:
    repo = Path(args.repo).resolve()
    config_path = Path(args.config) if args.config else repo / "layers.json"
    config = load_config(config_path, repo)
    saved = load_baseline(Path(args.baseline)) if args.baseline else None
    extra_edges = edges_from_file(Path(args.edges)) if args.edges else []

    files = source_files(repo, config["roots"], config["exclude"], config["extensions"])
    violations, graph, ignored = find_violations(repo, files, config, extra_edges)
    kinds: dict[str, int] = defaultdict(int)
    for violation in violations:
        kinds[violation["kind"]] += 1
    unresolved = sum(v["imports"] for v in violations if v["kind"] == "unresolved_import")
    ledger = ledger_of(violations, graph)
    names = [layer["name"] for layer in config["layers"]]

    report = {
        "ok": not violations,
        "config": posix(os.path.relpath(config_path, repo)),
        "counts": {
            "layers": len(names), "packages": len(config["_layer_of"]), "files": len(files),
            "package_edges": len(graph), "violations": dict(kinds),
            "violating_edges": len(violating_edges(violations)),
            "unresolved_relative_imports": unresolved,
            "ignored_unresolved_imports": ignored,
        },
        "violations": violations,
        "ledger": [{"id": key, "size": ledger[key]} for key in sorted(ledger)],
        "map": map_of(config),
        "stats": graph_stats(graph, config["_layer_of"], names),
    }
    if saved:
        report["baseline"] = compare(saved, ledger, report["map"])
    write_pictures(args, args.title or repo.name, config, graph, report)
    print(json.dumps(report, indent=2))
    print_summary(report)
    return 0 if report.get("baseline", report)["ok"] else 1


def trailmark(repo, *args):
    executable = shutil.which("trailmark")
    if not executable:
        raise ConfigError("Trailmark missing. Run uv tool install trailmark==0.3.1")
    result = subprocess.run([executable, *args], cwd=repo, capture_output=True, text=True)
    if result.returncode:
        raise ConfigError(f"Trailmark failed: {result.stderr.strip() or result.returncode}")
    try:
        data = json.loads(result.stdout)
    except ValueError as error:
        raise ConfigError("Invalid Trailmark JSON") from error
    if not isinstance(data, dict):
        raise ConfigError("Expected a Trailmark JSON object")
    return data


def definitions(repo, nodes, packages, files):
    found = {}
    for key, node in nodes.items():
        location = node.get("location")
        if not location or not location.get("file_path"):
            continue
        path = os.path.relpath(repo / location["file_path"], repo)
        if path in files:
            found[key] = (owner(path, packages), {
                "symbol": key, "file": path, "line": location.get("start_line"),
            })
    return found


def indirect_paths(symbols, incoming, starts, source_package, limit):
    """Walk callers backwards, keeping one shortest route per symbol."""
    pending = deque((key, []) for key in sorted(starts))
    seen = set(starts)
    while pending:
        key, path = pending.popleft()
        for caller in sorted(incoming.get(key, {})):
            if caller in seen:
                continue
            seen.add(caller)
            route = [incoming[key][caller], *path]
            if len(route) > 1 and symbols[caller][0] == source_package:
                yield route
            if len(route) < limit:
                pending.append((caller, route))


def attach_calls(repo, graph, packages, files, pairs, max_hops):
    if not isinstance(graph.get("nodes"), dict) or not isinstance(graph.get("edges"), list):
        raise ConfigError("Expected Trailmark nodes and edges")
    symbols = definitions(repo, graph["nodes"], packages, files)
    incoming = defaultdict(dict)
    targets = defaultdict(set)
    for edge in graph["edges"]:
        if edge.get("kind") != "calls":
            continue
        source = symbols.get(edge.get("source"))
        target = symbols.get(edge.get("target"))
        if not source or not target:
            continue
        call = {"caller": source[1], "callee": target[1], "confidence": edge.get("confidence")}
        incoming[edge["target"]][edge["source"]] = call
        targets[target[0]].add(edge["target"])
        if (source[0], target[0]) in pairs:
            pairs[source[0], target[0]]["calls"].append(call)

    for (origin, destination), pair in pairs.items():
        routes = indirect_paths(symbols, incoming, targets[destination], origin, max_hops)
        pair["paths"] = list(routes) if max_hops > 1 else []


def explain(args):
    repo = Path(args.repo).resolve()
    config = load_config(Path(args.config) if args.config else repo / "layers.json", repo)
    files = source_files(repo, config["roots"], config["exclude"], config["extensions"])
    extra = edges_from_file(Path(args.edges)) if args.edges else []
    violations, imports, _ = find_violations(repo, files, config, extra)
    pairs = {
        (a, b): {"from": a, "to": b, "imports": imports[a, b]["examples"], "calls": []}
        for a, b in sorted(violating_edges(violations))
    }
    if pairs:
        graph = trailmark(repo, "analyze", "--language", args.language, str(repo))
        attach_calls(repo, graph, sorted(config["_layer_of"]), set(files), pairs, args.max_hops)
    print(json.dumps({"violating_edges": list(pairs.values())}, indent=2))
    return 0


def impact(args):
    repo = Path(args.repo).resolve()
    diff = trailmark(
        repo, "diff", "--json", "--language", args.language,
        "--repo", str(repo), "--", args.before, args.after,
    )
    print(json.dumps(diff, indent=2))
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    commands = parser.add_subparsers(dest="command", required=True)
    edges_help = "JSON list of extra {from, to} edges from another tool"

    s = commands.add_parser("suggest", help="show the package graph and a mechanical layering")
    s.add_argument("--repo", default=".")
    s.add_argument("--roots", nargs="+", required=True, help="directories to scan")
    s.add_argument("--depth", type=int, default=1, help="directory levels that form a package")
    s.add_argument("--exclude", nargs="*", default=[], help="paths or globs to ignore")
    s.add_argument("--ext", nargs="*", default=[], help="extra source extensions, with --edges")
    s.add_argument("--edges", help=edges_help)
    s.add_argument("--write", help="write the draft layers.json here; refuses to overwrite")
    s.set_defaults(run=suggest)

    c = commands.add_parser("check", help="check the repo against layers.json")
    c.add_argument("--repo", default=".")
    c.add_argument("--config", help="default: <repo>/layers.json")
    c.add_argument("--edges", help=edges_help)
    c.add_argument("--baseline", help="an earlier report from check; exit 1 only if this run is worse")
    c.add_argument("--html", help="also write an interactive graph to this file")
    c.add_argument("--png", help="also write the graph as a picture; needs a Chromium on this machine")
    c.add_argument("--title", help="title shown in the graph")
    c.set_defaults(run=check)

    explanation = commands.add_parser("explain", help="match Trailmark calls to violating imports")
    explanation.add_argument("--max-hops", type=int, choices=range(1, 13), default=4)
    explanation.add_argument("--config")
    explanation.add_argument("--edges", help=edges_help)
    explanation.set_defaults(run=explain)

    comparison = commands.add_parser("impact", help="compare two Trailmark snapshots")
    comparison.add_argument("before")
    comparison.add_argument("after")
    comparison.set_defaults(run=impact)

    for command in (explanation, comparison):
        command.add_argument("--repo", default=".")
        command.add_argument("--language", default="auto")
    return parser


def main() -> int:
    args = build_parser().parse_args()
    try:
        return args.run(args)
    except (ConfigError, OSError) as error:
        print(f"error: {error}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
