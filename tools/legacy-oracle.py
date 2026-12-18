# Independent CPython results for the legacy-mode test corpus.
import json
import re
import sys
import warnings

warnings.simplefilter("ignore")
request = json.load(sys.stdin)
answers = []
for pattern, options in request["cases"]:
    flags = sum(flag for name, flag in (("ignoreCase", re.I), ("ascii", re.A), ("multiline", re.M), ("dotAll", re.S)) if options.get(name))
    try:
        matcher = getattr(re.compile(pattern, flags), options.get("mode", "search"))
    except (re.error, OverflowError):
        answers.append(None)
        continue
    answers.append("".join("1" if matcher(text) else "0" for text in request["strings"]))
print(json.dumps({"version": sys.version.split()[0], "answers": answers}, separators=(",", ":")))
