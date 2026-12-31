"""describe_contribution / summarize_buffs (the buff describer lever labels are built from)
against the describe-buffs corpus. Exact string equality.
"""

from __future__ import annotations

from typing import Any

import pytest

from wh40kdc.cruncher import describe_contribution, summarize_buffs

from ..conftest import load_corpus_json


def _cases() -> list[dict[str, Any]]:
    return load_corpus_json("describe-buffs", "cases.json")


@pytest.mark.parametrize("case", _cases(), ids=lambda c: c["caseId"])
def test_describe_buffs(case: dict[str, Any]) -> None:
    buffs = case["buffs"]
    assert [describe_contribution(b["contribution"]) for b in buffs] == case["expected"][
        "descriptions"
    ]
    assert summarize_buffs(buffs) == case["expected"]["summary"]
