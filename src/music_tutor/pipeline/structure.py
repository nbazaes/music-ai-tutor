"""Step 2: Tempo, beats, downbeats (bars), and structural sections via all-in-one-infer."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

from music_tutor.models import SectionSegment
from music_tutor.pipeline.separation import SeparatedStems


@dataclass(frozen=True)
class StructureAnalysis:
    """Metrical and functional structure output from all-in-one-infer."""

    bpm: float
    beats: list[float]
    downbeats: list[float]
    sections: list[SectionSegment]


def analyze_structure(
    stems: SeparatedStems,
    work_dir: Path,
    identifier: str = "track",
    device: str = "cpu",
    model: str = "harmonix-all",
) -> StructureAnalysis:
    """Run all-in-one-infer reusing already-separated Demucs stems."""
    import allin1_infer

    demix_dir = work_dir / "demix"
    spec_dir = work_dir / "spec"
    demix_dir.mkdir(parents=True, exist_ok=True)
    spec_dir.mkdir(parents=True, exist_ok=True)

    stems_input = allin1_infer.StemsInput(
        bass=stems.bass,
        drums=stems.drums,
        other=stems.other,
        vocals=stems.vocals,
        identifier=identifier,
    )

    result = allin1_infer.analyze(
        stems_input=stems_input,
        model=model,
        device=device,
        demix_dir=demix_dir,
        spec_dir=spec_dir,
        keep_byproducts=False,
        multiprocess=False,
    )
    if isinstance(result, list):
        result = result[0]

    sections = [
        SectionSegment(
            label=str(seg.label),
            start=round(float(seg.start), 4),
            end=round(float(seg.end), 4),
        )
        for seg in result.segments
    ]

    return StructureAnalysis(
        bpm=float(result.bpm),
        beats=[float(b) for b in result.beats],
        downbeats=[float(d) for d in result.downbeats],
        sections=sections,
    )
