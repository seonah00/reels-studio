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


FRAME = 0.02  # 소리 크기를 재는 칸(초)
RUN_JOIN = 0.35  # 이보다 짧은 조용함은 같은 소리로 본다
GAP_SPLIT = 0.6  # 이보다 긴 조용함이 낱말 안에 있으면 거기서 끊는다


def loud_runs(samples, sr: int) -> list:
    """소리가 나는 구간 목록 [(s, e), ...]. 기준은 이 영상의 큰 소리보다 30dB 아래(최소 -55dB)."""
    import numpy as np

    n = int(sr * FRAME)
    if len(samples) < n:
        return []
    frames = samples[: len(samples) // n * n].reshape(-1, n)
    db = 20 * np.log10(np.sqrt((frames ** 2).mean(axis=1)) + 1e-9)
    thr = max(-55.0, float(np.percentile(db, 95)) - 30.0)
    runs, cur = [], None
    for i, on in enumerate(db > thr):
        t = i * FRAME
        if on and cur is None:
            cur = [t, t + FRAME]
        elif on:
            cur[1] = t + FRAME
        elif cur is not None and t - cur[1] > RUN_JOIN:
            runs.append(tuple(cur))
            cur = None
    if cur is not None:
        runs.append(tuple(cur))
    return runs


def fit_to_sound(words: list, runs: list) -> list:
    """받아쓰기 낱말 시간이 쉼까지 늘어난 것을 실제 소리에 맞춘다.
    낱말 앞뒤의 조용함은 잘라 내고, 낱말 안의 긴 쉼 뒤 소리는 다음 낱말 앞으로 넘긴다."""
    out = [dict(w) for w in words]
    for i, w in enumerate(out):
        inside = [(max(s, w["s"]), min(e, w["e"])) for s, e in runs if e > w["s"] and s < w["e"]]
        if not inside:
            continue
        keep = [inside[0]]
        rest = []
        for r in inside[1:]:
            (rest if rest or r[0] - keep[-1][1] > GAP_SPLIT else keep).append(r)
        w["s"] = max(w["s"], keep[0][0] - 0.05)
        w["e"] = min(w["e"], keep[-1][1] + 0.08)
        if rest and i + 1 < len(out):
            out[i + 1]["s"] = min(out[i + 1]["s"], rest[0][0] - 0.05)
        elif rest:
            w["e"] = min(rest[-1][1] + 0.08, words[i]["e"])
    return out


def drop_phantoms(words: list, runs: list) -> list:
    """소리가 없는데 받아 적힌 낱말(Whisper가 지어낸 말)을 뺀다:
    밑에 소리가 전혀 없는 낱말, 낱말 3개 이상이 0.15초/낱말보다 빽빽하게 몰린 묶음."""
    heard = [w for w in words if any(e > w["s"] and s < w["e"] for s, e in runs)] if runs else list(words)
    out, i = [], 0
    while i < len(heard):
        j = i
        while j + 1 < len(heard) and heard[j + 1]["s"] - heard[j]["e"] < 0.05:
            j += 1
        span = heard[j]["e"] - heard[i]["s"]
        if not (j - i + 1 >= 3 and span < 0.15 * (j - i + 1)):
            out.extend(heard[i : j + 1])
        i = j + 1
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
        runs = loud_runs(read_wav(wav), 16000)
        words = drop_phantoms(fit_to_sound(words, runs), runs)
    words = [
        {"w": w["w"], "s": round(w["s"], 3), "e": round(max(w["e"], w["s"] + 0.05), 3)}
        for w in words
        if w["w"]
    ]
    out.write_text(json.dumps(words, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps({"engine": engine, "words": len(words)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
