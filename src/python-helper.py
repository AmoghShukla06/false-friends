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

The first line written is {"version": "3.13.1", "unicode": "15.1.0"}.
"""

import json
import re
import sys
import unicodedata
import warnings


def check(pattern, strings):
    # A pattern such as "[[a]" loads with a FutureWarning. It still loads, so
    # warnings must not turn into errors or noise on stderr.
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        try:
            compiled = re.compile(pattern)
        except (re.error, OverflowError, ValueError, RecursionError) as error:
            return {"loads": False, "error": str(error)}
    return {"loads": True, "results": [compiled.search(s) is not None for s in strings]}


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


def names(text):
    return {"names": [unicodedata.name(c, "") for c in text]}


def hello():
    version = "%d.%d.%d" % sys.version_info[:3]
    return json.dumps({"version": version, "unicode": unicodedata.unidata_version})


def handle(line):
    """One JSON request in, one ASCII JSON reply out. Also called by the web page's
    Pyodide worker (web/python-worker.js), so both use exactly this code."""
    try:
        request = json.loads(line)
        if request.get("op") == "names":
            reply = names(request["text"])
        elif request.get("op") == "shape":
            reply = shape(request["pattern"])
        else:
            reply = check(request["pattern"], request.get("strings", []))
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
