"""받아쓰기: 영상(또는 소리) 하나 → 낱말 목록 JSON [{"w": "안녕하세요", "s": 0.52, "e": 1.10}, ...]

시간은 원본 기준 초. Mac(애플 실리콘)에 mlx-whisper가 있으면 그걸 먼저 쓰고,
없으면 faster-whisper(MIT, Mac·Windows 공통)를 쓴다.

실행: python words.py <영상> <출력.json> [--model small] [--lang ko]
"""
import argparse
import json
import os
import platform
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

MLX_MODELS = {
    "small": "mlx-community/whisper-small-mlx",
    "large-v3-turbo": "mlx-community/whisper-large-v3-turbo",
}


def find_ffmpeg() -> str:
    exe = os.environ.get("REELS_FFMPEG") or shutil.which("ffmpeg")
    if not exe:
        sys.exit("ffmpeg를 찾지 못했어요. 설치 뒤 다시 해 주세요.")
    return exe


def to_wav(src: Path, dst: Path) -> None:
    # 16kHz 모노로 뽑아 두면 두 엔진 모두 같은 소리를 받는다.
    subprocess.run(
        [find_ffmpeg(), "-v", "error", "-y", "-i", str(src), "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", str(dst)],
        check=True,
    )


def has_mlx() -> bool:
    if sys.platform != "darwin" or platform.machine() != "arm64" or os.environ.get("REELS_NO_MLX"):
        return False
    try:
        import mlx_whisper  # noqa: F401
        return True
    except ImportError:
        return False


def words_mlx(wav: Path, model: str, lang: str) -> list:
    import mlx_whisper

    repo = MLX_MODELS.get(model, model)
    result = mlx_whisper.transcribe(str(wav), path_or_hf_repo=repo, language=lang, word_timestamps=True)
    out = []
    for seg in result.get("segments", []):
        for w in seg.get("words", []):
            out.append({"w": w["word"].strip(), "s": float(w["start"]), "e": float(w["end"])})
    return out


def read_wav(wav: Path):
    # 소리 읽기는 직접 한다(faster-whisper의 PyAV 읽기는 버전에 따라 깨질 때가 있음).
    import wave

    import numpy as np

    with wave.open(str(wav), "rb") as f:
        frames = f.readframes(f.getnframes())
    return np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0


def words_faster(wav: Path, model: str, lang: str) -> list:
    from faster_whisper import WhisperModel

    m = WhisperModel(model, device="cpu", compute_type="int8")
    segments, _ = m.transcribe(read_wav(wav), language=lang, word_timestamps=True, vad_filter=True)
    out = []
    for seg in segments:
        for w in seg.words or []:
            out.append({"w": w.word.strip(), "s": float(w.start), "e": float(w.end)})
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("src")
    ap.add_argument("out")
    ap.add_argument("--model", default="small")
    ap.add_argument("--lang", default="ko")
    args = ap.parse_args()

    src, out = Path(args.src), Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        wav = Path(tmp) / "a.wav"
        to_wav(src, wav)
        engine = "mlx-whisper" if has_mlx() else "faster-whisper"
        words = words_mlx(wav, args.model, args.lang) if engine == "mlx-whisper" else words_faster(wav, args.model, args.lang)
    words = [
        {"w": w["w"], "s": round(w["s"], 3), "e": round(max(w["e"], w["s"] + 0.05), 3)}
        for w in words
        if w["w"]
    ]
    out.write_text(json.dumps(words, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps({"engine": engine, "words": len(words)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
