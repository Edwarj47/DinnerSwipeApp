from __future__ import annotations

import hashlib
import json
import math
import re
from collections.abc import Iterable
from typing import Any

QUANTITY_RE = re.compile(
    r"^\s*(?:(?P<qty>(?:\d+\s+)?\d+/\d+|\d+(?:\.\d+)?)(?![%\d./])\s*"
    r"(?:(?P<unit>fl\.? ?oz|ct|pounds?|lbs?|ounces?|oz|grams?|g|kilograms?|kg|cups?|tsp|tbsp|"
    r"teaspoons?|tablespoons?|ml|milliliters?|liters?|l|cans?|bags?|boxes|box|"
    r"packages?|packs?|bottles?|jars?|cloves?|slices?|sticks?|pieces?|bunch(?:es)?|each)"
    r"\b\.?\s*(?:of\s+)?)?)?(?P<name>.*)$",
    re.IGNORECASE,
)


def normalize_name(value: str) -> str:
    cleaned = re.sub(r"[^a-z0-9\s-]", " ", value.lower())
    return re.sub(r"\s+", " ", cleaned).strip()


def parse_quantity(raw: str | None) -> float | None:
    if not raw:
        return None
    if "/" in raw:
        numerator, denominator = raw.split("/", 1)
        try:
            whole, _, fraction = numerator.rpartition(" ")
            value = float(whole or 0) + float(fraction) / float(denominator)
            return value if math.isfinite(value) else None
        except (ValueError, ZeroDivisionError):
            return None
    try:
        value = float(raw)
        return value if math.isfinite(value) else None
    except ValueError:
        return None


# Keep package sizes on the shopping list, not in a retailer's product search.
_SIZE = r"\d{1,6}(?:\.\d{1,3})?[ -]?(?:fl\.? ?oz|oz|ounces?|lbs?|g|kg|ml|l|ct)\b"
_PACKAGE = re.compile(
    rf"^(?P<count>\d+)(?:\s*x\s*|\s+)\(?(?P<size>{_SIZE})\)?\s+"
    r"(?P<pack>cans?|bags?|boxes|box|packages?|packs?|bottles?|jars?)\s+(?:of\s+)?(?P<name>.+)$",
    re.IGNORECASE,
)
_TRAILING_SIZE = re.compile(
    rf"^(?P<name>.+?)(?:\s*[,(-]\s*|\s+)(?P<size>{_SIZE})\)?$", re.IGNORECASE
)


def item_parts(text: str) -> tuple[str, float | None, str | None]:
    cleaned = text.strip()
    for fraction, replacement in (
        ("\u00bd", "1/2"),
        ("\u00bc", "1/4"),
        ("\u00be", "3/4"),
        ("\u2153", "1/3"),
        ("\u2154", "2/3"),
    ):
        cleaned = cleaned.replace(fraction, " " + replacement)
    cleaned = cleaned.strip()
    package = _PACKAGE.fullmatch(cleaned)
    if package:
        return (
            package["name"],
            parse_quantity(package["count"]),
            f"{package['pack']} ({package['size']})",
        )
    trailing = _TRAILING_SIZE.fullmatch(cleaned)
    if trailing:
        size = QUANTITY_RE.fullmatch(trailing["size"].replace("-", " "))
        if size and size["unit"] and not size["name"]:
            return trailing["name"], parse_quantity(size["qty"]), size["unit"]
    match = QUANTITY_RE.fullmatch(cleaned)
    if (
        not match
        or not match["name"].strip()
        or (match["qty"] and not match["unit"] and not cleaned[len(match["qty"]) :].startswith(" "))
    ):
        return text.strip(), None, None
    return match["name"].strip(), parse_quantity(match["qty"]), match["unit"]


def split_cell(value: Any) -> list[Any]:
    if value is None:
        return []
    if isinstance(value, list):
        return value
    text = str(value).strip()
    if not text:
        return []
    if text.startswith("["):
        try:
            parsed = json.loads(text)
            return parsed if isinstance(parsed, list) else [text]
        except json.JSONDecodeError:
            return [text]
    if "\n" in text:
        return [part.strip() for part in text.splitlines() if part.strip()]
    if ";" in text:
        return [part.strip() for part in text.split(";") if part.strip()]
    numbered = re.split(r"(?:^|\n|\s)\d+\.\s+", text)
    return [part.strip() for part in numbered if part.strip()] or [text]


def parse_ingredients(value: Any) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    for index, item in enumerate(split_cell(value)):
        if isinstance(item, dict):
            name = str(item.get("name") or item.get("normalized_name") or "").strip()
            original = str(item.get("original_text") or name).strip()
            quantity = item.get("quantity")
            unit = item.get("unit")
        else:
            original = str(item).strip()
            name, quantity, unit = item_parts(original)
        if original and name:
            items.append(
                {
                    "original_text": original,
                    "normalized_name": normalize_name(name),
                    "quantity": float(quantity) if isinstance(quantity, int | float) else quantity,
                    "unit": str(unit).lower() if unit else None,
                    "sort_order": index,
                    "is_optional": bool(isinstance(item, dict) and item.get("is_optional")),
                    "section": item.get("section") if isinstance(item, dict) else None,
                    "preparation_note": item.get("preparation_note")
                    if isinstance(item, dict)
                    else None,
                }
            )
    return items


def parse_instructions(value: Any) -> list[dict[str, Any]]:
    steps: list[dict[str, Any]] = []
    for index, item in enumerate(split_cell(value), start=1):
        if isinstance(item, dict):
            text = str(item.get("text") or item.get("instruction") or "").strip()
            step_number = int(item.get("step_number") or index)
            section = item.get("section")
            timer = item.get("timer_minutes")
        else:
            text = re.sub(r"^\d+\.\s*", "", str(item).strip())
            step_number = index
            section = None
            timer = None
        if text:
            steps.append(
                {
                    "step_number": step_number,
                    "text": text,
                    "section": section,
                    "timer_minutes": int(timer) if isinstance(timer, int | float) else None,
                }
            )
    return steps


def recipe_hash(
    name: str, ingredients: Iterable[dict[str, Any]], instructions: Iterable[dict[str, Any]]
) -> str:
    payload = {
        "name": normalize_name(name),
        "ingredients": sorted(i.get("normalized_name", "") for i in ingredients),
        "instructions": [normalize_name(str(i.get("text", ""))) for i in instructions],
    }
    return hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()
