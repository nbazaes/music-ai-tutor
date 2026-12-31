"""Music theory helpers: key-aware enharmonic spelling and chord pitch-class sets."""

from __future__ import annotations

import re

SHARP_PITCH_CLASSES: tuple[str, ...] = (
    "C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"
)
FLAT_PITCH_CLASSES: tuple[str, ...] = (
    "C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"
)
NEUTRAL_PITCH_CLASSES: tuple[str, ...] = (
    "C", "C#", "D", "Eb", "E", "F", "F#", "G", "G#", "A", "Bb", "B"
)

PITCH_CLASS_TO_SEMITONE: dict[str, int] = {
    "C": 0, "B#": 0,
    "C#": 1, "Db": 1,
    "D": 2,
    "D#": 3, "Eb": 3,
    "E": 4, "Fb": 4,
    "F": 5, "E#": 5,
    "F#": 6, "Gb": 6,
    "G": 7,
    "G#": 8, "Ab": 8,
    "A": 9,
    "A#": 10, "Bb": 10,
    "B": 11, "Cb": 11,
}

# Circle of fifths preference: sharp keys vs flat keys
_SHARP_MAJOR_TONICS = {"G", "D", "A", "E", "B", "F#", "C#"}
_FLAT_MAJOR_TONICS = {"F", "Bb", "Eb", "Ab", "Db", "Gb", "Cb"}
_SHARP_MINOR_TONICS = {"E", "B", "F#", "C#", "G#", "D#", "A#"}
_FLAT_MINOR_TONICS = {"D", "G", "C", "F", "Bb", "Eb"}


def pitch_class_table_for_key(tonic: str, mode: str) -> tuple[str, ...]:
    """Return the 12-element enharmonic pitch-class table appropriate for a musical key."""
    if mode == "major":
        if tonic in _SHARP_MAJOR_TONICS:
            return SHARP_PITCH_CLASSES
        if tonic in _FLAT_MAJOR_TONICS:
            return FLAT_PITCH_CLASSES
        return NEUTRAL_PITCH_CLASSES

    if tonic in _SHARP_MINOR_TONICS:
        return SHARP_PITCH_CLASSES
    if tonic in _FLAT_MINOR_TONICS:
        return FLAT_PITCH_CLASSES
    return NEUTRAL_PITCH_CLASSES


def spell_pitch_class(semitone: int, table: tuple[str, ...] = NEUTRAL_PITCH_CLASSES) -> str:
    """Spell a pitch class integer (0..11) according to the given key table."""
    return table[semitone % 12]


def respell_pitch_class(note: str, table: tuple[str, ...]) -> str:
    """Respell a pitch class string (e.g. 'Eb' -> 'D#') using the key table."""
    semi = PITCH_CLASS_TO_SEMITONE.get(note)
    if semi is None:
        return note
    return table[semi]


def respell_pitch_name(pitch_name: str, table: tuple[str, ...]) -> str:
    """Respell a pitch name with octave (e.g. 'Eb4' -> 'D#4') using the key table."""
    match = re.match(r"^([A-G][#b]?)(-?\d+)$", pitch_name)
    if not match:
        return pitch_name
    pc, octave = match.group(1), match.group(2)
    return f"{respell_pitch_class(pc, table)}{octave}"


def respell_chord_symbol(chord: str, table: tuple[str, ...]) -> str:
    """Respell root and optional slash bass in a chord symbol using the key table."""
    if not chord or chord == "N":
        return chord
    parts = chord.split("/", 1)
    main = parts[0]
    bass = parts[1] if len(parts) == 2 else None

    match = re.match(r"^([A-G][#b]?)(.*)$", main)
    if not match:
        return chord
    root_spelled = respell_pitch_class(match.group(1), table)
    suffix = match.group(2)
    result = f"{root_spelled}{suffix}"
    if bass:
        result = f"{result}/{respell_pitch_class(bass, table)}"
    return result
