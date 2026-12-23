import hashlib
import math
from collections import Counter
from pathlib import Path
from typing import Any

import joblib
import numpy as np
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field
from sklearn.ensemble import IsolationForest
from sklearn.preprocessing import StandardScaler

app = FastAPI(title="BehaviorAuth ML Service")

MODEL_DIR = Path(__file__).parent / "models"
MODEL_DIR.mkdir(parents=True, exist_ok=True)

# Order matches config/behavior-auth.php (11 features)
DEFAULT_MIN_STD = np.array(
    [15.0, 15.0, 10.0, 30.0, 20.0, 0.08, 0.05, 20.0, 0.20, 0.10, 0.20],
    dtype=float,
)
SEQ_MIN_SCALE = {"pwd_hold": 22.0, "pwd_dd": 42.0, "pwd_ud": 42.0}


class TrainRequest(BaseModel):
    user_id: str
    device_type: str = "desktop"
    samples: list[list[float]] = Field(min_length=2)
    sequences: list[dict[str, list[float]] | None] | None = None


class ScoreRequest(BaseModel):
    user_id: str
    device_type: str = "desktop"
    features: list[float]
    sequences: dict[str, list[float]] | None = None


def model_path(user_id: str, device_type: str) -> Path:
    digest = hashlib.sha256(f"{user_id}:{device_type}".encode()).hexdigest()
    return MODEL_DIR / f"{digest}.joblib"


def mad_scale(matrix: np.ndarray, floor: float | np.ndarray) -> np.ndarray:
    med = np.median(matrix, axis=0)
    mad = np.median(np.abs(matrix - med), axis=0) * 1.4826
    return np.maximum(mad, floor)


def fit_sequence_profile(sequences: list[dict[str, list[float]] | None] | None) -> dict[str, Any] | None:
    if not sequences:
        return None

    valid = []
    for s in sequences:
        if not s:
            continue
        hold, dd, ud = s.get("pwd_hold") or [], s.get("pwd_dd") or [], s.get("pwd_ud") or []
        if len(hold) >= 2 and len(dd) == len(hold) - 1 and len(ud) == len(hold) - 1:
            valid.append((hold, dd, ud))

    if len(valid) < 2:
        return None

    target_len = Counter(len(v[0]) for v in valid).most_common(1)[0][0]
    aligned = [v for v in valid if len(v[0]) == target_len]
    if len(aligned) < 2:
        return None

    profile: dict[str, Any] = {"length": target_len}
    for idx, key in enumerate(("pwd_hold", "pwd_dd", "pwd_ud")):
        mat = np.array([v[idx] for v in aligned], dtype=float)
        profile[key] = {
            "median": np.median(mat, axis=0),
            "scale": mad_scale(mat, SEQ_MIN_SCALE[key]),
        }
    return profile


def score_sequence(profile: dict[str, Any] | None, seq: dict[str, list[float]] | None) -> float | None:
    if not profile or not seq:
        return None

    target_len = profile["length"]
    hold, dd, ud = seq.get("pwd_hold") or [], seq.get("pwd_dd") or [], seq.get("pwd_ud") or []
    if len(hold) != target_len or len(dd) != target_len - 1 or len(ud) != target_len - 1:
        return None

    dists = []
    for key, arr_list in (("pwd_hold", hold), ("pwd_dd", dd), ("pwd_ud", ud)):
        arr = np.array(arr_list, dtype=float)
        d = np.minimum(np.abs(arr - profile[key]["median"]) / profile[key]["scale"], 5.0)
        dists.append(d)

    seq_dist = float(np.mean(np.concatenate(dists)))
    return 1.0 / (1.0 + math.exp(-(seq_dist - 1.75) * 3.0))


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/train")
def train(payload: TrainRequest):
    X = np.array(payload.samples, dtype=float)
    if X.ndim != 2 or X.shape[0] < 2:
        raise HTTPException(status_code=422, detail="Need at least 2 valid samples.")

    floor = DEFAULT_MIN_STD if X.shape[1] == len(DEFAULT_MIN_STD) else np.full(X.shape[1], 0.1)
    medians = np.median(X, axis=0)
    scales = mad_scale(X, floor)
    raw_stds = np.std(X, axis=0, ddof=1)

    scaler = StandardScaler()
    X_scaled = scaler.fit_transform(X)
    model = IsolationForest(n_estimators=100, contamination=0.05, random_state=42)
    model.fit(X_scaled)

    seq_profile = fit_sequence_profile(payload.sequences)

    joblib.dump(
        {
            "scaler": scaler,
            "model": model,
            "medians": medians,
            "scales": scales,
            "raw_stds": raw_stds,
            "seq_profile": seq_profile,
            "n_samples": int(X.shape[0]),
        },
        model_path(payload.user_id, payload.device_type),
    )
    return {"status": "trained", "samples_used": int(X.shape[0]), "has_sequence": seq_profile is not None}


@app.post("/score")
def score(payload: ScoreRequest):
    path = model_path(payload.user_id, payload.device_type)
    if not path.exists():
        raise HTTPException(status_code=404, detail="Model not trained for this user/device.")

    bundle = joblib.load(path)
    scaler: StandardScaler = bundle["scaler"]
    model: IsolationForest = bundle["model"]

    if len(payload.features) != scaler.n_features_in_:
        raise HTTPException(
            status_code=422,
            detail=f"Expected {scaler.n_features_in_} features, got {len(payload.features)}.",
        )

    x = np.array(payload.features, dtype=float)
    medians = bundle["medians"]
    scales = bundle["scales"]
    raw_stds = bundle["raw_stds"]
    n_samples = int(bundle.get("n_samples", 0))

    # Ignore dead columns (e.g. avg_scroll_speed = 0 across baseline and login)
    active = ~((np.abs(medians) < 1e-6) & (np.abs(x) < 1e-6) & (raw_stds < 1e-6))
    if not np.any(active):
        active = np.ones_like(x, dtype=bool)

    z = np.minimum(np.abs(x[active] - medians[active]) / scales[active], 5.0)
    rms_z = float(np.sqrt(np.mean(z ** 2)))
    global_risk = 1.0 / (1.0 + math.exp(-(rms_z - 2.0) * 2.2))

    seq_risk = score_sequence(bundle.get("seq_profile"), payload.sequences)

    X_scaled = scaler.transform(np.array([x]))
    raw = float(model.decision_function(X_scaled)[0])
    iso_risk = 1.0 / (1.0 + math.exp(raw * 12.0))

    risk_score = max(seq_risk, 0.85 * global_risk) if seq_risk is not None else global_risk
    if n_samples >= 20:
        risk_score = max(risk_score, iso_risk)

    return {
        "risk_score": round(risk_score, 4),
        "seq_risk": round(seq_risk, 4) if seq_risk is not None else None,
        "global_risk": round(global_risk, 4),
        "iso_risk": round(iso_risk, 4),
    }