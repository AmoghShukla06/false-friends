"""Runs real Python regexes for false-friends, one request per line.

Started once and kept open, so thousands of checks don't each pay for starting
Python. The parent (src/engines.js) sends one JSON object per line and reads one
JSON line back. Output is ASCII-only JSON, so no console encoding can corrupt it.

Requests:
  {"op": "check", "pattern": "...", "strings": ["...", ...]}
      -> {"loads": true, "results": [true, false, ...]}
      -> {"loads": false, "error": "..."}
  {"op": "names", "text": "..."}  -> {"names": ["ARABIC-INDIC DIGIT ZERO", ...]}
  {"op": "shape", "pattern": "..."}
      -> {"loads": true, "width": [1, "inf"], "groups": 2}   from Python's own parser,
         so the tests can check that false-friends reads the pattern the same way
  {"op": "members", "pattern": "..."}
      -> {"loads": true, "bounds": [48, 58]}   every character (not a lone surrogate)
         a one-character pattern such as a class matches, as [start, end) ranges
  {"op": "literal", "text": "r\"...\""}
      -> {"value": "..."}   the string a Python string literal stands for

The first line written is {"version": "3.13.1", "unicode": "15.1.0"}.
"""

import ast
import json
import re
import sys
import unicodedata
import warnings


def check(pattern, strings, options=None):
    options = options or {}
    flags = sum(flag for key, flag in (("ignoreCase", re.I), ("multiline", re.M), ("dotAll", re.S), ("ascii", re.A)) if options.get(key))
    # A pattern such as "[[a]" loads with a FutureWarning. It still loads, so
    # warnings must not turn into errors or noise on stderr.
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        try:
            compiled = re.compile(pattern, flags)
        except (re.error, OverflowError, ValueError, RecursionError) as error:
            return {"loads": False, "error": str(error)}
    match = getattr(compiled, options.get("mode", "search"))
    return {"loads": True, "results": [match(s) is not None for s in strings]}


def shape(pattern):
    try:
        from re import _parser as parser  # Python 3.11 and later
    except ImportError:  # pragma: no cover - older Pythons
        import sre_parse as parser
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        try:
            parsed = parser.parse(pattern)
        except (re.error, OverflowError, ValueError, RecursionError) as error:
            return {"loads": False, "error": str(error)}
    low, high = parsed.getwidth()
    # Python caps an unbounded width at MAXWIDTH (2**64); JSON can't hold that.
    unbounded = getattr(parser, "MAXWIDTH", 1 << 64)
    return {
        "loads": True,
        "width": [low, "inf" if high >= unbounded else high],
        "groups": parsed.state.groups - 1,
    }


# Every Unicode scalar value (no lone surrogates) in one string, built on first use.
_ALL = None


def members(pattern):
    """The characters a one-character pattern, such as a class, matches."""
    global _ALL
    try:
        compiled = re.compile(pattern)
    except (re.error, OverflowError, ValueError, RecursionError) as error:
        return {"loads": False, "error": str(error)}
    if _ALL is None:
        _ALL = "".join(chr(c) for c in range(0x110000) if not 0xD800 <= c <= 0xDFFF)
    bounds = []
    last = None
    for match in compiled.finditer(_ALL):
        if match.end() - match.start() != 1:
            return {"loads": True, "error": "not a one-character pattern"}
        code = ord(match.group())
        if code != last:  # a new run starts here
            if last is not None:
                bounds.append(last)
            bounds.append(code)
        last = code + 1
    if last is not None:
        bounds.append(last)
    return {"loads": True, "bounds": bounds}


def literal(text):
    value = ast.literal_eval(text)
    if not isinstance(value, str):
        return {"error": "not a string literal"}
    return {"value": value}


def names(text):
    return {"names": [unicodedata.name(c, "") for c in text]}


def hello():
    version = "%d.%d.%d" % sys.version_info[:3]
    return json.dumps({"version": version, "unicode": unicodedata.unidata_version})


def handle(line):
    """One JSON request in, one ASCII JSON reply out. Also called by the web page's
    Pyodide worker (web/workers/python.js), so both use exactly this code."""
    try:
        request = json.loads(line)
        if request.get("op") == "names":
            reply = names(request["text"])
        elif request.get("op") == "shape":
            reply = shape(request["pattern"])
        elif request.get("op") == "members":
            reply = members(request["pattern"])
        elif request.get("op") == "literal":
            reply = literal(request["text"])
        else:
            reply = check(request["pattern"], request.get("strings", []), request.get("options"))
    except Exception as error:  # report, never die: the caller decides what to do
        reply = {"failure": "%s: %s" % (type(error).__name__, error)}
    return json.dumps(reply)


def main():
    out = sys.stdout
    out.write(hello() + "\n")
    out.flush()
    for line in sys.stdin:
        if line.strip():
            out.write(handle(line) + "\n")
            out.flush()


if __name__ == "__main__":
    main()
