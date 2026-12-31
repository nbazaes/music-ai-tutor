"""Command-line interface for the Music AI Tutor analysis pipeline and Gemini tutor."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from music_tutor.cache import DEFAULT_CACHE_DIR
from music_tutor.models import SongAnalysis
from music_tutor.pipeline.runner import analyze_song
from music_tutor.tutor import ChatMessage, GeminiMusicTutor


def _parse_bar_range(raw: str | None) -> tuple[int | None, int | None]:
    """Parse a bar range like '1-8' or '4' into (start_bar, end_bar)."""
    if not raw:
        return None, None
    clean = raw.strip()
    if "-" in clean:
        left, right = clean.split("-", 1)
        return int(left.strip()), int(right.strip())
    single = int(clean)
    return single, single


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="music-tutor",
        description="Music AI Tutor — local harmonic analysis pipeline and Gemini harmony tutor.",
    )
    subparsers = parser.add_subparsers(dest="command", required=True)

    analyze_p = subparsers.add_parser(
        "analyze",
        help="Run steps 1-4 (Demucs, all-in-one-infer, chords, Basic Pitch, key, bar fusion).",
    )
    analyze_p.add_argument("audio", type=Path, help="Path to input audio file (mp3, wav, flac...).")
    analyze_p.add_argument(
        "-o",
        "--output",
        type=Path,
        default=None,
        help="Output JSON path (defaults to <audio_stem>.analysis.json).",
    )
    analyze_p.add_argument(
        "--chord-backend",
        choices=("cqt", "chordino", "auto"),
        default="cqt",
        help="Chord recognition backend (default: cqt; optional: chordino via sonic-annotator).",
    )
    analyze_p.add_argument(
        "--cache-dir",
        type=Path,
        default=DEFAULT_CACHE_DIR,
        help="Directory for caching separated stems and intermediate files.",
    )
    analyze_p.add_argument(
        "--key",
        dest="override_key",
        type=str,
        default=None,
        help="Fijar tonalidad manualmente (p. ej. 'C# minor', 'C#m', 'Eb major').",
    )
    analyze_p.add_argument(
        "--profile",
        choices=("fast", "max"),
        default="max",
        help="Perfil de calidad/velocidad: 'fast' (ligero, más rápido) o 'max' (máxima precisión).",
    )
    analyze_p.add_argument(
        "--device",
        choices=("auto", "cuda", "cpu"),
        default="auto",
        help="Dispositivo de cómputo (default: auto detecta CUDA si está disponible).",
    )
    analyze_p.add_argument(
        "--no-cache",
        action="store_true",
        help="Force recomputation even if cached analysis exists.",
    )

    ask_p = subparsers.add_parser(
        "ask",
        help="Hacer una pregunta puntual al tutor Gemini sobre un JSON analizado.",
    )
    ask_p.add_argument("analysis_json", type=Path, help="Ruta al archivo JSON generado por analyze.")
    ask_p.add_argument("question", type=str, help="Pregunta sobre la armonía de la canción.")
    ask_p.add_argument("--bars", type=str, default=None, help="Rango de compases (p. ej. '1-8' o '4').")
    ask_p.add_argument("--key", dest="override_key", type=str, default=None, help="Fijar tonalidad manual.")
    ask_p.add_argument("--model", type=str, default=None, help="Modelo Gemini (default: gemini-3.8-flash).")

    chat_p = subparsers.add_parser(
        "chat",
        help="Abrir sesión interactiva con el tutor Gemini sobre un JSON analizado.",
    )
    chat_p.add_argument("analysis_json", type=Path, help="Ruta al archivo JSON generado por analyze.")
    chat_p.add_argument("--bars", type=str, default=None, help="Rango inicial de compases (p. ej. '1-8').")
    chat_p.add_argument("--key", dest="override_key", type=str, default=None, help="Fijar tonalidad manual.")
    chat_p.add_argument("--model", type=str, default=None, help="Modelo Gemini (default: gemini-3.8-flash).")

    serve_p = subparsers.add_parser(
        "serve",
        help="Levantar el servidor API REST desacoplado (FastAPI).",
    )
    serve_p.add_argument("--host", type=str, default="127.0.0.1", help="Host local (default: 127.0.0.1; usa 0.0.0.0 para LAN/Android).")
    serve_p.add_argument("--port", type=int, default=8000, help="Puerto local (default: 8000).")
    serve_p.add_argument(
        "--cors-origins",
        type=str,
        default=None,
        help="Orígenes CORS permitidos separados por coma (o '*' para todos). Sobrescribe CORS_ORIGINS.",
    )
    serve_p.add_argument(
        "--reload",
        action="store_true",
        help="Activar recarga automática en desarrollo.",
    )
    return parser


def _print_summary(analysis_json: dict[str, object], output_path: Path) -> None:
    key_info = analysis_json.get("key", {})
    bars = analysis_json.get("bars", [])
    sections = analysis_json.get("sections", [])
    meta = analysis_json.get("metadata", {})
    uncertain_count = sum(1 for b in bars if isinstance(b, dict) and b.get("uncertain"))  # type: ignore[union-attr]

    bpm_str = f"{analysis_json.get('bpm')}"
    bpm_range = meta.get("bpm_range") if isinstance(meta, dict) else None
    if isinstance(bpm_range, list) and len(bpm_range) == 2 and bpm_range[1] - bpm_range[0] > 15:
        bpm_str = f"{bpm_str} (rango {bpm_range[0]:.0f}-{bpm_range[1]:.0f})"

    key_str = f"{key_info.get('key')} (conf: {key_info.get('confidence')})"  # type: ignore[union-attr]
    if isinstance(key_info, dict) and key_info.get("user_override"):
        key_str = f"{key_info.get('key')} (manual)"
    elif isinstance(key_info, dict) and key_info.get("ambiguous_relative"):
        cands = key_info.get("candidates") or []
        if len(cands) >= 2:
            key_str = f"{cands[0]['key']} ({cands[0]['confidence']}) / relativa: {cands[1]['key']} ({cands[1]['confidence']})"

    print(f"\nAnálisis guardado en: {output_path}")
    print(
        f"BPM: {bpm_str} | "
        f"Tonalidad: {key_str} | "
        f"Compases: {len(bars)} (dudosos: {uncertain_count}) | "  # type: ignore[arg-type]
        f"Secciones: {len(sections)}"  # type: ignore[arg-type]
    )
    preview = bars[:8]  # type: ignore[index]
    if preview:
        print("\nPrimeros compases:")
        for bar in preview:
            flag = " [?]" if bar["uncertain"] else ""
            bass = ",".join(bar["bass_notes"][:3]) or "-"
            notes = ",".join(bar["detected_notes"][:7]) or "-"
            bpm_local = bar.get("local_bpm", analysis_json.get("bpm"))
            print(
                f"  Compás {bar['bar']:>2} [{bar['start']:>5.1f}s-{bar['end']:>5.1f}s | {bpm_local:>5.1f} BPM] "
                f"({bar['section']:<8}) -> {bar['selected_chord']:<14}{flag} "
                f"(conf {bar['confidence']:.2f} | bajo: {bass} | notas: {notes})"
            )


def _load_analysis(path: Path) -> SongAnalysis:
    resolved = path.expanduser().resolve()
    if not resolved.exists():
        raise FileNotFoundError(f"No se encontró el archivo JSON: {resolved}")
    return SongAnalysis.model_validate_json(resolved.read_text(encoding="utf-8"))


def _run_chat(
    analysis: SongAnalysis,
    tutor: GeminiMusicTutor,
    start_bar: int | None,
    end_bar: int | None,
    override_key: str | None,
) -> int:
    history: list[ChatMessage] = []
    cur_start, cur_end = start_bar, end_bar
    cur_key = override_key

    range_str = f"{cur_start}-{cur_end}" if cur_start and cur_end else f"1-{len(analysis.bars)}"
    active_key = cur_key if cur_key else analysis.key.key
    print(
        f"Tutor listo ({tutor.model}) | Canción: {analysis.filename} | "
        f"Tonalidad: {active_key} | Compases: {range_str}"
    )
    print("Comandos: /bars <inicio-fin>  |  /key <tonalidad>  |  /reset  |  /exit\n")

    while True:
        try:
            user_input = input("Tú> ").strip()
        except (EOFError, KeyboardInterrupt):
            print()
            return 0

        if not user_input:
            continue
        if user_input.lower() in ("/exit", "/quit", "salir"):
            return 0
        if user_input.startswith("/bars"):
            arg = user_input[5:].strip()
            try:
                cur_start, cur_end = _parse_bar_range(arg or None)
                print(f"[rango actualizado: {cur_start}-{cur_end}]\n")
            except ValueError:
                print("[uso: /bars 1-8 o /bars 4]\n")
            continue
        if user_input.startswith("/key"):
            cur_key = user_input[4:].strip() or None
            print(f"[tonalidad manual: {cur_key or 'automática'}]\n")
            continue
        if user_input == "/reset":
            history.clear()
            print("[historial limpiado]\n")
            continue

        try:
            resp = tutor.ask(
                analysis,
                user_input,
                start_bar=cur_start,
                end_bar=cur_end,
                history=history,
                override_key=cur_key,
            )
        except Exception as exc:
            print(f"Error del tutor: {exc}\n", file=sys.stderr)
            continue

        print(f"\nTutor>\n{resp.answer}\n")
        history.append(ChatMessage(role="user", content=user_input))
        history.append(ChatMessage(role="model", content=resp.answer))


def main(argv: list[str] | None = None) -> int:
    parser = _build_parser()
    args = parser.parse_args(argv)

    if args.command == "analyze":
        audio_path: Path = args.audio.expanduser().resolve()
        if not audio_path.exists():
            print(f"Error: no se encontró el archivo de audio: {audio_path}", file=sys.stderr)
            return 1

        output_path: Path = (
            args.output.expanduser().resolve()
            if args.output is not None
            else audio_path.with_suffix(".analysis.json")
        )

        analysis = analyze_song(
            audio_path=audio_path,
            chord_backend=args.chord_backend,
            cache_root=args.cache_dir,
            use_cache=not args.no_cache,
            device=args.device,
            profile=args.profile,
            override_key=args.override_key,
            on_progress=lambda msg: print(f"[pipeline] {msg}", flush=True),
        )

        output_path.parent.mkdir(parents=True, exist_ok=True)
        payload = analysis.model_dump(mode="json")
        output_path.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
        _print_summary(payload, output_path)
        return 0

    if args.command in ("ask", "chat"):
        try:
            analysis = _load_analysis(args.analysis_json)
            start_bar, end_bar = _parse_bar_range(args.bars)
        except (FileNotFoundError, ValueError) as exc:
            print(f"Error: {exc}", file=sys.stderr)
            return 1

        tutor = GeminiMusicTutor(model=args.model)
        if args.command == "ask":
            try:
                resp = tutor.ask(
                    analysis,
                    args.question,
                    start_bar=start_bar,
                    end_bar=end_bar,
                    override_key=args.override_key,
                )
            except Exception as exc:
                print(f"Error del tutor: {exc}", file=sys.stderr)
                return 1
            print(resp.answer)
            return 0

        return _run_chat(analysis, tutor, start_bar, end_bar, args.override_key)

    if args.command == "serve":
        import os
        import uvicorn

        if args.cors_origins:
            os.environ["CORS_ORIGINS"] = args.cors_origins
        print(f"Iniciando Music AI Tutor API en http://{args.host}:{args.port} (docs: /docs)")
        uvicorn.run("music_tutor.server:app", host=args.host, port=args.port, reload=args.reload)
        return 0

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
