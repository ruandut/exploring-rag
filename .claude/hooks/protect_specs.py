#!/usr/bin/env python3
"""PreToolUse hook: the acceptance tests of an approved spec change only with the user's say-so.

A builder that can reword a scenario can make any build "pass". So once a spec is Approved, In
progress or Done, its scenarios and its "What done looks like" are frozen, and only the user
approves a spec. Ticking a box, filling in the implementation notes and moving an approved spec
to In progress or Done stay free.

In the main session the user is asked; a subagent is refused, and reports back instead.
Reads the tool call as JSON on stdin; printing nothing lets it through. Shell commands are matched
by pattern, so this catches mistakes rather than a determined bypass: the reviewer agent also
diffs docs/specs.
"""

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SPEC = re.compile(r"docs/specs/\d{4}-[^/]*\.feature\.md$")
STATUS = re.compile(r"^- \*\*Status:\*\*\s*(Draft|Approved|In progress|Done)\b", re.M)

# Shell commands that write to files, when they also name a spec.
SHELL_WRITE = re.compile(
    r"\b(sed|perl)\b[^|;&]*\s-\w*i"
    r"|\b(tee|mv|rm|cp|truncate|patch)\b"
    r"|\bgit\s+(checkout|restore|apply|mv|rm)\b"
    r"|write_text|writeFile|open\([^)]*['\"][wa]"
    r"|>>?\s*[\"']?[^\s|;&]*\.feature\.md"
)
SHELL_SPEC = re.compile(r"\d{4}-[\w-]+\.feature\.md")


def status(text):
    match = STATUS.search(text)
    return match.group(1) if match else "Draft"


def frozen_parts(text):
    """The scenarios, and "What done looks like" with its ticks ignored."""
    scenarios = re.search(r"^# Feature:.*?(?=^## Implementation notes|\Z)", text, re.M | re.S)
    done = re.search(r"^## What done looks like.*?(?=^#{1,2} |^<!--|\Z)", text, re.M | re.S)
    return {
        "scenarios": scenarios.group().strip() if scenarios else "",
        '"What done looks like"': re.sub(r"\[[xX ]\]", "[ ]", done.group()).strip() if done else "",
    }


def after_edit(tool, args, before):
    if tool == "Write":
        return args.get("content", "")
    old, new = args.get("old_string", ""), args.get("new_string", "")
    return before.replace(old, new, -1 if args.get("replace_all") else 1)


def check_file(tool, args):
    path = Path(args.get("file_path", ""))
    if not SPEC.search(path.as_posix()):
        return None
    before = path.read_text() if path.exists() else ""
    after = after_edit(tool, args, before)
    was, now = status(before), status(after)
    if was == "Draft":
        return f"approves {path.name} (status {now})" if now != "Draft" else None
    if now == "Draft":
        return f"sets {path.name} back to Draft, so its scenarios stop running"
    old, new = frozen_parts(before), frozen_parts(after)
    changed = [name for name in old if old[name] != new[name]]
    return f"changes the {' and '.join(changed)} of {path.name} ({was})" if changed else None


def check_shell(command):
    if not SHELL_WRITE.search(command):
        return None
    names = set(SHELL_SPEC.findall(command))
    if not names and re.search(r"docs/specs\b", command):  # a glob or the whole folder
        return "may write to the specs from the shell; use Edit on the one file instead"
    for name in sorted(names):
        spec = ROOT / "docs/specs" / name
        if spec.exists() and status(spec.read_text()) != "Draft":
            return f"may write to {name}, an approved spec, from the shell; use Edit instead"
    return None


def main():
    call = json.load(sys.stdin)
    tool, args = call.get("tool_name"), call.get("tool_input", {})
    if tool == "Bash":
        problem = check_shell(args.get("command", ""))
    else:
        problem = check_file(tool, args)
    if not problem:
        return
    if call.get("agent_id"):  # only set inside a subagent
        decision = "deny"
        reason = (
            f"This {problem}. Only the user can do that. Don't work around it: stop, and say in "
            "your final message what should change and why."
        )
    else:
        decision, reason = "ask", f"This {problem}. Approved specs change only if you say so."
    output = {
        "hookEventName": "PreToolUse",
        "permissionDecision": decision,
        "permissionDecisionReason": reason,
    }
    print(json.dumps({"hookSpecificOutput": output}))


if __name__ == "__main__":
    main()
