#!/usr/bin/env python3
"""Count English words in an IELTS exercise file or raw text.

Handles the workspace's translation-exercise format, where each Chinese source
paragraph is followed by the learner's English translation: lines that contain
CJK ideographs are treated as Chinese source and skipped; consecutive English
lines are grouped into one paragraph.

Usage:
    python count_words.py <file.md> [--min 150]
    python count_words.py --text "Some English text." [--min 150]
"""

import argparse
import re
import sys

CJK = re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]")
WORD = re.compile(r"[A-Za-z0-9]+(?:[-'’][A-Za-z0-9]+)*%?")
SKIP_PREFIXES = ("#", ">", "|", "```", "---")


def is_english_line(line: str) -> bool:
    stripped = line.strip()
    if not stripped or CJK.search(stripped):
        return False
    if stripped.startswith(SKIP_PREFIXES):
        return False
    return re.search(r"[A-Za-z]", stripped) is not None


def paragraphs_from_file(path: str):
    paragraphs, current = [], []
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            if is_english_line(line):
                current.append(line.strip())
            elif current:
                paragraphs.append(" ".join(current))
                current = []
    if current:
        paragraphs.append(" ".join(current))
    return paragraphs


def paragraphs_from_text(text: str):
    return [p.strip() for p in re.split(r"\n\s*\n", text) if p.strip()]


def count_words(text: str) -> int:
    return len(WORD.findall(text))


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", nargs="?", help="exercise markdown file")
    parser.add_argument("--text", help="raw English text instead of a file")
    parser.add_argument("--min", type=int, default=150, help="minimum word count (150 Task 1, 250 Task 2)")
    args = parser.parse_args()

    if args.text is not None:
        paragraphs = paragraphs_from_text(args.text)
    elif args.file:
        paragraphs = paragraphs_from_file(args.file)
    else:
        parser.error("provide a file path or --text")
        return 2

    if not paragraphs:
        print("No English paragraphs found.")
        return 1

    total = 0
    for i, para in enumerate(paragraphs, 1):
        n = count_words(para)
        total += n
        preview = para if len(para) <= 60 else para[:57] + "..."
        print(f"P{i}: {n:>4} words | {preview}")
    print(f"TOTAL: {total} words (minimum {args.min})", end="")
    if total < args.min:
        print(f" -> BELOW MINIMUM by {args.min - total}")
    else:
        print(" -> OK")
    return 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
