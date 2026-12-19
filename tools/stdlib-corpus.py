# Collects every regex literal that CPython's standard library passes to re.compile, re.search,
# re.match or re.fullmatch, with its flags, for the translation census (tools/translate-census.mjs).
#
# Reads the source with ast and executes nothing. Test suites, idlelib and site-packages are skipped. A pattern
# given to re.compile is recorded with the call "compile" and read as re.search, the operation the
# census translates. Flags are kept as written and mapped to the tool's options where it has one;
# any other flag (re.X, for example) is kept by name so the census can refuse it by name.
#
# Usage: py -3.14 -I tools/stdlib-corpus.py docs/stdlib-patterns.json
#
# The patterns are quoted from CPython, copyright Python Software Foundation, under the PSF License
# Agreement (https://docs.python.org/3/license.html).

import ast
import json
import pathlib
import platform
import sys
import sysconfig

CALLS = ("compile", "search", "match", "fullmatch")
OPTIONS = {
    "I": "ignoreCase", "IGNORECASE": "ignoreCase",
    "M": "multiline", "MULTILINE": "multiline",
    "S": "dotAll", "DOTALL": "dotAll",
    "A": "ascii", "ASCII": "ascii",
    "U": None, "UNICODE": None,
}


def flag_names(node):
    """The flag names in an expression such as re.I | re.M, or None if it is not only flags."""
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.BitOr):
        left, right = flag_names(node.left), flag_names(node.right)
        return None if left is None or right is None else left + right
    if isinstance(node, ast.Attribute) and isinstance(node.value, ast.Name) and node.value.id == "re":
        return [node.attr]
    return None


def flags_of(call):
    for keyword in call.keywords:
        if keyword.arg == "flags":
            return keyword.value
    index = 1 if call.func.attr == "compile" else 2
    return call.args[index] if len(call.args) > index else None


def read_uses(root):
    uses = {}
    for path in sorted(root.rglob("*.py")):
        parts = path.relative_to(root).parts
        if "test" in parts or "tests" in parts or "idlelib" in parts or "site-packages" in parts:
            continue
        try:
            tree = ast.parse(path.read_text(encoding="utf-8"))
        except (SyntaxError, UnicodeDecodeError, ValueError):
            continue
        for node in ast.walk(tree):
            use = use_of(node)
            if use:
                uses.setdefault((use["pattern"], use["flags"], use["call"]), "/".join(parts))
    return uses


def use_of(node):
    if not (isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute)):
        return None
    func = node.func
    if func.attr not in CALLS or not (isinstance(func.value, ast.Name) and func.value.id == "re"):
        return None
    if not node.args or not isinstance(node.args[0], ast.Constant) or not isinstance(node.args[0].value, str):
        return None
    flags = flags_of(node)
    names = [] if flags is None else flag_names(flags)
    text = "" if flags is None else ast.unparse(flags)
    return {"pattern": node.args[0].value, "call": func.attr, "flags": text, "names": names}


def options_of(names):
    """The tool's options for these flags, and the flags it has no option for."""
    if names is None:
        return {}, ["a flag expression other than re flags joined by |"]
    options, others = {}, []
    for name in names:
        if name in OPTIONS:
            if OPTIONS[name]:
                options[OPTIONS[name]] = True
        else:
            others.append("re." + name)
    return options, others


def main():
    out = pathlib.Path(sys.argv[1])
    root = pathlib.Path(sysconfig.get_paths()["stdlib"])
    rows = []
    for (pattern, flags, call), file in sorted(read_uses(root).items()):
        names = flag_names(ast.parse(flags, mode="eval").body) if flags else []
        options, others = options_of(names)
        row = {"pattern": pattern, "call": call, "flags": flags, "file": file, "options": options}
        if others:
            row["unmapped"] = others
        rows.append(row)
    corpus = {
        "source": "CPython %s standard library (Lib/), test suites, idlelib and site-packages skipped" % platform.python_version(),
        "license": "Patterns quoted from CPython, copyright Python Software Foundation, PSF License Agreement.",
        "tool": "tools/stdlib-corpus.py",
        "count": len(rows),
        "patterns": rows,
    }
    out.write_text(json.dumps(corpus, indent=1, ensure_ascii=True) + "\n", encoding="ascii", newline="\n")
    print("%d uses written to %s" % (len(rows), out))


if __name__ == "__main__":
    main()
