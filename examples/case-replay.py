# Replay exported case data using CPython's re, with a bounded child process.
import json
import re
import subprocess
import sys


def require(condition, message):
    if not condition:
        raise ValueError(message)


def replay(data):
    require(data["version"] == 1 and data["python"] == "3.14" and data["flags"] == "u", "bad profile")
    require(sys.version_info[:2] == (3, 14), "Python 3.14 required")
    cases = data["cases"]
    require(isinstance(cases, list) and len(cases) > 0, "empty cases")
    ids = set()
    for row in cases:
        case_id = row["id"]
        require(type(case_id) is int and case_id > 0 and case_id not in ids, "invalid or duplicate ID")
        ids.add(case_id)
        inputs = row["inputs"]
        require(len(inputs) == 2, "expected two inputs")
        require(all(type(i["text"]) is str and type(i["expected"]) is bool for i in inputs), "bad input")
        require(inputs[0]["text"] != inputs[1]["text"] and inputs[0]["expected"] != inputs[1]["expected"],
                "unbalanced cases")
        require(type(row["oldAnswer"]) is bool and type(row["pythonAfter"]) is bool, "invalid answers")
        require(row["pythonAfter"] != inputs[0]["expected"], "missing disagreement")
        before, after, repair = (re.compile(row[key]) for key in ("before", "after", "repair"))
        witness = inputs[0]["text"]
        require(bool(before.search(witness)) == row["oldAnswer"], f"case {case_id} old witness")
        require(bool(after.search(witness)) == row["pythonAfter"], f"case {case_id} edited witness")
        for item in inputs:
            require(bool(repair.search(item["text"])) == item["expected"],
                    f"case {case_id} repair on {ascii(item['text'])}")
    return len(cases) * 2


if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "--worker":
        try:
            with open(sys.argv[2], encoding="utf8") as file:
                print(f"Python passed {replay(json.load(file))} inputs")
        except (ValueError, TypeError, KeyError, re.error, OSError) as error:
            print(error, file=sys.stderr)
            sys.exit(1)
    else:
        try:
            optimization = ["-O"] if sys.flags.optimize else []
            result = subprocess.run([sys.executable, "-X", "utf8", "-I", *optimization, __file__, "--worker",
                                     sys.argv[1] if len(sys.argv) > 1 else "cases.json"], timeout=30)
            sys.exit(result.returncode if result.returncode >= 0 else 2)
        except subprocess.TimeoutExpired:
            print("Python replay timed out", file=sys.stderr)
            sys.exit(2)
