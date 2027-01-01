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


_MAJOR_DEGREE_NUMERALS: tuple[str, ...] = (
    "I", "bII", "II", "bIII", "III", "IV", "#IV", "V", "bVI", "VI", "bVII", "VII"
)
_MINOR_DEGREE_NUMERALS: tuple[str, ...] = (
    "I", "bII", "II", "III", "#III", "IV", "#IV", "V", "VI", "#VI", "VII", "VII"
)


def _single_chord_to_roman(chord: str, tonic_semi: int, mode: str) -> str | None:
    """Convert a single chord symbol (no '|') to its Roman numeral in the given key."""
    clean = chord.strip()
    if not clean or clean == "N":
        return None

    parts = clean.split("/", 1)
    main = parts[0].strip()
    bass = parts[1].strip() if len(parts) == 2 and parts[1].strip() else None

    match = re.match(r"^([A-G][#b]?)(.*)$", main)
    if not match:
        return None

    root_str, raw_suffix = match.group(1), match.group(2).strip()
    root_semi = PITCH_CLASS_TO_SEMITONE.get(root_str)
    if root_semi is None:
        return None

    interval = (root_semi - tonic_semi) % 12
    table = _MAJOR_DEGREE_NUMERALS if mode == "major" else _MINOR_DEGREE_NUMERALS
    base_numeral = table[interval]

    # Split leading accidental ('b' or '#') from Roman letters so lowercasing preserves 'b'
    acc = ""
    letters = base_numeral
    if base_numeral.startswith(("b", "#")):
        acc = base_numeral[0]
        letters = base_numeral[1:]

    lower_suffix = raw_suffix.lower()
    is_minor_case = False
    ext = ""

    if lower_suffix in ("m7b5", "min7b5", "ø", "ø7", "hdim7", "-7b5"):
        is_minor_case = True
        ext = "ø7"
    elif lower_suffix.startswith(("dim7", "°7", "o7")):
        is_minor_case = True
        ext = "°7"
    elif lower_suffix.startswith(("dim", "°", "o")):
        is_minor_case = True
        ext = "°"
    elif lower_suffix.startswith(("aug", "+")):
        is_minor_case = False
        rest = raw_suffix[3:] if lower_suffix.startswith("aug") else raw_suffix[1:]
        ext = f"+{rest}"
    elif lower_suffix.startswith(("maj", "Δ")) or raw_suffix.startswith("M"):
        is_minor_case = False
        if lower_suffix.startswith("maj"):
            ext = f"maj{raw_suffix[3:]}"
        elif raw_suffix.startswith("M"):
            ext = f"maj{raw_suffix[1:]}"
        else:
            ext = f"maj{raw_suffix[1:]}"
    elif lower_suffix.startswith("min"):
        is_minor_case = True
        ext = raw_suffix[3:]
    elif raw_suffix.startswith("m") or raw_suffix.startswith("-"):
        is_minor_case = True
        ext = raw_suffix[1:]
    else:
        is_minor_case = False
        ext = raw_suffix

    numeral = f"{acc}{letters.lower() if is_minor_case else letters}{ext}"
    if bass and PITCH_CLASS_TO_SEMITONE.get(bass) != root_semi:
        numeral = f"{numeral}/{bass}"
    return numeral


def chord_to_roman_numeral(chord: str, tonic: str, mode: str) -> str | None:
    """Compute functional Roman numeral notation for a chord symbol (supports 'A | B')."""
    if not chord or chord.strip() in ("", "N"):
        return None
    tonic_semi = PITCH_CLASS_TO_SEMITONE.get(tonic)
    if tonic_semi is None:
        return None

    parts = [p.strip() for p in chord.split("|") if p.strip()]
    if not parts:
        return None

    converted: list[str] = []
    for part in parts:
        rn = _single_chord_to_roman(part, tonic_semi, mode)
        converted.append(rn if rn is not None else "—")
    if all(item == "—" for item in converted):
        return None
    return " | ".join(converted)


def chord_to_midi_pitches(chord: str, base_octave: int = 4) -> list[int]:
    """Convert a single chord symbol into a clean MIDI pitch list for export/playback."""
    clean = chord.strip()
    if not clean or clean == "N":
        return []

    parts = clean.split("/", 1)
    main = parts[0].strip()
    bass_str = parts[1].strip() if len(parts) == 2 and parts[1].strip() else None

    match = re.match(r"^([A-G][#b]?)(.*)$", main)
    if not match:
        return []

    root_str, suffix = match.group(1), match.group(2).strip()
    root_semi = PITCH_CLASS_TO_SEMITONE.get(root_str)
    if root_semi is None:
        return []

    low = suffix.lower()
    if low in ("m7b5", "min7b5", "ø", "ø7", "hdim7", "-7b5"):
        intervals = (0, 3, 6, 10)
    elif low.startswith(("dim7", "°7", "o7")):
        intervals = (0, 3, 6, 9)
    elif low.startswith(("dim", "°", "o")):
        intervals = (0, 3, 6)
    elif low.startswith(("aug", "+")):
        intervals = (0, 4, 8, 10) if "7" in low else (0, 4, 8)
    elif low.startswith("sus2"):
        intervals = (0, 2, 7)
    elif low.startswith("sus4") or low == "sus":
        intervals = (0, 5, 7)
    elif low.startswith(("maj9", "m9")) and not low.startswith("m9"):
        intervals = (0, 4, 7, 11, 14)
    elif low.startswith(("maj7", "Δ")) or suffix.startswith("M7"):
        intervals = (0, 4, 7, 11)
    elif low.startswith("min9") or suffix.startswith("m9"):
        intervals = (0, 3, 7, 10, 14)
    elif low.startswith("min7") or suffix.startswith("m7") or suffix.startswith("-7"):
        intervals = (0, 3, 7, 10)
    elif low.startswith("min6") or suffix.startswith("m6"):
        intervals = (0, 3, 7, 9)
    elif low.startswith("min") or suffix.startswith("m") or suffix.startswith("-"):
        intervals = (0, 3, 7)
    elif low.startswith("9"):
        intervals = (0, 4, 7, 10, 14)
    elif low.startswith("7"):
        intervals = (0, 4, 7, 10)
    elif low.startswith("6"):
        intervals = (0, 4, 7, 9)
    elif low.startswith("5"):
        intervals = (0, 7)
    else:
        intervals = (0, 4, 7)

    root_midi = 12 * (base_octave + 1) + root_semi
    voicing = [root_midi + iv for iv in intervals]

    # Add bass note an octave below (or the slash bass)
    bass_semi = PITCH_CLASS_TO_SEMITONE.get(bass_str) if bass_str else root_semi
    if bass_semi is not None:
        bass_midi = 12 * base_octave + bass_semi
        if bass_midi not in voicing:
            voicing.insert(0, bass_midi)

    return sorted(set(p for p in voicing if 0 <= p <= 127))

