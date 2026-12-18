import json
import re
import sys

def flags(options):
    return sum(flag for name, flag in (("ignoreCase", re.I), ("ascii", re.A), ("multiline", re.M), ("dotAll", re.S)) if options.get(name))

def run(request):
    cases = []
    for pattern, options in request["cases"]:
        matcher = getattr(re.compile(pattern, flags(options)), options.get("mode", "search"))
        cases.append(''.join('1' if matcher(text) else '0' for text in request["strings"]))
    classes = []
    for pattern, options in request["classes"]:
        match = re.compile(pattern, flags(options)).fullmatch
        boundaries = []
        inside = False
        for value in range(0x110000):
            accepts = not 0xd800 <= value <= 0xdfff and match(chr(value)) is not None
            if accepts != inside:
                boundaries.append(value)
                inside = accepts
        if inside:
            boundaries.append(0x110000)
        classes.append(boundaries)
    return {"version": sys.version.split()[0], "cases": cases, "classes": classes}

if __name__ == "__main__":
    print(json.dumps(run(json.load(sys.stdin)), separators=(",", ":")))
