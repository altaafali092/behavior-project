import hashlib
import math
from pathlib import Path

import joblib
import numpy as np
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field
from sklearn.ensemble import IsolationForest
from sklearn.preprocessing import StandardScaler

app = FastAPI(title="BehaviorAuth ML Service")

MODEL_DIR = Path(__file__).parent / "models"
MODEL_DIR.mkdir(parents=True, exist_ok=True)


class TrainRequest(BaseModel):
    user_id: str
    device_type: str = "desktop"
    samples: list[list[float]] = Field(min_length=2)


class ScoreRequest(BaseModel):
    user_id: str
    device_type: str = "desktop"
    features: list[float]


def model_path(user_id: str, device_type: str) -> Path:
    digest = hashlib.sha256(f"{user_id}:{device_type}".encode()).hexdigest()
    return MODEL_DIR / f"{digest}.joblib"


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/train")
def train(payload: TrainRequest):
    X = np.array(payload.samples, dtype=float)
    if X.ndim != 2 or X.shape[0] < 2:
        raise HTTPException(status_code=422, detail="Need at least 2 valid samples.")

    scaler = StandardScaler()
    X_scaled = scaler.fit_transform(X)

    # Low contamination keeps normal enrollment points scored positively (low risk)
    model = IsolationForest(
        n_estimators=100,
        contamination=0.05,
        random_state=42,
    )
    model.fit(X_scaled)

    joblib.dump({"scaler": scaler, "model": model}, model_path(payload.user_id, payload.device_type))
    return {"status": "trained", "samples_used": int(X.shape[0])}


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

    X = np.array([payload.features], dtype=float)
    X_scaled = scaler.transform(X)

    # scikit-learn decision_function: > 0 means normal (inlier), < 0 means anomaly (outlier)
    raw = float(model.decision_function(X_scaled)[0])

    # Invert via sigmoid into 0.0 (safe) .. 1.0 (suspicious)
    risk_score = 1.0 / (1.0 + math.exp(raw * 10.0))
    return {"risk_score": round(risk_score, 4), "raw_decision": round(raw, 4)}