#!/usr/bin/env python3
"""Validate repo areas, YAML requirements, verification mappings, and cross-references."""

from __future__ import annotations

import json
import sys
from pathlib import Path

try:
    import yaml
    from jsonschema import Draft202012Validator
except ImportError as exc:
    sys.stderr.write(
        f"Missing Python dependency ({exc}). Install with: pip install pyyaml jsonschema\n"
    )
    sys.exit(2)

REPO_ROOT = Path(__file__).resolve().parent.parent
AREAS_FILE = REPO_ROOT / "docs" / "areas.yaml"
REQ_DIR = REPO_ROOT / "docs" / "requirements"
REQ_SCHEMA_PATH = REQ_DIR / "schema" / "requirement.schema.json"
VER_SCHEMA_PATH = REQ_DIR / "schema" / "verification.schema.json"
CODE_RUNNERS = {"vitest", "jest", "playwright", "node-test"}


def load_yaml(path: Path):
    with path.open("r", encoding="utf-8") as fh:
        return yaml.safe_load(fh)


def load_validator(schema_path: Path) -> Draft202012Validator:
    with schema_path.open("r", encoding="utf-8") as fh:
        schema = json.load(fh)
    Draft202012Validator.check_schema(schema)
    return Draft202012Validator(schema)


def rel(path: Path) -> str:
    return path.relative_to(REPO_ROOT).as_posix()


def is_verification_file(path: Path) -> bool:
    return path.name == "verification.yaml" or path.name.endswith(".verification.yaml")


def check_areas(errors: list[str]) -> int:
    if not AREAS_FILE.exists():
        errors.append(f"Missing area map: {rel(AREAS_FILE)}")
        return 0

    data = load_yaml(AREAS_FILE)
    if not isinstance(data, dict) or not isinstance(data.get("areas"), list):
        errors.append(f"{rel(AREAS_FILE)}: expected top-level mapping with 'areas' list")
        return 0

    statuses = set((data.get("statuses") or {}).keys())
    seen_ids: set[str] = set()

    for idx, area in enumerate(data["areas"]):
        prefix = f"{rel(AREAS_FILE)} areas[{idx}]"
        if not isinstance(area, dict):
            errors.append(f"{prefix}: entry must be a mapping")
            continue

        area_id = area.get("id")
        if not area_id or not isinstance(area_id, str):
            errors.append(f"{prefix}: missing string 'id'")
        elif area_id in seen_ids:
            errors.append(f"{prefix}: duplicate area id '{area_id}'")
        else:
            seen_ids.add(area_id)

        status = area.get("status")
        if statuses and status not in statuses:
            errors.append(f"{prefix} ({area_id}): unknown status '{status}'")

        area_path = area.get("path")
        if not area_path or not isinstance(area_path, str):
            errors.append(f"{prefix} ({area_id}): missing string 'path'")
        elif status != "restricted":
            target = REPO_ROOT / area_path
            if not target.exists():
                errors.append(f"{prefix} ({area_id}): path does not exist: {area_path}")

        req_ref = area.get("requirements")
        if req_ref is not None and not (REPO_ROOT / req_ref).exists():
            errors.append(f"{prefix} ({area_id}): requirements path does not exist: {req_ref}")

        spec_ref = area.get("spec")
        if spec_ref is not None and not (REPO_ROOT / spec_ref).exists():
            errors.append(f"{prefix} ({area_id}): spec path does not exist: {spec_ref}")

    return len(data["areas"])


def check_requirements_and_verifications(errors: list[str]) -> dict[str, int]:
    req_validator = load_validator(REQ_SCHEMA_PATH)
    ver_validator = load_validator(VER_SCHEMA_PATH)

    yaml_files = sorted(
        p for p in REQ_DIR.rglob("*.y*ml") if "schema" not in p.relative_to(REQ_DIR).parts
    )
    req_files = [p for p in yaml_files if not is_verification_file(p)]
    ver_files = [p for p in yaml_files if is_verification_file(p)]

    if not req_files:
        errors.append("No requirements YAML files found under docs/requirements/")
        return {"req_files": 0, "requirements": 0, "rules": 0, "tests": 0, "verifications": 0}

    seen_req_ids: dict[str, str] = {}
    seen_test_ids: dict[str, str] = {}
    approved_test_ids: dict[str, str] = {}
    total_reqs = 0
    total_rules = 0

    for path in req_files:
        rpath = rel(path)
        data = load_yaml(path)
        schema_errs = sorted(req_validator.iter_errors(data), key=lambda e: list(e.path))
        if schema_errs:
            for err in schema_errs:
                loc = ".".join(str(x) for x in err.path) or "<root>"
                errors.append(f"{rpath} [{loc}]: {err.message}")
            continue

        for req in data["requirements"]:
            total_reqs += 1
            req_id = req["id"]
            if req_id in seen_req_ids:
                errors.append(
                    f"{rpath}: duplicate requirement id '{req_id}' (already in {seen_req_ids[req_id]})"
                )
            else:
                seen_req_ids[req_id] = rpath

            for src in req.get("sources", []):
                if not (REPO_ROOT / src).exists():
                    errors.append(f"{rpath} ({req_id}): source path does not exist: {src}")

            rule_ids: set[str] = set()
            for rule in req["rules"]:
                total_rules += 1
                rid = rule["id"]
                if rid in rule_ids:
                    errors.append(f"{rpath} ({req_id}): duplicate rule id '{rid}'")
                rule_ids.add(rid)

            covered_rules: set[str] = set()
            for test in req["tests"]:
                tid = test["id"]
                if tid in seen_test_ids:
                    errors.append(
                        f"{rpath} ({req_id}): duplicate test id '{tid}' (already in {seen_test_ids[tid]})"
                    )
                else:
                    seen_test_ids[tid] = f"{rpath} ({req_id})"

                if req["status"] == "approved":
                    approved_test_ids[tid] = f"{rpath} ({req_id})"

                for target_rule in test["rules"]:
                    if target_rule not in rule_ids:
                        errors.append(
                            f"{rpath} ({req_id} -> {tid}): references unknown rule id '{target_rule}'"
                        )
                    else:
                        covered_rules.add(target_rule)

            if req["status"] == "approved":
                uncovered = sorted(rule_ids - covered_rules)
                if uncovered:
                    errors.append(
                        f"{rpath} ({req_id}): approved requirement has rules without a TEST-* mapping: {', '.join(uncovered)}"
                    )

    seen_ver_ids: dict[str, str] = {}
    file_text_cache: dict[Path, str] = {}

    for path in ver_files:
        vpath = rel(path)
        data = load_yaml(path)
        schema_errs = sorted(ver_validator.iter_errors(data), key=lambda e: list(e.path))
        if schema_errs:
            for err in schema_errs:
                loc = ".".join(str(x) for x in err.path) or "<root>"
                errors.append(f"{vpath} [{loc}]: {err.message}")
            continue

        for entry in data["verifications"]:
            tid = entry["testId"]
            if tid in seen_ver_ids:
                errors.append(
                    f"{vpath}: duplicate verification for '{tid}' (already in {seen_ver_ids[tid]})"
                )
            else:
                seen_ver_ids[tid] = vpath

            if tid not in seen_test_ids:
                errors.append(f"{vpath}: verification '{tid}' does not match any TEST-* in requirements")

            if entry["runner"] in CODE_RUNNERS:
                ref = entry["ref"]
                if " :: " not in ref:
                    errors.append(
                        f"{vpath} ({tid}): {entry['runner']} ref must use '<file> :: <test name>' format, got '{ref}'"
                    )
                else:
                    test_file_str, test_name = ref.split(" :: ", 1)
                    test_file = REPO_ROOT / test_file_str.strip()
                    if not test_file.exists():
                        errors.append(
                            f"{vpath} ({tid}): {entry['runner']} file does not exist: {test_file_str.strip()}"
                        )
                    else:
                        if test_file not in file_text_cache:
                            file_text_cache[test_file] = test_file.read_text(encoding="utf-8")
                        if test_name.strip() not in file_text_cache[test_file]:
                            errors.append(
                                f"{vpath} ({tid}): test name '{test_name.strip()}' not found in {test_file_str.strip()}"
                            )

    for tid, origin in approved_test_ids.items():
        if tid not in seen_ver_ids:
            errors.append(f"{origin}: approved test '{tid}' has no entry in any verification.yaml")

    return {
        "req_files": len(req_files),
        "requirements": total_reqs,
        "rules": total_rules,
        "tests": len(seen_test_ids),
        "verifications": len(seen_ver_ids),
    }


def main() -> int:
    errors: list[str] = []
    area_count = check_areas(errors)
    stats = check_requirements_and_verifications(errors)

    if errors:
        sys.stderr.write("Requirements verification FAILED:\n")
        for err in errors:
            sys.stderr.write(f"  - {err}\n")
        return 1

    print(
        f"Requirements OK: {area_count} areas, {stats['req_files']} files, "
        f"{stats['requirements']} requirements, {stats['rules']} rules, "
        f"{stats['tests']} logical tests, {stats['verifications']} verifications."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
